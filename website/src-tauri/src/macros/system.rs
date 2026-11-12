//! What macros need from the system beyond keys and the mouse: the output and
//! input levels (CoreAudio on macOS, the Windows Core Audio endpoints and
//! sessions on Windows) and, on macOS, the Accessibility permission without
//! which every synthetic key is silently dropped.

use super::config::{AppRef, LevelMode};

#[derive(Debug, Clone)]
pub enum Device {
    Output,
    Input,
    /// Windows only: one app's mixer slider
    #[cfg_attr(not(windows), allow(dead_code))]
    App(AppRef),
}

/// Applies a level action: percentages for Set and Change
pub fn apply_level(device: &Device, mode: LevelMode, value: i32) -> Result<(), String> {
    match mode {
        LevelMode::Set => set_level(device, value as f32 / 100.0),
        LevelMode::Change => {
            let now = imp::volume(device)?;
            set_level(device, now + value as f32 / 100.0)
        }
        LevelMode::Mute => imp::set_mute(device, true),
        LevelMode::Unmute => imp::set_mute(device, false),
        LevelMode::ToggleMute => {
            let muted = imp::muted(device)?;
            imp::set_mute(device, !muted)
        }
    }
}

/// Sets the level, 0–1; raising it unmutes, as the volume keys do
pub fn set_level(device: &Device, level: f32) -> Result<(), String> {
    let level = level.clamp(0.0, 1.0);
    imp::set_volume(device, level)?;
    if level > 0.0 && imp::muted(device).unwrap_or(false) {
        imp::set_mute(device, false)?;
    }
    Ok(())
}

pub use imp::{accessibility_trusted, open_accessibility_settings};

#[cfg(test)]
pub fn level(device: &Device) -> Result<f32, String> {
    imp::volume(device)
}

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::c_void;
    use std::sync::Mutex;

    use core_foundation::base::TCFType;
    use core_foundation::boolean::CFBoolean;
    use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
    use core_foundation::string::{CFString, CFStringRef};

    use super::Device;

    #[repr(C)]
    struct Address {
        selector: u32,
        scope: u32,
        element: u32,
    }

    const fn code(tag: &[u8; 4]) -> u32 {
        u32::from_be_bytes(*tag)
    }

    const SYSTEM_OBJECT: u32 = 1;
    const DEFAULT_OUTPUT: u32 = code(b"dOut");
    const DEFAULT_INPUT: u32 = code(b"dIn ");
    const SCOPE_GLOBAL: u32 = code(b"glob");
    const SCOPE_OUTPUT: u32 = code(b"outp");
    const SCOPE_INPUT: u32 = code(b"inpt");
    const VIRTUAL_MAIN_VOLUME: u32 = code(b"vmvc");
    const VOLUME_SCALAR: u32 = code(b"volm");
    const MUTE: u32 = code(b"mute");

    #[link(name = "CoreAudio", kind = "framework")]
    extern "C" {
        fn AudioObjectGetPropertyData(
            id: u32,
            address: *const Address,
            qualifier_size: u32,
            qualifier: *const c_void,
            size: *mut u32,
            data: *mut c_void,
        ) -> i32;
        fn AudioObjectSetPropertyData(
            id: u32,
            address: *const Address,
            qualifier_size: u32,
            qualifier: *const c_void,
            size: u32,
            data: *const c_void,
        ) -> i32;
        fn AudioObjectHasProperty(id: u32, address: *const Address) -> u8;
    }

    // The volume slider in Control Center is a "virtual main volume" that
    // AudioToolbox works out over the device's channels
    #[link(name = "AudioToolbox", kind = "framework")]
    extern "C" {
        fn AudioHardwareServiceGetPropertyData(
            id: u32,
            address: *const Address,
            qualifier_size: u32,
            qualifier: *const c_void,
            size: *mut u32,
            data: *mut c_void,
        ) -> i32;
        fn AudioHardwareServiceSetPropertyData(
            id: u32,
            address: *const Address,
            qualifier_size: u32,
            qualifier: *const c_void,
            size: u32,
            data: *const c_void,
        ) -> i32;
        fn AudioHardwareServiceHasProperty(id: u32, address: *const Address) -> u8;
    }

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXIsProcessTrustedWithOptions(options: CFDictionaryRef) -> bool;
        static kAXTrustedCheckOptionPrompt: CFStringRef;
    }

    fn device_id(device: &Device) -> Result<(u32, u32), String> {
        let (selector, scope) = match device {
            Device::Output => (DEFAULT_OUTPUT, SCOPE_OUTPUT),
            Device::Input => (DEFAULT_INPUT, SCOPE_INPUT),
            Device::App(_) => return Err("macOS has no per-app volume".into()),
        };
        let address = Address {
            selector,
            scope: SCOPE_GLOBAL,
            element: 0,
        };
        let mut id = 0u32;
        let mut size = 4u32;
        let err = unsafe {
            AudioObjectGetPropertyData(
                SYSTEM_OBJECT,
                &address,
                0,
                std::ptr::null(),
                &mut size,
                &mut id as *mut u32 as *mut c_void,
            )
        };
        if err != 0 || id == 0 {
            return Err("No audio device".into());
        }
        Ok((id, scope))
    }

    pub fn volume(device: &Device) -> Result<f32, String> {
        let (id, scope) = device_id(device)?;
        let address = Address {
            selector: VIRTUAL_MAIN_VOLUME,
            scope,
            element: 0,
        };
        let mut level = 0f32;
        let mut size = 4u32;
        unsafe {
            if AudioHardwareServiceHasProperty(id, &address) != 0
                && AudioHardwareServiceGetPropertyData(
                    id,
                    &address,
                    0,
                    std::ptr::null(),
                    &mut size,
                    &mut level as *mut f32 as *mut c_void,
                ) == 0
            {
                return Ok(level);
            }
            for element in [0, 1] {
                let address = Address {
                    selector: VOLUME_SCALAR,
                    scope,
                    element,
                };
                if AudioObjectHasProperty(id, &address) != 0
                    && AudioObjectGetPropertyData(
                        id,
                        &address,
                        0,
                        std::ptr::null(),
                        &mut size,
                        &mut level as *mut f32 as *mut c_void,
                    ) == 0
                {
                    return Ok(level);
                }
            }
        }
        Err("This audio device has no volume control".into())
    }

    pub fn set_volume(device: &Device, level: f32) -> Result<(), String> {
        let (id, scope) = device_id(device)?;
        let address = Address {
            selector: VIRTUAL_MAIN_VOLUME,
            scope,
            element: 0,
        };
        unsafe {
            if AudioHardwareServiceHasProperty(id, &address) != 0
                && AudioHardwareServiceSetPropertyData(
                    id,
                    &address,
                    0,
                    std::ptr::null(),
                    4,
                    &level as *const f32 as *const c_void,
                ) == 0
            {
                return Ok(());
            }
            // No virtual main volume: set each channel that has a volume
            let mut any = false;
            for element in 0..=2 {
                let address = Address {
                    selector: VOLUME_SCALAR,
                    scope,
                    element,
                };
                if AudioObjectHasProperty(id, &address) != 0 {
                    any |= AudioObjectSetPropertyData(
                        id,
                        &address,
                        0,
                        std::ptr::null(),
                        4,
                        &level as *const f32 as *const c_void,
                    ) == 0;
                }
            }
            if any {
                Ok(())
            } else {
                Err("This audio device has no volume control".into())
            }
        }
    }

    /// A microphone without a mute switch is "muted" by setting it to 0; the
    /// level it had comes back on unmute
    static INPUT_BEFORE_MUTE: Mutex<Option<f32>> = Mutex::new(None);

    fn mute_address(scope: u32) -> Address {
        Address {
            selector: MUTE,
            scope,
            element: 0,
        }
    }

    pub fn muted(device: &Device) -> Result<bool, String> {
        let (id, scope) = device_id(device)?;
        let address = mute_address(scope);
        let mut value = 0u32;
        let mut size = 4u32;
        unsafe {
            if AudioObjectHasProperty(id, &address) != 0
                && AudioObjectGetPropertyData(
                    id,
                    &address,
                    0,
                    std::ptr::null(),
                    &mut size,
                    &mut value as *mut u32 as *mut c_void,
                ) == 0
            {
                return Ok(value != 0);
            }
        }
        if matches!(device, Device::Input) {
            return Ok(INPUT_BEFORE_MUTE.lock().unwrap_or_else(|e| e.into_inner()).is_some()
                || volume(device)? == 0.0);
        }
        Ok(false)
    }

    pub fn set_mute(device: &Device, mute: bool) -> Result<(), String> {
        let (id, scope) = device_id(device)?;
        let address = mute_address(scope);
        let value = u32::from(mute);
        unsafe {
            if AudioObjectHasProperty(id, &address) != 0
                && AudioObjectSetPropertyData(
                    id,
                    &address,
                    0,
                    std::ptr::null(),
                    4,
                    &value as *const u32 as *const c_void,
                ) == 0
            {
                return Ok(());
            }
        }
        if !matches!(device, Device::Input) {
            return Err("This audio device cannot mute".into());
        }
        let mut before = INPUT_BEFORE_MUTE.lock().unwrap_or_else(|e| e.into_inner());
        if mute {
            if before.is_none() {
                *before = Some(volume(device)?);
            }
            set_volume(device, 0.0)
        } else {
            let level = before.take().unwrap_or(0.75);
            set_volume(device, level)
        }
    }

    /// Whether macOS lets this app send input; `prompt` shows the system's
    /// own dialog the first time
    pub fn accessibility_trusted(prompt: bool) -> bool {
        unsafe {
            let key = CFString::wrap_under_get_rule(kAXTrustedCheckOptionPrompt);
            let options = CFDictionary::from_CFType_pairs(&[(
                key.as_CFType(),
                CFBoolean::from(prompt).as_CFType(),
            )]);
            AXIsProcessTrustedWithOptions(options.as_concrete_TypeRef())
        }
    }

    pub fn open_accessibility_settings() {
        let _ = std::process::Command::new("open")
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
            .spawn();
    }
}

#[cfg(windows)]
mod imp {
    use std::path::Path;

    use windows::core::{Interface, BOOL, PWSTR};
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eCapture, eConsole, eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDevice,
        IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    use super::super::config::AppRef;
    use super::Device;

    fn com() {
        // Already initialised on this thread is fine too
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
    }

    fn endpoint(capture: bool) -> Result<IMMDevice, String> {
        com();
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
            enumerator
                .GetDefaultAudioEndpoint(if capture { eCapture } else { eRender }, eConsole)
                .map_err(|_| "No audio device".to_string())
        }
    }

    fn endpoint_volume(capture: bool) -> Result<IAudioEndpointVolume, String> {
        unsafe {
            endpoint(capture)?
                .Activate(CLSCTX_ALL, None)
                .map_err(|e| e.to_string())
        }
    }

    fn process_file_name(pid: u32) -> Option<String> {
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buffer = [0u16; 1024];
            let mut len = buffer.len() as u32;
            let ok = QueryFullProcessImageNameW(
                process,
                PROCESS_NAME_WIN32,
                PWSTR(buffer.as_mut_ptr()),
                &mut len,
            );
            let _ = CloseHandle(process);
            ok.ok()?;
            let path = String::from_utf16_lossy(&buffer[..len as usize]);
            Path::new(&path)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
        }
    }

    /// Every mixer session of the app: browsers and games often have several
    fn sessions(app: &AppRef) -> Result<Vec<ISimpleAudioVolume>, String> {
        if app.win.is_empty() {
            return Err(format!("{} has no Windows program name", app.name));
        }
        unsafe {
            let manager: IAudioSessionManager2 = endpoint(false)?
                .Activate(CLSCTX_ALL, None)
                .map_err(|e| e.to_string())?;
            let list = manager.GetSessionEnumerator().map_err(|e| e.to_string())?;
            let count = list.GetCount().map_err(|e| e.to_string())?;
            let mut found = Vec::new();
            for i in 0..count {
                let Ok(control) = list.GetSession(i) else {
                    continue;
                };
                let Ok(control2) = control.cast::<IAudioSessionControl2>() else {
                    continue;
                };
                let Ok(pid) = control2.GetProcessId() else {
                    continue;
                };
                if process_file_name(pid).is_some_and(|name| name.eq_ignore_ascii_case(&app.win)) {
                    if let Ok(volume) = control.cast::<ISimpleAudioVolume>() {
                        found.push(volume);
                    }
                }
            }
            if found.is_empty() {
                Err(format!("{} is not playing sound", app.name))
            } else {
                Ok(found)
            }
        }
    }

    pub fn volume(device: &Device) -> Result<f32, String> {
        unsafe {
            match device {
                Device::Output | Device::Input => endpoint_volume(matches!(device, Device::Input))?
                    .GetMasterVolumeLevelScalar()
                    .map_err(|e| e.to_string()),
                Device::App(app) => sessions(app)?[0]
                    .GetMasterVolume()
                    .map_err(|e| e.to_string()),
            }
        }
    }

    pub fn set_volume(device: &Device, level: f32) -> Result<(), String> {
        unsafe {
            match device {
                Device::Output | Device::Input => endpoint_volume(matches!(device, Device::Input))?
                    .SetMasterVolumeLevelScalar(level, std::ptr::null())
                    .map_err(|e| e.to_string()),
                Device::App(app) => {
                    for session in sessions(app)? {
                        session
                            .SetMasterVolume(level, std::ptr::null())
                            .map_err(|e| e.to_string())?;
                    }
                    Ok(())
                }
            }
        }
    }

    pub fn muted(device: &Device) -> Result<bool, String> {
        unsafe {
            match device {
                Device::Output | Device::Input => endpoint_volume(matches!(device, Device::Input))?
                    .GetMute()
                    .map(|m| m.as_bool())
                    .map_err(|e| e.to_string()),
                Device::App(app) => sessions(app)?[0]
                    .GetMute()
                    .map(|m| m.as_bool())
                    .map_err(|e| e.to_string()),
            }
        }
    }

    pub fn set_mute(device: &Device, mute: bool) -> Result<(), String> {
        unsafe {
            match device {
                Device::Output | Device::Input => endpoint_volume(matches!(device, Device::Input))?
                    .SetMute(BOOL::from(mute), std::ptr::null())
                    .map_err(|e| e.to_string()),
                Device::App(app) => {
                    for session in sessions(app)? {
                        session
                            .SetMute(BOOL::from(mute), std::ptr::null())
                            .map_err(|e| e.to_string())?;
                    }
                    Ok(())
                }
            }
        }
    }

    /// Windows asks no permission for input
    pub fn accessibility_trusted(_prompt: bool) -> bool {
        true
    }

    pub fn open_accessibility_settings() {}
}
