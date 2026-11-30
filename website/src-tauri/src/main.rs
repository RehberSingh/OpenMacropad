#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod device;
mod downloads;
mod macros;

use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, RunEvent, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;

/// Launch at login starts the app with this, in the tray only
const HIDDEN_ARG: &str = "--hidden";

#[cfg(target_os = "macos")]
const TRAY_ICON: &[u8] = include_bytes!("../icons/tray.png");
#[cfg(not(target_os = "macos"))]
const TRAY_ICON: &[u8] = include_bytes!("../icons/32x32.png");

fn show_window(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.set_dock_visibility(true);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn hide_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    // Hidden, the app lives in the menu bar only
    #[cfg(target_os = "macos")]
    let _ = app.set_dock_visibility(false);
}

/// The menu bar (macOS) or notification area (Windows) icon that keeps macros
/// within reach while the window is closed
fn build_tray(app: &AppHandle, shared: std::sync::Arc<macros::Shared>) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Open OpenMacropad", true, None::<&str>)?;
    let enabled = CheckMenuItem::with_id(
        app,
        "enabled",
        "Macros on",
        true,
        shared.enabled(),
        None::<&str>,
    )?;
    let stop = MenuItem::with_id(app, "stop", "Stop running macros", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit OpenMacropad", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &show,
            &PredefinedMenuItem::separator(app)?,
            &enabled,
            &stop,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    let check = enabled.clone();
    shared.on_state(move |on| {
        let _ = check.set_checked(on);
    });
    let menu_shared = shared.clone();
    TrayIconBuilder::with_id("main")
        .icon(Image::from_bytes(TRAY_ICON)?)
        .icon_as_template(cfg!(target_os = "macos"))
        .tooltip("OpenMacropad")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "show" => show_window(app),
            "enabled" => menu_shared.set_enabled(!menu_shared.enabled()),
            "stop" => menu_shared.stop_all(),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![HIDDEN_ARG]),
        ))
        .setup(|app| {
            // The main window is made here rather than from tauri.conf.json
            // ("create": false), because only a window built in code can take
            // a download handler
            app.manage(downloads::Downloads::default());
            let config = app
                .config()
                .app
                .windows
                .iter()
                .find(|window| window.label == "main")
                .cloned()
                .expect("tauri.conf.json has the main window");
            let handle = app.handle().clone();
            WebviewWindowBuilder::from_config(app.handle(), &config)?
                .on_download(move |_, event| downloads::on_download(&handle, event))
                .build()?;

            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("openmacropad"));
            let macros = macros::MacroState::new(config_dir);
            let shared = macros.shared();
            let sink = macros.input_sink();
            app.manage(macros);
            let resources = app.path().resource_dir().ok();
            app.manage(device::DeviceState::new(resources, Some(Box::new(sink))));
            build_tray(app.handle(), shared)?;
            if let Err(err) = macros::hud::init(app.handle()) {
                eprintln!("[macros] pop-up: {err}");
            }
            if std::env::args().any(|arg| arg == HIDDEN_ARG) {
                hide_window(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() != "main" {
                    return;
                }
                let state = window.state::<macros::MacroState>();
                if state.shared().config().settings.close_to_tray {
                    api.prevent_close();
                    hide_window(window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            device::device_watch,
            device::firmware_images,
            device::flash_module,
            device::flash_hub,
            macros::macros_load,
            macros::macros_save,
            macros::macros_watch,
            macros::macros_status,
            macros::macros_apps,
            macros::macros_icon,
            macros::macros_request_access,
            macros::macros_test,
            macros::macros_stop_all,
            macros::macros_set_enabled,
            macros::macros_set_layers,
            macros::macros_set_autostart,
            macros::macros_mixer,
            macros::macros_mixer_set,
            macros::macros_shortcuts,
            macros::macros_packs,
            macros::macros_pack,
            macros::macros_pack_import,
            macros::macros_pack_forget,
            macros::hud_watch,
            macros::hud_preview,
            downloads::downloads_watch,
            downloads::download_reveal
        ])
        .build(tauri::generate_context!())
        .expect("error while building OpenMacropad")
        .run(|#[cfg_attr(not(target_os = "macos"), allow(unused_variables))] app, event| {
            match event {
                // Clicking the Dock icon brings the hidden window back (macOS only)
                #[cfg(target_os = "macos")]
                RunEvent::Reopen { .. } => show_window(app),
                RunEvent::Exit => macros::release_system(),
                _ => {}
            }
        });
}
