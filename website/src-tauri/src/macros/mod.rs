//! Macros: the hub's controls run actions on this computer, chosen by the app
//! in front. The hub worker (device/hub.rs) hands every control report to the
//! engine thread here; it finds the binding (engine.rs), and the runner
//! (runner.rs) does the work. All of it lives on the Rust side so macros keep
//! working with the window hidden. The webview edits the setup through the
//! commands below; src/device/macros/ is the other end.

mod config;
mod context;
mod control;
#[cfg(target_os = "macos")]
mod coreaudio;
mod display;
mod engine;
pub mod hud;
mod keys;
#[cfg(target_os = "macos")]
mod main_thread;
mod marketplace;
mod midi_out;
mod runner;
mod system;
mod takeover;
mod window;
#[cfg(target_os = "macos")]
mod tap;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, RwLock};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::State;

pub use config::Config;
use config::{Action, ControlKind, ProfileMode, TriggerOn, DEFAULT_PROFILE};
use context::{AppEntry, AppInfo};
use engine::{BindingAt, Engine, Fire};
use midi_out::MidiOut;
use runner::{Job, Origin, Runner};

use crate::device::HubInput;

/// The engine thread wakes at least this often, so it notices nothing late
const IDLE_WAKE: Duration = Duration::from_secs(1);

/// What the webview hears from the macros
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Notice {
    /// A trigger fired; the editor flashes the control and logs it
    Fired {
        addr: u8,
        control: u8,
        on: Option<TriggerOn>,
        name: String,
        profile: String,
    },
    Error {
        addr: u8,
        control: u8,
        message: String,
    },
    /// Macros on or off, the layers on, the locked profile
    State {
        enabled: bool,
        layers: Vec<String>,
        locked: Option<String>,
    },
}

/// Device and shortcut names as typed: case and spacing do not matter
fn matches_name(name: &str, wanted: &str) -> bool {
    let flat = |s: &str| s.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase();
    flat(name) == flat(wanted)
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Told when macros are switched on or off
type StateListener = Box<dyn Fn(bool) + Send>;

/// State the engine, the runs and the commands share
pub struct Shared {
    config: RwLock<Arc<Config>>,
    path: PathBuf,
    enabled: AtomicBool,
    layers: Mutex<Vec<String>>,
    locked: Mutex<Option<String>>,
    /// Toggle and Cycle positions
    positions: Mutex<HashMap<String, usize>>,
    /// Stop all bumps it; runs started before stop
    stop_epoch: AtomicU64,
    /// Keys a Key down action left down, let go by Stop all
    keys_down: Mutex<Vec<String>>,
    midi: Mutex<MidiOut>,
    channel: Mutex<Option<Channel<Notice>>>,
    on_state: Mutex<Vec<StateListener>>,
}

impl Shared {
    pub fn config(&self) -> Arc<Config> {
        self.config
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    fn notify(&self, notice: Notice) {
        if let Some(channel) = lock(&self.channel).as_ref() {
            let _ = channel.send(notice);
        }
    }

    /// The layer in force, in the pop-up
    fn show_layer(&self) {
        let top = lock(&self.layers).last().cloned();
        let message = match top {
            Some(name) => hud::Message::new("layer", name).detail("Layer"),
            None => hud::Message::new("layer", "Base layer"),
        };
        hud::show(&self.config().settings.hud, message);
    }

    fn notify_state(&self) {
        let enabled = self.enabled();
        self.notify(Notice::State {
            enabled,
            layers: lock(&self.layers).clone(),
            locked: lock(&self.locked).clone(),
        });
        for listener in lock(&self.on_state).iter() {
            listener(enabled);
        }
    }

    pub fn enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    /// Turns macros on or off, and saves it
    pub fn set_enabled(&self, enabled: bool) {
        if self.enabled.swap(enabled, Ordering::Relaxed) == enabled {
            return;
        }
        if !enabled {
            self.stop_all();
        }
        let mut config = (*self.config()).clone();
        config.enabled = enabled;
        if let Err(err) = config::save(&self.path, &config) {
            eprintln!("[macros] save: {err}");
        }
        *self.config.write().unwrap_or_else(PoisonError::into_inner) = Arc::new(config);
        self.notify_state();
        let message = hud::Message::new("macro", if enabled { "Macros on" } else { "Macros off" });
        hud::show(&self.config().settings.hud, message);
    }

    /// Calls back with the on/off state whenever it changes (the tray menu)
    pub fn on_state(&self, listener: impl Fn(bool) + Send + 'static) {
        lock(&self.on_state).push(Box::new(listener));
    }

    fn lock_keys_down(&self) -> MutexGuard<'_, Vec<String>> {
        lock(&self.keys_down)
    }

    pub fn stop_all(&self) {
        self.stop_epoch.fetch_add(1, Ordering::Relaxed);
        let down: Vec<String> = std::mem::take(&mut *lock(&self.keys_down));
        if down.is_empty() {
            return;
        }
        if let Ok(mut enigo) = enigo::Enigo::new(&enigo::Settings {
            open_prompt_to_get_permissions: false,
            ..Default::default()
        }) {
            for key in down.iter().filter_map(|k| keys::key(k)) {
                let _ = keys::send(&mut enigo, key, enigo::Direction::Release);
            }
        }
    }

    fn advance(&self, key: &str, count: usize) -> usize {
        let mut positions = lock(&self.positions);
        let position = positions.entry(key.to_string()).or_insert(count - 1);
        *position = (*position + 1) % count;
        *position
    }

    fn layer_push(&self, name: &str) {
        lock(&self.layers).push(name.to_string());
        self.notify_state();
        self.show_layer();
    }

    fn layer_remove(&self, name: &str) {
        {
            let mut layers = lock(&self.layers);
            if let Some(i) = layers.iter().rposition(|l| l == name) {
                layers.remove(i);
            }
        }
        self.notify_state();
        self.show_layer();
    }

    fn layer_toggle(&self, name: &str) {
        {
            let mut layers = lock(&self.layers);
            if let Some(i) = layers.iter().position(|l| l == name) {
                layers.remove(i);
            } else {
                layers.push(name.to_string());
            }
        }
        self.notify_state();
        self.show_layer();
    }

    fn layer_set(&self, name: Option<&str>) {
        *lock(&self.layers) = name.map(|n| vec![n.to_string()]).unwrap_or_default();
        self.notify_state();
        self.show_layer();
    }

    fn lock_profile(&self, mode: ProfileMode, id: &str) {
        {
            let mut locked = lock(&self.locked);
            *locked = runner::profile_mode_applies(mode, locked.as_deref(), id);
        }
        self.notify_state();
        let config = self.config();
        let message = match lock(&self.locked).as_deref() {
            Some(id) => hud::Message::new("profile", config.profiles.iter().find(|p| p.id == id).map(|p| p.name.clone()).unwrap_or_default())
                .detail("Profile locked"),
            None => hud::Message::new("profile", "Follows the app in front"),
        };
        hud::show(&config.settings.hud, message);
    }

    fn send_midi(&self, message: &[u8]) -> Result<(), String> {
        let port = self.config().settings.midi_out_port.clone();
        lock(&self.midi).send(&port, message)
    }

    /// The profile for the app in front: one with a window-title rule that
    /// matches wins over one without
    fn active_profile(&self, config: &Config) -> usize {
        let default = config
            .profiles
            .iter()
            .position(|p| p.id == DEFAULT_PROFILE)
            .unwrap_or(0);
        if let Some(locked) = lock(&self.locked).as_deref() {
            if let Some(i) = config.profiles.iter().position(|p| p.id == locked) {
                return i;
            }
        }
        let wants_title = config
            .profiles
            .iter()
            .any(|p| p.enabled && !p.title_contains.is_empty());
        let Some(app) = context::frontmost(wants_title) else {
            return default;
        };
        let title = app.title.to_lowercase();
        let candidates = config.profiles.iter().enumerate().filter(|(_, p)| {
            p.enabled && p.id != DEFAULT_PROFILE && p.apps.iter().any(|a| a.matches(&app))
        });
        let mut fallback = None;
        for (i, profile) in candidates {
            if profile.title_contains.is_empty() {
                fallback.get_or_insert(i);
            } else if title.contains(&profile.title_contains.to_lowercase()) {
                return i;
            }
        }
        fallback.unwrap_or(default)
    }

    /// The binding in force for a control: the newest layer first, the app's
    /// profile before the default one on each layer
    fn resolve(&self, addr: u8, control: u8) -> Option<BindingAt> {
        let config = self.config();
        let active = self.active_profile(&config);
        let default = config.profiles.iter().position(|p| p.id == DEFAULT_PROFILE);
        let mut layers: Vec<String> = lock(&self.layers).iter().rev().cloned().collect();
        layers.push(String::new());
        for layer in &layers {
            for profile in std::iter::once(active).chain(default.filter(|d| *d != active)) {
                if let Some(binding) = config.profiles[profile]
                    .bindings
                    .iter()
                    .position(|b| b.addr == addr && b.control == control && &b.layer == layer)
                {
                    return Some(BindingAt {
                        config: config.clone(),
                        profile,
                        binding,
                    });
                }
            }
        }
        None
    }

    fn ignores_input(&self, input: &HubInput) -> bool {
        if input.kind != "note" {
            return false;
        }
        let config = self.config();
        if !config.settings.ignore_encoder_click {
            return false;
        }
        // Only resolve (which may query the frontmost app) if any profile binds this control
        let has_binding = config.profiles.iter().any(|p| {
            p.bindings
                .iter()
                .any(|b| b.addr == input.addr && b.control == input.control_id)
        });
        let resolved = has_binding
            .then(|| self.resolve(input.addr, input.control_id))
            .flatten();
        should_ignore_input(&config, input, resolved.as_ref())
    }
}

/// Standard encoder control IDs on Macropads 1–16 (firmware plan §4.2, D21;
/// website/public/manifest.json), used when a control has no binding yet
fn default_encoder_ids(addr: u8) -> std::ops::RangeInclusive<u8> {
    match addr {
        2 | 6 => 12..=15,
        4 | 8 => 9..=12,
        5 => 3..=6,
        9 | 11 => 6..=9,
        13 | 15 => 14..=15,
        14 | 16 => 8..=9,
        _ => 1..=0,
    }
}

/// Whether `(addr, control)` is an encoder: the active binding says so first,
/// then any binding for it in the config, else the standard Macropad layout
fn is_encoder_control(
    config: &Config,
    addr: u8,
    control: u8,
    resolved: Option<&BindingAt>,
) -> bool {
    if let Some(at) = resolved {
        return at.binding().kind == ControlKind::Encoder;
    }
    if let Some(binding) = config
        .profiles
        .iter()
        .flat_map(|p| &p.bindings)
        .find(|b| b.addr == addr && b.control == control)
    {
        return binding.kind == ControlKind::Encoder;
    }
    default_encoder_ids(addr).contains(&control)
}

fn should_ignore_input(
    config: &Config,
    input: &HubInput,
    resolved: Option<&BindingAt>,
) -> bool {
    config.settings.ignore_encoder_click
        && input.kind == "note"
        && is_encoder_control(config, input.addr, input.control_id, resolved)
}

/// The hub's MIDI as it came, for passthrough (firmware/pico/core/midi_xlate.h)
fn raw_midi(input: &HubInput) -> [u8; 3] {
    let channel = input.addr.saturating_sub(1) & 0x0F;
    if input.kind == "note" {
        let note = crate::device::MIDI_BASE_NOTE + input.control_id;
        if input.value != 0 {
            [0x90 | channel, note, 100]
        } else {
            [0x80 | channel, note, 0]
        }
    } else {
        [0xB0 | channel, input.control_id, input.value]
    }
}

fn contains_toggle_macros(actions: &[Action]) -> bool {
    actions.iter().any(|action| match action {
        Action::ToggleMacros => true,
        Action::Repeat { actions, .. } => contains_toggle_macros(actions),
        Action::Toggle { a, b } => contains_toggle_macros(a) || contains_toggle_macros(b),
        Action::Cycle { steps } => steps.iter().any(|s| contains_toggle_macros(s)),
        _ => false,
    })
}

fn dispatch(shared: &Arc<Shared>, runner: &Arc<Runner>, fire: Fire) {
    match fire {
        Fire::Unbound(input) => {
            if cfg!(target_os = "macos") && shared.config().settings.midi_passthrough {
                let _ = shared.send_midi(&raw_midi(&input));
            }
        }
        Fire::Trigger { at, trigger, times, held } => {
            let binding = at.binding();
            let t = &binding.triggers[trigger];
            // Off, only the control that turns macros back on still works
            if !shared.enabled() && !contains_toggle_macros(&t.actions) {
                return;
            }
            let lane = format!("{}:{}:{}:{}", at.profile().id, binding.addr, binding.control, trigger);
            shared.notify(Notice::Fired {
                addr: binding.addr,
                control: binding.control,
                on: Some(t.on),
                name: binding.name.clone(),
                profile: at.profile().name.clone(),
            });
            runner.submit(Job {
                state_key: lane.clone(),
                lane,
                actions: Arc::new(t.actions.clone()),
                times,
                overlap: t.overlap,
                latest_only: false,
                held,
                repeat: t.repeat,
                origin: Origin {
                    addr: binding.addr,
                    control: binding.control,
                },
                follow: None,
            });
        }
        Fire::Value { at, value } => {
            if !shared.enabled() {
                return;
            }
            let binding = at.binding();
            let Some(target) = &binding.value else {
                return;
            };
            let lane = format!("value:{}:{}", binding.addr, binding.control);
            // A level follows by soft takeover; MIDI is sent as it is
            let follow = (!matches!(target, config::ValueTarget::MidiCc { .. })).then(|| runner::Follow {
                key: format!("{lane}:{}", serde_json::to_string(target).unwrap_or_default()),
                target: target.clone(),
                takeover: binding.takeover,
                value,
            });
            runner.submit(Job {
                lane,
                actions: Arc::new(if follow.is_some() { Vec::new() } else { runner::value_actions(target, value) }),
                times: 1,
                overlap: config::Overlap::Queue,
                latest_only: true,
                held: Arc::new(AtomicBool::new(false)),
                repeat: None,
                state_key: String::new(),
                origin: Origin {
                    addr: binding.addr,
                    control: binding.control,
                },
                follow,
            });
        }
        Fire::Zone { at, zone } => {
            if !shared.enabled() {
                return;
            }
            let binding = at.binding();
            let Some(config::ValueTarget::Zones { zones }) = &binding.value else {
                return;
            };
            let lane = format!("zone:{}:{}:{}", at.profile().id, binding.addr, binding.control);
            shared.notify(Notice::Fired {
                addr: binding.addr,
                control: binding.control,
                on: None,
                name: binding.name.clone(),
                profile: at.profile().name.clone(),
            });
            runner.submit(Job {
                state_key: format!("{lane}:{zone}"),
                lane,
                actions: Arc::new(zones[zone].actions.clone()),
                times: 1,
                overlap: config::Overlap::Queue,
                latest_only: false,
                held: Arc::new(AtomicBool::new(false)),
                repeat: None,
                origin: Origin {
                    addr: binding.addr,
                    control: binding.control,
                },
                follow: None,
            });
        }
    }
}

enum Message {
    Input(HubInput),
    /// Ignore-encoder-clicks turned on: clear any held encoder switch state
    DropEncoderClicks,
    /// The hub went away: let go of every held control
    Reset,
}

/// Managed by Tauri: the commands reach the macros through it
pub struct MacroState {
    shared: Arc<Shared>,
    runner: Arc<Runner>,
    tx: Sender<Message>,
}

impl MacroState {
    pub fn new(config_dir: PathBuf) -> Self {
        let path = config_dir.join("macros.json");
        let config = config::load(&path);
        let shared = Arc::new(Shared {
            enabled: AtomicBool::new(config.enabled),
            config: RwLock::new(Arc::new(config)),
            path,
            layers: Mutex::new(Vec::new()),
            locked: Mutex::new(None),
            positions: Mutex::new(HashMap::new()),
            stop_epoch: AtomicU64::new(0),
            keys_down: Mutex::new(Vec::new()),
            midi: Mutex::new(MidiOut::default()),
            channel: Mutex::new(None),
            on_state: Mutex::new(Vec::new()),
        });
        let runner = Runner::new(shared.clone());
        let (tx, rx) = mpsc::channel::<Message>();
        let (thread_shared, thread_runner) = (shared.clone(), runner.clone());
        thread::Builder::new()
            .name("macros".into())
            .spawn(move || {
                let mut engine = Engine::default();
                let resolve = |addr, control| thread_shared.resolve(addr, control);
                loop {
                    let wait = engine
                        .next_deadline()
                        .map(|due| due.saturating_duration_since(Instant::now()))
                        .unwrap_or(IDLE_WAKE);
                    let fires = match rx.recv_timeout(wait) {
                        Ok(Message::Input(input)) => {
                            if thread_shared.ignores_input(&input) {
                                Vec::new()
                            } else {
                                engine.input(input, Instant::now(), &resolve)
                            }
                        }
                        Ok(Message::DropEncoderClicks) => {
                            let config = thread_shared.config();
                            engine.drop_keys(|(addr, control), at| {
                                is_encoder_control(&config, addr, control, at)
                            });
                            Vec::new()
                        }
                        Ok(Message::Reset) => {
                            engine.reset();
                            thread_runner.forget_positions();
                            Vec::new()
                        }
                        Err(RecvTimeoutError::Timeout) => engine.tick(Instant::now()),
                        Err(RecvTimeoutError::Disconnected) => return,
                    };
                    for fire in fires {
                        dispatch(&thread_shared, &thread_runner, fire);
                    }
                }
            })
            .expect("cannot start the macro engine");
        Self { shared, runner, tx }
    }

    pub fn shared(&self) -> Arc<Shared> {
        self.shared.clone()
    }

    /// Where the hub worker sends control reports
    pub fn input_sink(&self) -> impl Fn(Option<HubInput>) + Send + Sync + 'static {
        let tx = Mutex::new(self.tx.clone());
        move |input| {
            let _ = lock(&tx).send(match input {
                Some(input) => Message::Input(input),
                None => Message::Reset,
            });
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    platform: &'static str,
    /// macOS: input is allowed (Accessibility)
    trusted: bool,
    frontmost: Option<AppInfo>,
    enabled: bool,
    layers: Vec<String>,
    locked: Option<String>,
    midi_ports: Vec<String>,
    autostart: bool,
}

#[tauri::command]
pub fn macros_load(state: State<'_, MacroState>) -> Config {
    (*state.shared.config()).clone()
}

#[tauri::command]
pub fn macros_save(state: State<'_, MacroState>, mut config: Config) -> Result<(), String> {
    config.normalize();
    config::save(&state.shared.path, &config).map_err(|e| format!("Could not save macros: {e}"))?;
    let enabled = config.enabled;
    let ignore_encoder_click = config.settings.ignore_encoder_click;
    *state
        .shared
        .config
        .write()
        .unwrap_or_else(PoisonError::into_inner) = Arc::new(config);
    if ignore_encoder_click {
        let _ = state.tx.send(Message::DropEncoderClicks);
    }
    if state.shared.enabled.swap(enabled, Ordering::Relaxed) != enabled {
        state.shared.notify_state();
    }
    Ok(())
}

#[tauri::command]
pub fn macros_watch(state: State<'_, MacroState>, channel: Channel<Notice>) {
    *lock(&state.shared.channel) = Some(channel);
    state.shared.notify_state();
}

#[tauri::command]
pub async fn macros_status(
    app: tauri::AppHandle,
    state: State<'_, MacroState>,
) -> Result<Status, String> {
    use tauri_plugin_autostart::ManagerExt;
    let shared = state.shared.clone();
    let (frontmost, midi_ports) = tauri::async_runtime::spawn_blocking(move || {
        (
            context::frontmost(true),
            if cfg!(windows) { midi_out::ports() } else { Vec::new() },
        )
    })
    .await
    .map_err(|e| e.to_string())?;
    let layers = lock(&shared.layers).clone();
    let locked = lock(&shared.locked).clone();
    Ok(Status {
        platform: if cfg!(target_os = "macos") {
            "macos"
        } else if cfg!(windows) {
            "windows"
        } else {
            "other"
        },
        trusted: system::accessibility_trusted(false),
        frontmost,
        enabled: shared.enabled(),
        layers,
        locked,
        midi_ports,
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
    })
}

#[tauri::command]
pub async fn macros_apps() -> Result<Vec<AppEntry>, String> {
    tauri::async_runtime::spawn_blocking(context::all_apps)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn macros_icon(path: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || context::icon_for_path(&path))
        .await
        .map_err(|e| e.to_string())
}

/// Shows macOS's own prompt, then the settings pane it points to
#[tauri::command]
pub fn macros_request_access() -> bool {
    let trusted = system::accessibility_trusted(true);
    if !trusted {
        system::open_accessibility_settings();
    }
    trusted
}

/// Runs actions now, after `delay_ms` so the user can switch to the app they
/// are meant for
#[tauri::command]
pub fn macros_test(state: State<'_, MacroState>, actions: Vec<Action>, delay_ms: u32) {
    let mut list = Vec::with_capacity(actions.len() + 1);
    if delay_ms > 0 {
        list.push(Action::Delay { ms: delay_ms });
    }
    list.extend(actions);
    state.runner.run_now(list, Origin::default());
}

#[tauri::command]
pub fn macros_stop_all(state: State<'_, MacroState>) {
    state.shared.stop_all();
}

#[tauri::command]
pub fn macros_set_enabled(state: State<'_, MacroState>, enabled: bool) {
    state.shared.set_enabled(enabled);
}

#[tauri::command]
pub fn macros_set_layers(state: State<'_, MacroState>, layers: Vec<String>, locked: Option<String>) {
    *lock(&state.shared.layers) = layers;
    *lock(&state.shared.locked) = locked;
    state.shared.notify_state();
}

/// The pop-up window asks for its messages
#[tauri::command]
pub fn hud_watch(channel: Channel<hud::Message>) {
    hud::watch(channel);
}

/// Shows a message in the pop-up now (the editor's preview)
#[tauri::command]
pub fn hud_preview(settings: config::HudSettings) {
    hud::show(&settings, hud::Message::new("volume", "Volume").level(0.6, false));
}

/// Everything the mixer shows: the output and input, the apps using sound,
/// the devices to pick from
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mixer {
    output: Option<Level>,
    input: Option<Level>,
    brightness: Option<f32>,
    apps: Vec<system::AudioApp>,
    devices: Vec<control::AudioDevice>,
}

#[derive(Serialize)]
pub struct Level {
    volume: f32,
    muted: bool,
}

#[tauri::command]
pub async fn macros_mixer() -> Result<Mixer, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let level = |device| system::read(&device).ok().map(|(volume, muted)| Level { volume, muted });
        Mixer {
            output: level(system::Device::Output),
            input: level(system::Device::Input),
            brightness: display::brightness().ok(),
            apps: system::audio_apps(),
            devices: control::audio_devices(),
        }
    })
    .await
    .map_err(|e| e.to_string())
}

/// What the mixer moves: "output", "input", "brightness" or an app
#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum MixerTarget {
    Output,
    Input,
    Brightness,
    App { app: config::AppRef },
    Device { name: String, input: bool },
}

#[tauri::command]
pub async fn macros_mixer_set(
    target: MixerTarget,
    volume: Option<f32>,
    muted: Option<bool>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let device = match target {
            MixerTarget::Brightness => return volume.map_or(Ok(()), display::set_brightness),
            MixerTarget::Device { name, input } => return control::set_audio_device(&name, input),
            MixerTarget::Output => system::Device::Output,
            MixerTarget::Input => system::Device::Input,
            MixerTarget::App { app } => system::Device::App(app),
        };
        if let Some(volume) = volume {
            system::set_level(&device, volume)?;
        }
        if let Some(muted) = muted {
            system::apply_level(&device, if muted { config::LevelMode::Mute } else { config::LevelMode::Unmute }, 0)?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The user's Shortcuts, by name (macOS)
#[tauri::command]
pub async fn macros_shortcuts() -> Result<Vec<String>, String> {
    if !cfg!(target_os = "macos") {
        return Ok(Vec::new());
    }
    tauri::async_runtime::spawn_blocking(|| {
        let output = std::process::Command::new("shortcuts")
            .arg("list")
            .output()
            .map_err(|e| format!("Shortcuts: {e}"))?;
        let mut names: Vec<String> = String::from_utf8_lossy(&output.stdout)
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect();
        names.sort_by_key(|n| n.to_lowercase());
        Ok(names)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Lets the system sleep again and puts every app back at full level
pub fn release_system() {
    control::release();
    #[cfg(target_os = "macos")]
    tap::release_all();
}

#[tauri::command]
pub fn macros_set_autostart(app: tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    use tauri_plugin_autostart::ManagerExt;
    let launcher = app.autolaunch();
    if enabled {
        launcher.enable()
    } else {
        launcher.disable()
    }
    .map_err(|e| e.to_string())?;
    launcher.is_enabled().map_err(|e| e.to_string())
}

/// Where imported marketplace packs are kept: beside macros.json
fn imported_packs(state: &MacroState) -> PathBuf {
    state.shared.path.parent().map(|dir| dir.join("packs")).unwrap_or_else(|| PathBuf::from("packs"))
}

/// The marketplace: every pack that ships with the app or was imported,
/// with the reason a file can't be used in place of its pack
#[tauri::command]
pub async fn macros_packs(app: tauri::AppHandle, state: State<'_, MacroState>) -> Result<Vec<marketplace::Listing>, String> {
    let bundled = bundled_packs(&app);
    let imported = imported_packs(&state);
    // Thousands of files: off the main thread
    tauri::async_runtime::spawn_blocking(move || marketplace::list(bundled.as_deref(), &imported, marketplace::this_platform()))
        .await
        .map_err(|e| e.to_string())
}

/// One listed pack in full, with its bindings
#[tauri::command]
pub fn macros_pack(app: tauri::AppHandle, state: State<'_, MacroState>, origin: String, file: String) -> Result<marketplace::Pack, String> {
    marketplace::read(bundled_packs(&app).as_deref(), &imported_packs(&state), &origin, &file)
}

fn bundled_packs(app: &tauri::AppHandle) -> Option<PathBuf> {
    use tauri::Manager;
    marketplace::bundled_dir(app.path().resource_dir().ok())
}

/// Checks a pack file's text and keeps it with the imported packs
#[tauri::command]
pub fn macros_pack_import(state: State<'_, MacroState>, text: String) -> Result<marketplace::Pack, String> {
    marketplace::import(&text, &imported_packs(&state))
}

/// Takes an imported pack off the list (what it put into the setup stays)
#[tauri::command]
pub fn macros_pack_forget(state: State<'_, MacroState>, id: String) -> Result<(), String> {
    marketplace::forget(&id, &imported_packs(&state))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(kind: &'static str, control_id: u8, value: u8) -> HubInput {
        HubInput {
            addr: 3,
            control_id,
            kind,
            value,
        }
    }

    #[test]
    fn passthrough_rebuilds_the_hub_message() {
        assert_eq!(raw_midi(&input("note", 2, 1)), [0x92, 38, 100]);
        assert_eq!(raw_midi(&input("note", 2, 0)), [0x82, 38, 0]);
        assert_eq!(raw_midi(&input("cc", 12, 65)), [0xB2, 12, 65]);
    }

    #[test]
    fn toggle_macros_is_found_inside_groups() {
        let actions: Vec<Action> = serde_json::from_str(
            r#"[{ "type": "repeat", "count": 1, "actions": [{ "type": "toggleMacros" }] }]"#,
        )
        .unwrap();
        assert!(contains_toggle_macros(&actions));
        assert!(!contains_toggle_macros(&[Action::StopAll]));
    }

    #[test]
    fn ignore_encoder_click_drops_encoder_notes_only() {
        let mut config: Config = serde_json::from_str(
            r#"{
                "profiles": [{
                    "id": "default",
                    "name": "Default",
                    "bindings": [
                        { "addr": 1, "control": 5, "kind": "encoder", "triggers": [] },
                        { "addr": 2, "control": 12, "kind": "key", "triggers": [] }
                    ]
                }]
            }"#,
        )
        .unwrap();
        assert!(config.settings.ignore_encoder_click);

        // Bound encoder on addr 1: note ignored, CC turn kept
        let enc_note = HubInput { addr: 1, control_id: 5, kind: "note", value: 1 };
        let enc_cc = HubInput { addr: 1, control_id: 5, kind: "cc", value: 65 };
        assert!(should_ignore_input(&config, &enc_note, None));
        assert!(!should_ignore_input(&config, &enc_cc, None));

        // Unbound encoder on standard Macropad 2 (IDs 12–15): ID 13 ignored, key ID 0 kept
        let unbound_enc = HubInput { addr: 2, control_id: 13, kind: "note", value: 1 };
        let unbound_key = HubInput { addr: 2, control_id: 0, kind: "note", value: 1 };
        assert!(should_ignore_input(&config, &unbound_enc, None));
        assert!(!should_ignore_input(&config, &unbound_key, None));

        // Explicitly bound key on addr 2 ID 12 overrides standard layout and is NOT ignored
        let overridden_key = HubInput { addr: 2, control_id: 12, kind: "note", value: 1 };
        assert!(!should_ignore_input(&config, &overridden_key, None));

        // With the setting off, encoder notes go through
        config.settings.ignore_encoder_click = false;
        assert!(!should_ignore_input(&config, &enc_note, None));
        assert!(!should_ignore_input(&config, &unbound_enc, None));
    }
}

/// Talks to the real system; run by hand with `cargo test -- --ignored`
#[cfg(test)]
mod system_checks {
    use super::*;

    #[test]
    #[ignore]
    fn reads_the_system() {
        let front = context::frontmost(true);
        println!("front: {front:?}");
        assert!(front.is_some());
        let apps = context::all_apps();
        println!(
            "{} apps, {} running, {} with icons",
            apps.len(),
            apps.iter().filter(|a| a.running).count(),
            apps.iter().filter(|a| a.icon.is_some()).count()
        );
        assert!(apps.iter().any(|a| a.running));
        println!("output volume: {:?}", system_volume());
        println!("trusted: {}", system::accessibility_trusted(false));
    }

    /// Lists what the Mixer and the new actions read, changing nothing
    #[test]
    #[ignore]
    fn reads_devices_displays_and_apps() {
        let devices = control::audio_devices();
        println!("devices: {devices:?}");
        assert!(devices.iter().any(|d| !d.input && d.default));
        let brightness = display::brightness();
        println!("brightness: {brightness:?}");
        if let Ok(level) = brightness {
            display::set_brightness(level).unwrap();
        }
        let apps = system::audio_apps();
        println!("apps using sound: {:?}", apps.iter().map(|a| (&a.name, a.playing)).collect::<Vec<_>>());
        #[cfg(target_os = "macos")]
        println!("screens: {:?}", window::screens_for_test());
    }

    fn system_volume() -> Result<f32, String> {
        // Set to what it already is, so the check changes nothing
        let device = system::Device::Output;
        let level = system::level(&device)?;
        system::set_level(&device, level)?;
        Ok(level)
    }
}
