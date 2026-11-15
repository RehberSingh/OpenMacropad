//! The pop-up that shows what a control just did, like the system's own
//! volume and brightness pop-ups: the level as a bar, a muted app, the window
//! layout, the layer. It is a small always-on-top window with the system's
//! translucent material that never takes focus or clicks, on the display
//! with the pointer; popup.html draws it, fed through `hud_watch`.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

use super::config::{HudPosition, HudSettings};

pub const LABEL: &str = "hud";
/// Logical size of the pop-up
const WIDTH: f64 = 300.0;
const HEIGHT: f64 = 64.0;
/// Gap to the screen edge, logical
const MARGIN: f64 = 12.0;
const SHOW_FOR: Duration = Duration::from_millis(1400);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    /// One of the icons hud.html draws
    pub icon: &'static str,
    pub title: String,
    /// A second line, or the value text beside a level
    pub detail: String,
    /// 0–1 for a level bar
    pub level: Option<f32>,
    pub muted: bool,
    /// An app icon as a data URL, in place of `icon`
    pub image: Option<String>,
    /// 0–1: where a pot or fader sits on the level bar, while it is out of step
    pub marker: Option<f32>,
}

impl Message {
    pub fn new(icon: &'static str, title: impl Into<String>) -> Self {
        Self {
            icon,
            title: title.into(),
            detail: String::new(),
            level: None,
            muted: false,
            image: None,
            marker: None,
        }
    }

    pub fn marker(mut self, pos: f32) -> Self {
        self.marker = Some(pos.clamp(0.0, 1.0));
        self
    }

    pub fn detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = detail.into();
        self
    }

    pub fn level(mut self, level: f32, muted: bool) -> Self {
        self.level = Some(level.clamp(0.0, 1.0));
        self.muted = muted;
        self.detail = if muted {
            "Muted".into()
        } else {
            format!("{}%", (level * 100.0).round())
        };
        self
    }

    pub fn image(mut self, image: Option<String>) -> Self {
        self.image = image;
        self
    }
}

struct Hud {
    app: AppHandle,
    channel: Mutex<Option<Channel<Message>>>,
    /// Each show bumps it; the hide waits to see it unchanged
    shown: AtomicU64,
}

static HUD: OnceLock<Hud> = OnceLock::new();

/// Makes the pop-up window, hidden; called once at start
pub fn init(app: &AppHandle) -> tauri::Result<()> {
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("popup.html".into()))
        .title("OpenMacropad")
        .inner_size(WIDTH, HEIGHT)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .visible(false)
        .effects(tauri::utils::config::WindowEffectsConfig {
            effects: vec![if cfg!(windows) {
                tauri::window::Effect::Acrylic
            } else {
                tauri::window::Effect::Popover
            }],
            state: Some(tauri::window::EffectState::Active),
            radius: Some(18.0),
            color: None,
            interactive: false,
        })
        .build()?;
    let _ = window.set_ignore_cursor_events(true);
    imp::prepare(&window);
    let _ = HUD.set(Hud {
        app: app.clone(),
        channel: Mutex::new(None),
        shown: AtomicU64::new(0),
    });
    Ok(())
}

/// hud.html asks for its messages here
pub fn watch(channel: Channel<Message>) {
    if let Some(hud) = HUD.get() {
        *hud.channel.lock().unwrap_or_else(|e| e.into_inner()) = Some(channel);
    }
}

/// Shows a message, if the pop-up is on; `level` says it is a level change,
/// shown even when other messages are turned off
pub fn show(settings: &HudSettings, message: Message) {
    if !settings.enabled || (message.level.is_none() && !settings.actions) {
        return;
    }
    let Some(hud) = HUD.get() else {
        return;
    };
    if let Some(channel) = hud.channel.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        let _ = channel.send(message);
    } else {
        return;
    }
    let generation = hud.shown.fetch_add(1, Ordering::Relaxed) + 1;
    let position = settings.position;
    let app = hud.app.clone();
    let _ = hud.app.run_on_main_thread(move || {
        if let Some(window) = app.get_webview_window(LABEL) {
            place(&app, &window, position);
            imp::show(&window);
        }
    });
    thread::spawn(move || {
        thread::sleep(SHOW_FOR);
        let Some(hud) = HUD.get() else {
            return;
        };
        if hud.shown.load(Ordering::Relaxed) != generation {
            return;
        }
        let app = hud.app.clone();
        let _ = hud.app.run_on_main_thread(move || {
            if let Some(window) = app.get_webview_window(LABEL) {
                imp::hide(&window);
            }
        });
    });
}

/// On the display with the pointer, where that system shows its own pop-ups
/// unless the settings say otherwise
fn place(app: &AppHandle, window: &tauri::WebviewWindow, position: HudPosition) {
    let monitor = app
        .cursor_position()
        .ok()
        .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        return;
    };
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let (w, h, m) = (WIDTH * scale, HEIGHT * scale, MARGIN * scale);
    let (ax, ay) = (f64::from(area.position.x), f64::from(area.position.y));
    let (aw, ah) = (f64::from(area.size.width), f64::from(area.size.height));
    let position = match position {
        HudPosition::Auto if cfg!(windows) => HudPosition::BottomCenter,
        HudPosition::Auto => HudPosition::TopRight,
        other => other,
    };
    let (x, y) = match position {
        HudPosition::TopRight | HudPosition::Auto => (ax + aw - w - m, ay + m),
        HudPosition::TopCenter => (ax + (aw - w) / 2.0, ay + m),
        HudPosition::Center => (ax + (aw - w) / 2.0, ay + (ah - h) / 2.0),
        HudPosition::BottomCenter => (ax + (aw - w) / 2.0, ay + ah - h - m * 4.0),
    };
    let _ = window.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32));
}

#[cfg(target_os = "macos")]
mod imp {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;

    /// NSStatusWindowLevel: over full-screen apps, like the system's pop-ups
    const STATUS_LEVEL: isize = 25;
    /// canJoinAllSpaces | stationary | ignoresCycle | fullScreenAuxiliary
    const BEHAVIOR: usize = 1 | 16 | 64 | 256;

    fn ns_window(window: &tauri::WebviewWindow) -> Option<&AnyObject> {
        window.ns_window().ok().and_then(|p| unsafe { (p as *const AnyObject).as_ref() })
    }

    pub fn prepare(window: &tauri::WebviewWindow) {
        if let Some(ns) = ns_window(window) {
            unsafe {
                let _: () = msg_send![ns, setLevel: STATUS_LEVEL];
                let _: () = msg_send![ns, setCollectionBehavior: BEHAVIOR];
                let _: () = msg_send![ns, setIgnoresMouseEvents: true];
                let _: () = msg_send![ns, setHidesOnDeactivate: false];
                let _: () = msg_send![ns, setAlphaValue: 0.0f64];
            }
        }
    }

    /// Ordered front without activating this app, so the app in front keeps
    /// the keyboard
    pub fn show(window: &tauri::WebviewWindow) {
        if let Some(ns) = ns_window(window) {
            unsafe {
                let _: () = msg_send![ns, setAlphaValue: 1.0f64];
                let _: () = msg_send![ns, orderFrontRegardless];
            }
        }
    }

    pub fn hide(window: &tauri::WebviewWindow) {
        if let Some(ns) = ns_window(window) {
            unsafe {
                let animator: &AnyObject = msg_send![ns, animator];
                let _: () = msg_send![animator, setAlphaValue: 0.0f64];
            }
        }
    }
}

#[cfg(windows)]
mod imp {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, ShowWindow, GWL_EXSTYLE, SW_HIDE, SW_SHOWNOACTIVATE,
        WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
    };

    fn hwnd(window: &tauri::WebviewWindow) -> Option<HWND> {
        window.hwnd().ok().map(|h| HWND(h.0 as _))
    }

    pub fn prepare(window: &tauri::WebviewWindow) {
        if let Some(hwnd) = hwnd(window) {
            unsafe {
                let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
                SetWindowLongPtrW(
                    hwnd,
                    GWL_EXSTYLE,
                    style | (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0 | WS_EX_TRANSPARENT.0) as isize,
                );
                let round = DWMWCP_ROUND;
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_WINDOW_CORNER_PREFERENCE,
                    &round as *const _ as *const _,
                    std::mem::size_of_val(&round) as u32,
                );
            }
        }
    }

    pub fn show(window: &tauri::WebviewWindow) {
        if let Some(hwnd) = hwnd(window) {
            unsafe {
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            }
        }
    }

    pub fn hide(window: &tauri::WebviewWindow) {
        if let Some(hwnd) = hwnd(window) {
            unsafe {
                let _ = ShowWindow(hwnd, SW_HIDE);
            }
        }
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
mod imp {
    pub fn prepare(_: &tauri::WebviewWindow) {}
    pub fn show(window: &tauri::WebviewWindow) {
        let _ = window.show();
    }
    pub fn hide(window: &tauri::WebviewWindow) {
        let _ = window.hide();
    }
}
