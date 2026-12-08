//! What the user set up: profiles of bindings, one binding per control. Saved
//! as JSON in the app's config folder; the webview edits it whole and sends it
//! back (src/device/macros/). Every field has a default, so a file written by
//! an older or newer app still loads.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const VERSION: u32 = 1;
/// The profile that applies when no app profile matches; it cannot be deleted
pub const DEFAULT_PROFILE: &str = "default";

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    #[serde(default)]
    pub version: u32,
    /// The master switch; the tray menu flips it too
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub profiles: Vec<Profile>,
    /// Layer names besides the base layer, in the order the editor lists them
    #[serde(default)]
    pub layers: Vec<String>,
    #[serde(default)]
    pub settings: Settings,
    /// Marketplace packs put into this setup (marketplace.rs)
    #[serde(default)]
    pub packs: Vec<InstalledPack>,
}

/// A pack put into the setup: which version, and where its bindings went
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPack {
    pub id: String,
    #[serde(default)]
    pub version: String,
    /// The profile its bindings are in
    pub profile: String,
    /// It made that profile, so removing the pack removes the profile once empty
    #[serde(default)]
    pub created_profile: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            version: VERSION,
            enabled: true,
            profiles: Vec::new(),
            layers: Vec::new(),
            settings: Settings::default(),
            packs: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Closing the window hides it; macros keep running from the tray
    pub close_to_tray: bool,
    /// macOS: controls without a macro go out again on the "OpenMacropad"
    /// virtual MIDI port, so a DAW can listen there instead of to the hub
    pub midi_passthrough: bool,
    /// Windows: the MIDI output port (e.g. a loopMIDI port) that MIDI actions
    /// use; on macOS they always use the app's virtual port
    pub midi_out_port: String,
    pub hud: HudSettings,
    /// The demo macros for Macropads 1–5 (src/device/macros/demo.js); the
    /// editor puts them in or takes them out when this changes
    pub demo_macros: bool,
    /// Ignore push switches on rotary encoders (only turns take effect)
    pub ignore_encoder_click: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            close_to_tray: true,
            midi_passthrough: false,
            midi_out_port: String::new(),
            hud: HudSettings::default(),
            demo_macros: true,
            ignore_encoder_click: true,
        }
    }
}

/// The pop-up that shows what a control did
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HudSettings {
    pub enabled: bool,
    /// Besides levels: window moves, apps, layers and the like
    pub actions: bool,
    pub position: HudPosition,
}

impl Default for HudSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            actions: true,
            position: HudPosition::Auto,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum HudPosition {
    /// Where the system shows its own: top right on macOS, bottom on Windows
    #[default]
    Auto,
    TopRight,
    TopCenter,
    Center,
    BottomCenter,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    /// Apps this profile follows; empty for the default profile
    #[serde(default)]
    pub apps: Vec<AppRef>,
    /// Only while the focused window's title contains this (ignoring case)
    #[serde(default)]
    pub title_contains: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub bindings: Vec<Binding>,
}

/// One app on both systems: a profile made on a Mac also follows the app on
/// Windows when both fields are filled in
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AppRef {
    pub name: String,
    /// macOS bundle identifier, e.g. com.adobe.Photoshop
    pub mac: String,
    /// Windows program file name, e.g. Photoshop.exe
    pub win: String,
    /// Where the app was found, to launch it again
    pub path: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ControlKind {
    Key,
    Encoder,
    Pot,
    Fader,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Binding {
    /// Bus address of the module (1–16)
    pub addr: u8,
    /// Firmware control ID on that module
    pub control: u8,
    /// "" for the base layer
    #[serde(default)]
    pub layer: String,
    pub kind: ControlKind,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub triggers: Vec<Trigger>,
    /// How long a press must last to count as a hold
    #[serde(default = "default_hold_ms")]
    pub hold_ms: u32,
    /// How soon the second tap of a double tap must come
    #[serde(default = "default_double_tap_ms")]
    pub double_tap_ms: u32,
    /// Encoders: turning faster fires more steps per detent
    #[serde(default)]
    pub acceleration: bool,
    /// Pots and faders
    #[serde(default)]
    pub value: Option<ValueTarget>,
    #[serde(default)]
    pub invert: bool,
    /// Pots and faders on a level: what happens when the level was changed
    /// elsewhere and no longer matches where the control sits
    #[serde(default)]
    pub takeover: Takeover,
    /// The marketplace pack it came from, until it is edited
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub pack: String,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Takeover {
    /// Does nothing until it reaches the level, then follows
    #[default]
    Pickup,
    /// Moves the level in proportion until the two meet
    Scale,
    /// Sets the level to where it is at once
    Jump,
}

pub fn default_hold_ms() -> u32 {
    400
}

pub fn default_double_tap_ms() -> u32 {
    250
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub enum TriggerOn {
    Press,
    Release,
    Tap,
    Hold,
    DoubleTap,
    TurnCw,
    TurnCcw,
    /// Turned while its push switch is held
    PushTurnCw,
    PushTurnCcw,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Overlap {
    /// Waits for the run before it
    #[default]
    Queue,
    /// Stops the run before it
    Restart,
    /// Does nothing while a run is going
    Ignore,
    /// Runs alongside
    Parallel,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Trigger {
    pub on: TriggerOn,
    #[serde(default)]
    pub actions: Vec<Action>,
    #[serde(default)]
    pub overlap: Overlap,
    /// Press triggers: runs again and again while the control is held
    #[serde(default)]
    pub repeat: Option<AutoRepeat>,
    /// Fires only while this other control is held (two-key combo); the other
    /// control then does not fire its own tap or release
    #[serde(default)]
    pub with: Option<ControlRef>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub struct ControlRef {
    pub addr: u8,
    pub control: u8,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoRepeat {
    pub delay_ms: u32,
    pub interval_ms: u32,
}

/// What a pot or fader drives, from its position
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ValueTarget {
    Volume,
    MicVolume,
    /// An app's level; an empty app means the one in front
    AppVolume {
        app: AppRef,
    },
    Brightness,
    MidiCc {
        channel: u8,
        cc: u8,
    },
    /// Splits the travel into zones; entering one runs its actions
    Zones {
        zones: Vec<Zone>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Zone {
    /// Position 0–127, inclusive
    pub from: u8,
    pub to: u8,
    #[serde(default)]
    pub actions: Vec<Action>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Modifier {
    /// Cmd on macOS, Ctrl on Windows
    Primary,
    Ctrl,
    Alt,
    Shift,
    /// Cmd on macOS, the Windows key on Windows
    Meta,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum MediaKey {
    PlayPause,
    Next,
    Previous,
    Stop,
    VolumeUp,
    VolumeDown,
    Mute,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum MouseButton {
    Left,
    Right,
    Middle,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ShellKind {
    /// zsh on macOS, PowerShell on Windows
    #[default]
    Default,
    Zsh,
    Bash,
    Powershell,
    Cmd,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum LayerMode {
    /// On while the control is held
    Hold,
    Toggle,
    /// The only layer on
    Set,
    /// Back to the base layer
    Clear,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ProfileMode {
    /// Stay on this profile whatever app is in front
    Lock,
    /// Follow the app in front again
    Follow,
    /// Lock, or follow again when already locked to it
    Toggle,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum LevelMode {
    /// Set to `value` percent
    Set,
    /// Change by `value` percentage points
    Change,
    Mute,
    Unmute,
    ToggleMute,
}

/// Where the window in front goes
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum WindowOp {
    LeftHalf,
    RightHalf,
    TopHalf,
    BottomHalf,
    LeftThird,
    CenterThird,
    RightThird,
    LeftTwoThirds,
    RightTwoThirds,
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
    Maximize,
    AlmostMaximize,
    Center,
    /// Back to where it was before the last move
    Restore,
    NextDisplay,
    PreviousDisplay,
    Minimize,
    FullScreen,
    Close,
    /// `frame`, in percent of the screen
    Custom,
}

/// Part of the screen, in percent from the top left
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Frame {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AppOp {
    Quit,
    Hide,
    /// Brings it to the front, or hides it when it is already there
    Toggle,
    /// Hides every app but this one
    HideOthers,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SystemOp {
    LockScreen,
    Sleep,
    DisplaySleep,
    ScreenSaver,
    ShowDesktop,
    /// Mission Control on macOS, Task view on Windows
    MissionControl,
    DarkMode,
    EmptyTrash,
    ScreenshotArea,
    ScreenshotWindow,
    ScreenshotScreen,
    /// The system's screenshot tools (macOS toolbar, Windows Snipping Tool)
    ScreenshotTools,
    /// Keeps the computer and display awake until run again
    KeepAwake,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum MidiKind {
    Note,
    Cc,
    Program,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Header {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    /// A shortcut: modifiers held around one key (which may be empty)
    Keys {
        #[serde(default)]
        modifiers: Vec<Modifier>,
        #[serde(default)]
        key: String,
    },
    /// Held down until the control is released
    HoldKeys {
        #[serde(default)]
        modifiers: Vec<Modifier>,
        #[serde(default)]
        key: String,
    },
    KeyDown {
        key: String,
    },
    KeyUp {
        key: String,
    },
    Text {
        text: String,
        /// Through the clipboard, which is put back afterwards
        #[serde(default)]
        paste: bool,
    },
    Media {
        key: MediaKey,
    },
    MouseClick {
        button: MouseButton,
        #[serde(default = "one")]
        count: u8,
    },
    MouseScroll {
        #[serde(default)]
        x: i32,
        #[serde(default)]
        y: i32,
    },
    MouseMove {
        x: i32,
        y: i32,
        #[serde(default)]
        relative: bool,
    },
    /// A URL, file or folder
    Open {
        target: String,
    },
    /// Opens the app, or brings it to the front, and can then put its
    /// window in a layout
    LaunchApp {
        app: AppRef,
        #[serde(default)]
        window: Option<WindowOp>,
        #[serde(default)]
        frame: Option<Frame>,
    },
    Shell {
        command: String,
        #[serde(default)]
        shell: ShellKind,
    },
    /// macOS only
    AppleScript {
        script: String,
    },
    /// macOS only: runs a Shortcuts shortcut by name
    AppleShortcut {
        name: String,
        /// Handed to the shortcut as its input
        #[serde(default)]
        input: String,
    },
    Http {
        #[serde(default = "get")]
        method: String,
        url: String,
        #[serde(default)]
        body: String,
        #[serde(default)]
        headers: Vec<Header>,
    },
    Midi {
        kind: MidiKind,
        /// 1–16
        channel: u8,
        number: u8,
        #[serde(default)]
        value: u8,
    },
    Delay {
        ms: u32,
    },
    Repeat {
        count: u32,
        #[serde(default)]
        actions: Vec<Action>,
    },
    /// Runs `a`, then `b` the next time, and so on
    Toggle {
        #[serde(default)]
        a: Vec<Action>,
        #[serde(default)]
        b: Vec<Action>,
    },
    /// Runs the next step each time
    Cycle {
        #[serde(default)]
        steps: Vec<Vec<Action>>,
    },
    Layer {
        mode: LayerMode,
        #[serde(default)]
        name: String,
    },
    Profile {
        mode: ProfileMode,
        #[serde(default)]
        id: String,
    },
    Volume {
        mode: LevelMode,
        #[serde(default)]
        value: i32,
    },
    Mic {
        mode: LevelMode,
        #[serde(default)]
        value: i32,
    },
    /// An app's level; an empty app means the one in front
    AppVolume {
        app: AppRef,
        mode: LevelMode,
        #[serde(default)]
        value: i32,
    },
    Brightness {
        mode: LevelMode,
        #[serde(default)]
        value: i32,
    },
    /// Moves, resizes or otherwise handles the window in front
    Window {
        op: WindowOp,
        #[serde(default)]
        frame: Option<Frame>,
    },
    /// An app, or the one in front when it names none
    App {
        op: AppOp,
        #[serde(default)]
        app: AppRef,
    },
    System {
        op: SystemOp,
    },
    /// Makes a device the default; an empty name moves to the next one
    AudioDevice {
        #[serde(default)]
        input: bool,
        #[serde(default)]
        name: String,
    },
    /// Shows a message in the pop-up
    Notify {
        #[serde(default)]
        title: String,
        #[serde(default)]
        message: String,
    },
    /// Puts text on the clipboard
    Clipboard {
        text: String,
    },
    /// Stops every macro that is running
    StopAll,
    /// Turns all macros off or on (the control with this action keeps working)
    ToggleMacros,
}

fn one() -> u8 {
    1
}

fn get() -> String {
    "GET".into()
}

impl Config {
    /// Fills in what an older or hand-edited file may lack
    pub fn normalize(&mut self) {
        self.version = VERSION;
        if !self.profiles.iter().any(|p| p.id == DEFAULT_PROFILE) {
            self.profiles.insert(
                0,
                Profile {
                    id: DEFAULT_PROFILE.into(),
                    name: "Default".into(),
                    apps: Vec::new(),
                    title_contains: String::new(),
                    enabled: true,
                    bindings: Vec::new(),
                },
            );
        }
        if let Some(default) = self.profiles.iter_mut().find(|p| p.id == DEFAULT_PROFILE) {
            default.apps.clear();
            default.title_contains.clear();
            default.enabled = true;
        }
    }
}

impl Profile {
    #[cfg(test)]
    pub fn binding(&self, addr: u8, control: u8, layer: &str) -> Option<&Binding> {
        self.bindings
            .iter()
            .find(|b| b.addr == addr && b.control == control && b.layer == layer)
    }
}

impl AppRef {
    /// Does this entry name the app in front? Matching ignores case: Windows
    /// file names do, and bundle IDs are not meant to differ only by case.
    pub fn matches(&self, app: &super::context::AppInfo) -> bool {
        let id = if cfg!(target_os = "macos") {
            &self.mac
        } else {
            &self.win
        };
        !id.is_empty() && id.eq_ignore_ascii_case(&app.id)
    }
}

/// Reads the file; a missing or unreadable one gives the empty setup, and an
/// unreadable one is kept aside so nothing the user made is overwritten
pub fn load(path: &Path) -> Config {
    let mut config = match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|err| {
            eprintln!("[macros] {}: {err}", path.display());
            let _ = fs::rename(path, path.with_extension("json.broken"));
            Config::default()
        }),
        Err(_) => Config::default(),
    };
    config.normalize();
    config
}

/// Writes a temporary file and renames it over the old one, so a crash
/// mid-write never leaves half a file
pub fn save(path: &Path, config: &Config) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp: PathBuf = path.with_extension("json.tmp");
    let mut file = fs::File::create(&tmp)?;
    file.write_all(&serde_json::to_vec_pretty(config)?)?;
    file.sync_all()?;
    fs::rename(&tmp, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_file_gets_a_default_profile() {
        let mut config: Config = serde_json::from_str("{}").unwrap();
        config.normalize();
        assert_eq!(config.profiles.len(), 1);
        assert_eq!(config.profiles[0].id, DEFAULT_PROFILE);
        assert!(config.enabled);
        assert!(config.settings.close_to_tray);
        assert!(config.settings.demo_macros);
        assert!(config.settings.ignore_encoder_click);
    }

    #[test]
    fn binding_round_trips() {
        let json = r#"{
            "profiles": [{ "id": "default", "name": "Default", "bindings": [{
                "addr": 2, "control": 5, "kind": "key",
                "triggers": [{ "on": "tap", "actions": [
                    { "type": "keys", "modifiers": ["primary", "shift"], "key": "z" },
                    { "type": "delay", "ms": 50 },
                    { "type": "toggle", "a": [{ "type": "media", "key": "playPause" }] }
                ]}]
            }]}]
        }"#;
        let config: Config = serde_json::from_str(json).unwrap();
        let binding = config.profiles[0].binding(2, 5, "").unwrap();
        assert_eq!(binding.hold_ms, 400);
        assert_eq!(binding.triggers[0].actions.len(), 3);
        let again: Config =
            serde_json::from_str(&serde_json::to_string(&config).unwrap()).unwrap();
        assert_eq!(again.profiles[0].bindings[0].triggers[0].on, TriggerOn::Tap);
    }

    #[test]
    fn open_app_takes_an_optional_window_layout() {
        let plain: Action =
            serde_json::from_str(r#"{ "type": "launchApp", "app": { "name": "Figma", "mac": "com.figma.Desktop" } }"#).unwrap();
        assert!(matches!(plain, Action::LaunchApp { window: None, frame: None, .. }));
        let placed: Action = serde_json::from_str(
            r#"{ "type": "launchApp", "app": { "name": "Figma" }, "window": "leftHalf", "frame": null }"#,
        )
        .unwrap();
        assert!(matches!(placed, Action::LaunchApp { window: Some(WindowOp::LeftHalf), .. }));
    }

    #[test]
    fn unknown_fields_are_ignored() {
        let config: Config =
            serde_json::from_str(r#"{ "future": 1, "settings": { "other": true } }"#).unwrap();
        assert!(config.settings.close_to_tray);
        assert!(config.settings.ignore_encoder_click);

        let off: Config = serde_json::from_str(
            r#"{ "settings": { "ignoreEncoderClick": false } }"#,
        )
        .unwrap();
        assert!(!off.settings.ignore_encoder_click);
    }
}
