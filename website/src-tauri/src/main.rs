#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod device;

use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let resources = app.path().resource_dir().ok();
            app.manage(device::DeviceState::new(resources));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            device::device_watch,
            device::firmware_images,
            device::flash_module,
            device::flash_hub
        ])
        .run(tauri::generate_context!())
        .expect("error while running OpenMacropad");
}
