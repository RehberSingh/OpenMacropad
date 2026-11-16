//! Runs action lists. Each trigger has a lane: a run that is still going when
//! the trigger fires again queues behind it, is restarted, is skipped, or runs
//! alongside, as the trigger says. Runs happen on their own threads so a
//! delay or a slow script never holds up the controls.

use std::collections::{HashMap, VecDeque};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use enigo::{Axis, Button, Coordinate, Direction, Enigo, Keyboard, Mouse, Settings};

use super::config::{
    Action, AppRef, AutoRepeat, Frame, LayerMode, LevelMode, MediaKey, MidiKind, Modifier,
    MouseButton, Overlap, ProfileMode, ShellKind, SystemOp, Takeover, ValueTarget, WindowOp,
};
use super::hud::Message;
use super::system::{self, Device};
use super::takeover::{Follower, Outcome};
use super::{context, control, display, hud, keys, midi_out, window, Notice, Shared};

/// Where a run came from, for the messages the editor shows
#[derive(Clone, Copy, Debug, Default)]
pub struct Origin {
    pub addr: u8,
    pub control: u8,
}

pub struct Job {
    pub lane: String,
    pub actions: Arc<Vec<Action>>,
    pub times: u32,
    pub overlap: Overlap,
    /// Coalesce: only the newest waiting job counts (pots and faders)
    pub latest_only: bool,
    pub held: Arc<AtomicBool>,
    pub repeat: Option<AutoRepeat>,
    /// Prefix for Toggle and Cycle positions, unique per trigger
    pub state_key: String,
    pub origin: Origin,
    /// A pot or fader on a level: set by soft takeover in place of `actions`
    pub follow: Option<Follow>,
}

/// A pot or fader moved on a level
pub struct Follow {
    /// The control and what it drives: each pair keeps its own follower
    pub key: String,
    pub target: ValueTarget,
    pub takeover: Takeover,
    /// 0–127, after any inversion
    pub value: u8,
}

#[derive(Default)]
struct Lane {
    running: bool,
    queue: VecDeque<Job>,
    cancel: Arc<AtomicBool>,
}

const QUEUE_MAX: usize = 32;
const REPEAT_MAX: u32 = 10_000;
/// Delays and waits wake this often to see whether the run was stopped
const SLICE: Duration = Duration::from_millis(10);
const SCRIPT_TIMEOUT: Duration = Duration::from_secs(60);
const HTTP_TIMEOUT: Duration = Duration::from_secs(10);
/// How long the pasted text stays on the clipboard before the old one is back
const PASTE_SETTLE: Duration = Duration::from_millis(350);
/// How long an app just opened has to come to the front with a window to place
const PLACE_WAIT: Duration = Duration::from_secs(8);
const PLACE_POLL: Duration = Duration::from_millis(100);
/// An app known only by its path cannot be told apart in front: it gets this long
const PLACE_BLIND: Duration = Duration::from_millis(900);

pub struct Runner {
    shared: Arc<Shared>,
    lanes: Mutex<HashMap<String, Lane>>,
    followers: Mutex<HashMap<String, Follower>>,
}

impl Runner {
    pub fn new(shared: Arc<Shared>) -> Arc<Self> {
        Arc::new(Self {
            shared,
            lanes: Mutex::new(HashMap::new()),
            followers: Mutex::new(HashMap::new()),
        })
    }

    /// Where the pots and faders sit is unknown again (the hub went away):
    /// each picks up its level afresh
    pub fn forget_positions(&self) {
        self.followers.lock().unwrap_or_else(|e| e.into_inner()).clear();
    }

    /// Sets a level from a pot or fader, unless soft takeover says it is out of step
    fn follow(&self, follow: &Follow, run: &mut Run) -> Step {
        let pos = f32::from(follow.value.min(127)) / 127.0;
        let now = Instant::now();
        let outcome = {
            let mut followers = self.followers.lock().unwrap_or_else(|e| e.into_inner());
            let follower = followers.entry(follow.key.clone()).or_default();
            let read = if follower.needs_read(now) { read_level(&follow.target) } else { None };
            follower.step(follow.takeover, pos, read, now)
        };
        match outcome {
            Outcome::Set(level) => match level_action(&follow.target, level) {
                Some(action) => run.action(&action, ""),
                None => Ok(()),
            },
            Outcome::Wait { level, pos } => {
                if let Some(message) = pickup_message(&follow.target, level, pos) {
                    hud::show(&self.shared.config().settings.hud, message);
                }
                Ok(())
            }
        }
    }

    pub fn submit(self: &Arc<Self>, job: Job) {
        if job.overlap == Overlap::Parallel && !job.latest_only {
            let cancel = Arc::new(AtomicBool::new(false));
            let runner = self.clone();
            thread::spawn(move || runner.run(&job, &cancel));
            return;
        }
        let mut lanes = self.lanes.lock().unwrap_or_else(|e| e.into_inner());
        let lane = lanes.entry(job.lane.clone()).or_default();
        if lane.running {
            if job.latest_only {
                lane.queue.clear();
                lane.queue.push_back(job);
                return;
            }
            match job.overlap {
                Overlap::Ignore => {}
                Overlap::Restart => {
                    lane.cancel.store(true, Ordering::Relaxed);
                    lane.queue.clear();
                    lane.queue.push_back(job);
                }
                _ => {
                    if lane.queue.len() < QUEUE_MAX {
                        lane.queue.push_back(job);
                    }
                }
            }
            return;
        }
        lane.running = true;
        lane.cancel = Arc::new(AtomicBool::new(false));
        let cancel = lane.cancel.clone();
        let name = job.lane.clone();
        drop(lanes);
        let runner = self.clone();
        thread::spawn(move || {
            let mut job = job;
            let mut cancel = cancel;
            loop {
                runner.run(&job, &cancel);
                let mut lanes = runner.lanes.lock().unwrap_or_else(|e| e.into_inner());
                let lane = lanes.get_mut(&name).expect("lane");
                match lane.queue.pop_front() {
                    Some(next) => {
                        if lane.cancel.load(Ordering::Relaxed) {
                            lane.cancel = Arc::new(AtomicBool::new(false));
                        }
                        cancel = lane.cancel.clone();
                        job = next;
                    }
                    None => {
                        lane.running = false;
                        return;
                    }
                }
            }
        });
    }

    /// Runs actions right away, outside any lane (the editor's Test button)
    pub fn run_now(self: &Arc<Self>, actions: Vec<Action>, origin: Origin) {
        self.submit(Job {
            lane: String::new(),
            actions: Arc::new(actions),
            times: 1,
            overlap: Overlap::Parallel,
            latest_only: false,
            held: Arc::new(AtomicBool::new(false)),
            repeat: None,
            state_key: "test".into(),
            origin,
            follow: None,
        });
    }

    fn run(&self, job: &Job, cancel: &AtomicBool) {
        let mut run = Run {
            shared: &self.shared,
            cancel,
            epoch: self.shared.stop_epoch.load(Ordering::Relaxed),
            held: &job.held,
            enigo: None,
            pressed: Vec::new(),
        };
        let result = (|| {
            if let Some(follow) = &job.follow {
                return self.follow(follow, &mut run);
            }
            for _ in 0..job.times.clamp(1, REPEAT_MAX) {
                run.actions(&job.actions, &job.state_key)?;
            }
            if let Some(repeat) = job.repeat {
                run.wait_held(Duration::from_millis(repeat.delay_ms.into()));
                while job.held.load(Ordering::Relaxed) && !run.stopped() {
                    run.actions(&job.actions, &job.state_key)?;
                    run.wait_held(Duration::from_millis(repeat.interval_ms.max(10).into()));
                }
            }
            Ok(())
        })();
        run.release_all();
        if let Err(message) = result {
            if message != STOPPED {
                self.shared.notify(Notice::Error {
                    addr: job.origin.addr,
                    control: job.origin.control,
                    message,
                });
            }
        }
    }
}

const STOPPED: &str = "stopped";

struct Run<'a> {
    shared: &'a Shared,
    cancel: &'a AtomicBool,
    epoch: u64,
    held: &'a AtomicBool,
    enigo: Option<Enigo>,
    /// Keys this run holds down, released when it ends however it ends
    pressed: Vec<enigo::Key>,
}

type Step = Result<(), String>;

impl Run<'_> {
    fn stopped(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
            || self.shared.stop_epoch.load(Ordering::Relaxed) != self.epoch
    }

    fn sleep(&self, duration: Duration) -> Step {
        let end = Instant::now() + duration;
        while Instant::now() < end {
            if self.stopped() {
                return Err(STOPPED.into());
            }
            thread::sleep(SLICE.min(end.saturating_duration_since(Instant::now())));
        }
        Ok(())
    }

    /// Waits for the app just opened to be in front with a window, then puts
    /// that window in the layout. A window still opening can refuse to move,
    /// so it tries again until the time is up.
    fn place(&self, app: &AppRef, op: WindowOp, frame: Option<Frame>) -> Step {
        let id = if cfg!(target_os = "macos") { &app.mac } else { &app.win };
        if id.is_empty() {
            self.sleep(PLACE_BLIND)?;
            return window::apply(op, frame);
        }
        let end = Instant::now() + PLACE_WAIT;
        let mut last = format!("{} did not come to the front", app_name(app));
        loop {
            if context::frontmost(false).is_some_and(|front| app.matches(&front)) {
                match window::apply(op, frame) {
                    Ok(()) => return Ok(()),
                    Err(err) => last = err,
                }
            }
            if Instant::now() >= end {
                return Err(last);
            }
            self.sleep(PLACE_POLL)?;
        }
    }

    /// Sleeps up to `duration`, waking early when the control is let go
    fn wait_held(&self, duration: Duration) {
        let end = Instant::now() + duration;
        while Instant::now() < end && self.held.load(Ordering::Relaxed) && !self.stopped() {
            thread::sleep(SLICE);
        }
    }

    fn input(&mut self) -> Result<&mut Enigo, String> {
        if self.enigo.is_none() {
            if !system::accessibility_trusted(false) {
                return Err("Allow OpenMacropad under Privacy & Security > Accessibility to send keys and clicks".into());
            }
            let settings = Settings {
                open_prompt_to_get_permissions: false,
                release_keys_when_dropped: false,
                ..Settings::default()
            };
            self.enigo = Some(Enigo::new(&settings).map_err(|e| format!("Input: {e}"))?);
        }
        Ok(self.enigo.as_mut().unwrap())
    }

    fn press(&mut self, key: enigo::Key) -> Step {
        self.input()?
            .key(key, Direction::Press)
            .map_err(|e| format!("Key: {e}"))?;
        self.pressed.push(key);
        Ok(())
    }

    fn release(&mut self, key: enigo::Key) -> Step {
        if let Some(i) = self.pressed.iter().rposition(|k| *k == key) {
            self.pressed.remove(i);
        }
        self.input()?
            .key(key, Direction::Release)
            .map_err(|e| format!("Key: {e}"))
    }

    fn release_all(&mut self) {
        while let Some(key) = self.pressed.pop() {
            if let Some(enigo) = self.enigo.as_mut() {
                let _ = enigo.key(key, Direction::Release);
            }
        }
    }

    fn chord(modifiers: &[Modifier], key: &str) -> Result<(Vec<enigo::Key>, Option<enigo::Key>), String> {
        let mut mods: Vec<enigo::Key> = Vec::new();
        for m in modifiers {
            let k = keys::modifier(*m);
            if !mods.contains(&k) {
                mods.push(k);
            }
        }
        let key = if key.is_empty() {
            None
        } else {
            Some(keys::key(key).ok_or_else(|| format!("This system has no \"{key}\" key"))?)
        };
        Ok((mods, key))
    }

    fn actions(&mut self, actions: &[Action], state_key: &str) -> Step {
        for (i, action) in actions.iter().enumerate() {
            if self.stopped() {
                return Err(STOPPED.into());
            }
            self.action(action, &format!("{state_key}/{i}"))?;
        }
        Ok(())
    }

    fn action(&mut self, action: &Action, state_key: &str) -> Step {
        self.perform(action, state_key)?;
        if let Some(message) = feedback(action) {
            hud::show(&self.shared.config().settings.hud, message);
        }
        Ok(())
    }

    fn perform(&mut self, action: &Action, state_key: &str) -> Step {
        match action {
            Action::Keys { modifiers, key } => {
                let (mods, key) = Self::chord(modifiers, key)?;
                for m in &mods {
                    self.press(*m)?;
                }
                if let Some(key) = key {
                    self.input()?
                        .key(key, Direction::Click)
                        .map_err(|e| format!("Key: {e}"))?;
                }
                for m in mods.iter().rev() {
                    self.release(*m)?;
                }
                Ok(())
            }
            Action::HoldKeys { modifiers, key } => {
                let (mods, key) = Self::chord(modifiers, key)?;
                for k in mods.iter().chain(key.iter()) {
                    self.press(*k)?;
                }
                while self.held.load(Ordering::Relaxed) && !self.stopped() {
                    thread::sleep(SLICE);
                }
                for k in mods.iter().chain(key.iter()).rev() {
                    self.release(*k)?;
                }
                Ok(())
            }
            Action::KeyDown { key } => {
                let k = keys::key(key).ok_or_else(|| format!("This system has no \"{key}\" key"))?;
                self.input()?
                    .key(k, Direction::Press)
                    .map_err(|e| format!("Key: {e}"))?;
                self.shared.lock_keys_down().push(key.clone());
                Ok(())
            }
            Action::KeyUp { key } => {
                let k = keys::key(key).ok_or_else(|| format!("This system has no \"{key}\" key"))?;
                self.shared.lock_keys_down().retain(|down| down != key);
                self.input()?
                    .key(k, Direction::Release)
                    .map_err(|e| format!("Key: {e}"))
            }
            Action::Text { text, paste } => {
                if *paste {
                    self.paste(text)
                } else {
                    self.input()?.text(text).map_err(|e| format!("Typing: {e}"))
                }
            }
            Action::Media { key } => {
                let k = match key {
                    MediaKey::PlayPause => enigo::Key::MediaPlayPause,
                    MediaKey::Next => enigo::Key::MediaNextTrack,
                    MediaKey::Previous => enigo::Key::MediaPrevTrack,
                    MediaKey::VolumeUp => enigo::Key::VolumeUp,
                    MediaKey::VolumeDown => enigo::Key::VolumeDown,
                    MediaKey::Mute => enigo::Key::VolumeMute,
                    #[cfg(windows)]
                    MediaKey::Stop => enigo::Key::MediaStop,
                    #[cfg(not(windows))]
                    MediaKey::Stop => return Err("macOS has no Stop media key".into()),
                };
                self.input()?
                    .key(k, Direction::Click)
                    .map_err(|e| format!("Media key: {e}"))
            }
            Action::MouseClick { button, count } => {
                let b = match button {
                    MouseButton::Left => Button::Left,
                    MouseButton::Right => Button::Right,
                    MouseButton::Middle => Button::Middle,
                };
                for _ in 0..(*count).clamp(1, 3) {
                    self.input()?
                        .button(b, Direction::Click)
                        .map_err(|e| format!("Click: {e}"))?;
                }
                Ok(())
            }
            Action::MouseScroll { x, y } => {
                let enigo = self.input()?;
                if *y != 0 {
                    enigo.scroll(*y, Axis::Vertical).map_err(|e| format!("Scroll: {e}"))?;
                }
                if *x != 0 {
                    enigo.scroll(*x, Axis::Horizontal).map_err(|e| format!("Scroll: {e}"))?;
                }
                Ok(())
            }
            Action::MouseMove { x, y, relative } => self
                .input()?
                .move_mouse(*x, *y, if *relative { Coordinate::Rel } else { Coordinate::Abs })
                .map_err(|e| format!("Mouse: {e}")),
            Action::Open { target } => open(target),
            Action::LaunchApp { app, window, frame } => {
                launch(app)?;
                match window {
                    Some(op) => self.place(app, *op, *frame),
                    None => Ok(()),
                }
            }
            Action::Shell { command, shell } => self.script(shell_command(*shell, command)),
            Action::AppleScript { script } => {
                if cfg!(target_os = "macos") {
                    let mut cmd = Command::new("osascript");
                    cmd.arg("-e").arg(script);
                    self.script(cmd)
                } else {
                    Err("AppleScript runs only on macOS".into())
                }
            }
            Action::AppleShortcut { name, input } => {
                if !cfg!(target_os = "macos") {
                    return Err("Shortcuts run only on macOS".into());
                }
                let mut cmd = Command::new("shortcuts");
                cmd.arg("run").arg(name);
                // Shortcuts takes its input as a file
                let file = (!input.is_empty()).then(|| {
                    let path = std::env::temp_dir().join(format!("openmacropad-input-{}.txt", std::process::id()));
                    std::fs::write(&path, input).map(|_| path)
                });
                if let Some(file) = &file {
                    let path = file.as_ref().map_err(|e| format!("Shortcut input: {e}"))?;
                    cmd.arg("--input-path").arg(path);
                }
                self.script(cmd)
            }
            Action::Http { method, url, body, headers } => http(method, url, body, headers),
            Action::Midi { kind, channel, number, value } => {
                let message = midi_out::message(*kind, *channel, *number, *value);
                self.shared.send_midi(&message)?;
                // A note action is a tap: on, then off
                if *kind == MidiKind::Note && *value > 0 {
                    self.sleep(Duration::from_millis(20))?;
                    self.shared
                        .send_midi(&midi_out::message(MidiKind::Note, *channel, *number, 0))?;
                }
                Ok(())
            }
            Action::Delay { ms } => self.sleep(Duration::from_millis((*ms).into())),
            Action::Repeat { count, actions } => {
                for _ in 0..(*count).min(REPEAT_MAX) {
                    self.actions(actions, state_key)?;
                }
                Ok(())
            }
            Action::Toggle { a, b } => {
                let next = self.shared.advance(state_key, 2);
                self.actions(if next == 0 { a } else { b }, state_key)
            }
            Action::Cycle { steps } => {
                if steps.is_empty() {
                    return Ok(());
                }
                let next = self.shared.advance(state_key, steps.len());
                self.actions(&steps[next], &format!("{state_key}/{next}"))
            }
            Action::Layer { mode, name } => {
                match mode {
                    LayerMode::Hold => {
                        self.shared.layer_push(name);
                        while self.held.load(Ordering::Relaxed) && !self.stopped() {
                            thread::sleep(SLICE);
                        }
                        self.shared.layer_remove(name);
                    }
                    LayerMode::Toggle => self.shared.layer_toggle(name),
                    LayerMode::Set => self.shared.layer_set(Some(name)),
                    LayerMode::Clear => self.shared.layer_set(None),
                }
                Ok(())
            }
            Action::Profile { mode, id } => {
                self.shared.lock_profile(*mode, id);
                Ok(())
            }
            Action::Volume { mode, value } => system::apply_level(&Device::Output, *mode, *value),
            Action::Mic { mode, value } => system::apply_level(&Device::Input, *mode, *value),
            Action::AppVolume { app, mode, value } => {
                system::apply_level(&Device::App(app.clone()), *mode, *value)
            }
            Action::Brightness { mode, value } => display::apply(*mode, *value),
            Action::Window { op, frame } => window::apply(*op, *frame),
            Action::App { op, app } => control::app(*op, app),
            Action::System { op } => control::system(*op),
            Action::AudioDevice { input, name } => {
                let name = if name.is_empty() { control::next_device(*input)? } else { name.clone() };
                control::set_audio_device(&name, *input)
            }
            Action::Notify { .. } => Ok(()),
            Action::Clipboard { text } => arboard::Clipboard::new()
                .and_then(|mut c| c.set_text(text.clone()))
                .map_err(|e| format!("Clipboard: {e}")),
            Action::StopAll => {
                self.shared.stop_all();
                Ok(())
            }
            Action::ToggleMacros => {
                self.shared.set_enabled(!self.shared.enabled());
                Ok(())
            }
        }
    }

    /// Puts the text on the clipboard, pastes it, and puts back what was there
    fn paste(&mut self, text: &str) -> Step {
        let mut clipboard = arboard::Clipboard::new().map_err(|e| format!("Clipboard: {e}"))?;
        let before = clipboard.get_text().ok();
        clipboard
            .set_text(text.to_string())
            .map_err(|e| format!("Clipboard: {e}"))?;
        let paste = keys::modifier(Modifier::Primary);
        self.press(paste)?;
        self.input()?
            .key(enigo::Key::Unicode('v'), Direction::Click)
            .map_err(|e| format!("Paste: {e}"))?;
        self.release(paste)?;
        thread::sleep(PASTE_SETTLE);
        if let Some(before) = before {
            let _ = clipboard.set_text(before);
        }
        Ok(())
    }

    /// Runs a command to the end (so the next action waits for it), with
    /// its error output as the message when it fails
    fn script(&self, mut command: Command) -> Step {
        hide_window(&mut command);
        let mut child = command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Could not start: {e}"))?;
        let started = Instant::now();
        loop {
            match child.try_wait() {
                Ok(Some(status)) => {
                    if status.success() {
                        return Ok(());
                    }
                    let mut err = String::new();
                    if let Some(mut stderr) = child.stderr.take() {
                        use std::io::Read;
                        let _ = stderr.read_to_string(&mut err);
                    }
                    let line = err.lines().find(|l| !l.trim().is_empty()).unwrap_or("").trim();
                    return Err(if line.is_empty() {
                        format!("Script failed ({status})")
                    } else {
                        format!("Script failed: {line}")
                    });
                }
                Ok(None) => {
                    if self.stopped() || started.elapsed() > SCRIPT_TIMEOUT {
                        let _ = child.kill();
                        let _ = child.wait();
                        return if self.stopped() {
                            Err(STOPPED.into())
                        } else {
                            Err("Script took longer than a minute and was stopped".into())
                        };
                    }
                    thread::sleep(SLICE);
                }
                Err(e) => return Err(format!("Script: {e}")),
            }
        }
    }
}

/// Scripts must not flash a console window on Windows
fn hide_window(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    let _ = command;
}

fn shell_command(shell: ShellKind, script: &str) -> Command {
    let shell = match shell {
        ShellKind::Default if cfg!(windows) => ShellKind::Powershell,
        ShellKind::Default => ShellKind::Zsh,
        other => other,
    };
    let mut command = match shell {
        ShellKind::Zsh => Command::new("/bin/zsh"),
        ShellKind::Bash => Command::new(if cfg!(windows) { "bash" } else { "/bin/bash" }),
        ShellKind::Powershell => Command::new(if cfg!(windows) { "powershell" } else { "pwsh" }),
        ShellKind::Cmd | ShellKind::Default => Command::new("cmd"),
    };
    match shell {
        // A login shell, so PATH matches the user's terminal
        ShellKind::Zsh | ShellKind::Bash => command.arg("-lc").arg(script),
        ShellKind::Powershell => command
            .args(["-NoProfile", "-NonInteractive", "-Command"])
            .arg(script),
        ShellKind::Cmd | ShellKind::Default => command.arg("/C").arg(script),
    };
    command
}

fn spawn_detached(mut command: Command) -> Step {
    hide_window(&mut command);
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open: {e}"))
}

pub fn open(target: &str) -> Step {
    if target.trim().is_empty() {
        return Err("Nothing to open".into());
    }
    if cfg!(target_os = "macos") {
        let mut command = Command::new("open");
        command.arg(target);
        spawn_detached(command)
    } else {
        let mut command = Command::new("cmd");
        command.args(["/C", "start", ""]).arg(target);
        spawn_detached(command)
    }
}

pub fn launch(app: &AppRef) -> Step {
    if cfg!(target_os = "macos") {
        let mut command = Command::new("open");
        if !app.mac.is_empty() {
            command.arg("-b").arg(&app.mac);
        } else if !app.path.is_empty() {
            command.arg(&app.path);
        } else {
            return Err(format!("{} has no macOS app set", app.name));
        }
        spawn_detached(command)
    } else {
        let target = if !app.path.is_empty() && std::path::Path::new(&app.path).exists() {
            &app.path
        } else if !app.win.is_empty() {
            &app.win
        } else {
            return Err(format!("{} has no Windows program set", app.name));
        };
        open(target)
    }
}

fn http(method: &str, url: &str, body: &str, headers: &[super::config::Header]) -> Step {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(HTTP_TIMEOUT))
        .build()
        .into();
    let method = method.to_ascii_uppercase();
    let result = match method.as_str() {
        "POST" | "PUT" | "PATCH" => {
            let mut request = match method.as_str() {
                "POST" => agent.post(url),
                "PUT" => agent.put(url),
                _ => agent.patch(url),
            };
            for h in headers {
                request = request.header(&h.name, &h.value);
            }
            request.send(body)
        }
        _ => {
            let mut request = match method.as_str() {
                "DELETE" => agent.delete(url),
                "HEAD" => agent.head(url),
                _ => agent.get(url),
            };
            for h in headers {
                request = request.header(&h.name, &h.value);
            }
            request.call()
        }
    };
    result.map(|_| ()).map_err(|e| format!("Web request: {e}"))
}

/// Pot and fader positions as the actions that apply them
pub fn value_actions(target: &super::config::ValueTarget, value: u8) -> Vec<Action> {
    use super::config::ValueTarget;
    let percent = (i32::from(value) * 100 + 63) / 127;
    match target {
        ValueTarget::Volume => vec![Action::Volume {
            mode: LevelMode::Set,
            value: percent,
        }],
        ValueTarget::MicVolume => vec![Action::Mic {
            mode: LevelMode::Set,
            value: percent,
        }],
        ValueTarget::AppVolume { app } => vec![Action::AppVolume {
            app: app.clone(),
            mode: LevelMode::Set,
            value: percent,
        }],
        ValueTarget::Brightness => vec![Action::Brightness {
            mode: LevelMode::Set,
            value: percent,
        }],
        ValueTarget::MidiCc { channel, cc } => vec![Action::Midi {
            kind: MidiKind::Cc,
            channel: *channel,
            number: *cc,
            value,
        }],
        ValueTarget::Zones { .. } => Vec::new(),
    }
}

/// The level a pot or fader target is at now, 0–1
fn read_level(target: &ValueTarget) -> Option<f32> {
    match target {
        ValueTarget::Volume => system::read(&Device::Output).ok().map(|(level, _)| level),
        ValueTarget::MicVolume => system::read(&Device::Input).ok().map(|(level, _)| level),
        ValueTarget::AppVolume { app } => system::read(&Device::App(app.clone())).ok().map(|(level, _)| level),
        ValueTarget::Brightness => display::brightness().ok(),
        ValueTarget::MidiCc { .. } | ValueTarget::Zones { .. } => None,
    }
}

/// Sets a pot or fader target's level, 0–1
fn level_action(target: &ValueTarget, level: f32) -> Option<Action> {
    let value = (level.clamp(0.0, 1.0) * 100.0).round() as i32;
    let mode = LevelMode::Set;
    match target {
        ValueTarget::Volume => Some(Action::Volume { mode, value }),
        ValueTarget::MicVolume => Some(Action::Mic { mode, value }),
        ValueTarget::AppVolume { app } => Some(Action::AppVolume { app: app.clone(), mode, value }),
        ValueTarget::Brightness => Some(Action::Brightness { mode, value }),
        ValueTarget::MidiCc { .. } | ValueTarget::Zones { .. } => None,
    }
}

/// Out of step: the level where it is, the control's place on the bar, and
/// where it picks up
fn pickup_message(target: &ValueTarget, level: f32, pos: f32) -> Option<Message> {
    let message = match target {
        ValueTarget::Volume => level_message(Device::Output, "volume"),
        ValueTarget::MicVolume => level_message(Device::Input, "mic"),
        ValueTarget::AppVolume { app } => level_message(Device::App(app.clone()), "volume"),
        ValueTarget::Brightness => Some(Message::new("brightness", "Brightness").level(level, false)),
        ValueTarget::MidiCc { .. } | ValueTarget::Zones { .. } => None,
    }?;
    Some(message.marker(pos).detail(format!("Picks up at {}%", (level * 100.0).round())))
}

fn level_message(device: Device, icon: &'static str) -> Option<Message> {
    let (level, muted) = system::read(&device).ok()?;
    let image = system::app_path(&device).and_then(|p| context::icon_for_path(&p));
    Some(Message::new(icon, system::name(&device)).level(level, muted).image(image))
}

fn app_name(app: &AppRef) -> String {
    if !app.name.is_empty() {
        return app.name.clone();
    }
    if app.mac.is_empty() && app.win.is_empty() {
        return context::frontmost(false).map(|a| a.name).unwrap_or_default();
    }
    app.mac.clone() + &app.win
}

fn app_icon(app: &AppRef) -> Option<String> {
    let path = if app.path.is_empty() {
        context::frontmost(false)?.path
    } else {
        app.path.clone()
    };
    context::icon_for_path(&path)
}

fn short(text: &str, length: usize) -> String {
    let flat: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.chars().count() > length {
        flat.chars().take(length - 1).collect::<String>() + "…"
    } else {
        flat
    }
}

/// What the pop-up shows once an action has run; keys, typing, the mouse and
/// the like show nothing, since what they do is in plain sight
fn feedback(action: &Action) -> Option<Message> {
    match action {
        Action::Volume { .. } => level_message(Device::Output, "volume"),
        Action::Mic { .. } => level_message(Device::Input, "mic"),
        Action::AppVolume { app, .. } => level_message(Device::App(app.clone()), "volume"),
        Action::Brightness { .. } => display::brightness()
            .ok()
            .map(|level| Message::new("brightness", "Brightness").level(level, false)),
        Action::Media { key } => match key {
            MediaKey::PlayPause => Some(Message::new("playPause", "Play/Pause")),
            MediaKey::Next => Some(Message::new("next", "Next track")),
            MediaKey::Previous => Some(Message::new("previous", "Previous track")),
            MediaKey::Stop => Some(Message::new("stop", "Stop")),
            // The system shows its own for the volume keys
            _ => None,
        },
        Action::Window { op, .. } => Some(Message::new("window", window::label(*op))),
        Action::App { op, app } => Some(
            Message::new("app", app_name(app))
                .detail(control::app_label(*op))
                .image(app_icon(app)),
        ),
        Action::LaunchApp { app, window, .. } => Some(
            Message::new("app", app_name(app))
                .detail(window.map_or_else(|| "Opening".to_string(), |op| format!("Opening · {}", window::label(op))))
                .image(app_icon(app)),
        ),
        Action::System { op } => match op {
            // The screen goes, or the system's own screenshot UI comes up
            SystemOp::LockScreen
            | SystemOp::Sleep
            | SystemOp::DisplaySleep
            | SystemOp::ScreenSaver
            | SystemOp::ScreenshotArea
            | SystemOp::ScreenshotWindow
            | SystemOp::ScreenshotScreen
            | SystemOp::ScreenshotTools => None,
            SystemOp::KeepAwake => Some(
                Message::new("awake", "Keep awake").detail(if control::awake() { "On" } else { "Off" }),
            ),
            SystemOp::DarkMode => Some(Message::new("darkMode", "Appearance changed")),
            other => Some(Message::new("system", control::system_label(*other))),
        },
        Action::AudioDevice { input, .. } => {
            let name = control::audio_devices()
                .into_iter()
                .find(|d| d.input == *input && d.default)
                .map(|d| d.name)
                .unwrap_or_default();
            Some(Message::new(if *input { "mic" } else { "output" }, name).detail(if *input { "Input" } else { "Output" }))
        }
        Action::Notify { title, message } => {
            Some(Message::new("message", if title.is_empty() { "OpenMacropad" } else { title }).detail(message.clone()))
        }
        Action::Clipboard { text } => Some(Message::new("clipboard", "Copied").detail(short(text, 40))),
        Action::AppleShortcut { name, .. } => Some(Message::new("shortcut", name.clone()).detail("Shortcut")),
        _ => None,
    }
}

pub fn profile_mode_applies(mode: ProfileMode, locked: Option<&str>, id: &str) -> Option<String> {
    match mode {
        ProfileMode::Lock => Some(id.to_string()),
        ProfileMode::Follow => None,
        ProfileMode::Toggle if locked == Some(id) => None,
        ProfileMode::Toggle => Some(id.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fader_percent_ends_at_both_ends() {
        let percent = |v| match &value_actions(&super::super::config::ValueTarget::Volume, v)[0] {
            Action::Volume { value, .. } => *value,
            _ => unreachable!(),
        };
        assert_eq!(percent(0), 0);
        assert_eq!(percent(127), 100);
        assert_eq!(percent(64), 50);
    }

    #[test]
    fn profile_toggle() {
        assert_eq!(profile_mode_applies(ProfileMode::Toggle, None, "a").as_deref(), Some("a"));
        assert_eq!(profile_mode_applies(ProfileMode::Toggle, Some("a"), "a"), None);
        assert_eq!(profile_mode_applies(ProfileMode::Follow, Some("a"), "a"), None);
    }
}
