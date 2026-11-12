//! What macros need from the system beyond keys and the mouse: the output and
//! input levels (CoreAudio on macOS, the Windows Core Audio endpoints and
//! sessions on Windows), each app's level (a tap on macOS, tap.rs; the
//! session volume on Windows) and, on macOS, the Accessibility permission
//! without which every synthetic key is silently dropped.

use serde::Serialize;

use super::config::{AppRef, LevelMode};

#[derive(Debug, Clone)]
pub enum Device {
    Output,
    Input,
    /// One app's level; an AppRef naming no app means the app in front
    App(AppRef),
}

/// An app that uses sound, as the mixer lists it
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioApp {
    /// Bundle identifier on macOS, program file name on Windows
    pub id: String,
    pub name: String,
    pub path: String,
    pub pids: Vec<u32>,
    /// Making sound right now
    pub playing: bool,
    pub volume: f32,
    pub muted: bool,
    /// Loudest sample since the last look, 0–1 (0 when not known)
    pub peak: f32,
    pub error: Option<String>,
}

/// The app an App device means: the one in front when it names none
fn resolve(device: &Device) -> Result<Device, String> {
    match device {
        Device::App(app) if app.mac.is_empty() && app.win.is_empty() => {
            let front = super::context::frontmost(false).ok_or("No app is in front")?;
            Ok(Device::App(AppRef {
                mac: if cfg!(target_os = "macos") { front.id.clone() } else { String::new() },
                win: if cfg!(windows) { front.id.clone() } else { String::new() },
                name: front.name,
                path: front.path,
            }))
        }
        other => Ok(other.clone()),
    }
}

/// The level and mute of a device, 0–1, for the pop-up
pub fn read(device: &Device) -> Result<(f32, bool), String> {
    let device = resolve(device)?;
    Ok((imp::volume(&device)?, imp::muted(&device).unwrap_or(false)))
}

/// The name a device goes by in the pop-up
pub fn name(device: &Device) -> String {
    match resolve(device) {
        Ok(Device::App(app)) => app.name,
        Ok(Device::Input) => "Microphone".into(),
        _ => "Volume".into(),
    }
}

/// The app's path, for its icon in the pop-up
pub fn app_path(device: &Device) -> Option<String> {
    match resolve(device) {
        Ok(Device::App(app)) if !app.path.is_empty() => Some(app.path),
        _ => None,
    }
}

pub fn audio_apps() -> Vec<AudioApp> {
    imp::audio_apps()
}

/// Applies a level action: percentages for Set and Change
pub fn apply_level(device: &Device, mode: LevelMode, value: i32) -> Result<(), String> {
    let device = &resolve(device)?;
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
    let device = &resolve(device)?;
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

    use super::super::tap;
    use super::{AudioApp, Device};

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
            Device::App(_) => unreachable!("app levels go through the tap"),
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
        if let Device::App(app) = device {
            return tap::volume(app);
        }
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
        if let Device::App(app) = device {
            return tap::set_volume(app, level);
        }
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
        if let Device::App(app) = device {
            return tap::muted(app);
        }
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
        if let Device::App(app) = device {
            return tap::set_mute(app, mute);
        }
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

    pub fn audio_apps() -> Vec<AudioApp> {
        tap::apps()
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

    use windows::core::{Interface, PWSTR};
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation;
    use windows::Win32::Media::Audio::{
        eCapture, eConsole, eRender, AudioSessionStateActive, IAudioSessionControl2,
        IAudioSessionManager2, IMMDevice, IMMDeviceEnumerator, ISimpleAudioVolume,
        MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    use super::super::config::AppRef;
    use super::{AudioApp, Device};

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

    fn process_path(pid: u32) -> Option<String> {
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
            Some(String::from_utf16_lossy(&buffer[..len as usize]))
        }
    }

    fn process_file_name(pid: u32) -> Option<String> {
        let path = process_path(pid)?;
        Path::new(&path)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
    }

    /// Every app with a mixer session on the output, its sessions as one
    pub fn audio_apps() -> Vec<AudioApp> {
        let mut apps: Vec<AudioApp> = Vec::new();
        let Ok(manager) = endpoint(false).and_then(|device| unsafe {
            device
                .Activate::<IAudioSessionManager2>(CLSCTX_ALL, None)
                .map_err(|e| e.to_string())
        }) else {
            return apps;
        };
        unsafe {
            let Ok(list) = manager.GetSessionEnumerator() else {
                return apps;
            };
            for i in 0..list.GetCount().unwrap_or(0) {
                let Ok(control) = list.GetSession(i) else {
                    continue;
                };
                let Ok(control2) = control.cast::<IAudioSessionControl2>() else {
                    continue;
                };
                // System sounds
                let pid = control2.GetProcessId().unwrap_or(0);
                if pid == 0 {
                    continue;
                }
                let Some(path) = process_path(pid) else {
                    continue;
                };
                let id = Path::new(&path)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                let Ok(volume) = control.cast::<ISimpleAudioVolume>() else {
                    continue;
                };
                let playing = control.GetState().is_ok_and(|s| s == AudioSessionStateActive);
                let peak = control
                    .cast::<IAudioMeterInformation>()
                    .and_then(|m| m.GetPeakValue())
                    .unwrap_or(0.0);
                let level = volume.GetMasterVolume().unwrap_or(1.0);
                let muted = volume.GetMute().map(|m| m.as_bool()).unwrap_or(false);
                if let Some(app) = apps.iter_mut().find(|a| a.id.eq_ignore_ascii_case(&id)) {
                    app.pids.push(pid);
                    app.playing |= playing;
                    app.peak = app.peak.max(peak);
                    continue;
                }
                let name = Path::new(&path)
                    .file_stem()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| id.clone());
                apps.push(AudioApp {
                    id,
                    name,
                    path,
                    pids: vec![pid],
                    playing,
                    volume: level,
                    muted,
                    peak,
                    error: None,
                });
            }
        }
        apps.sort_by(|a, b| b.playing.cmp(&a.playing).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
        apps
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
                    .SetMute(mute, std::ptr::null())
                    .map_err(|e| e.to_string()),
                Device::App(app) => {
                    for session in sessions(app)? {
                        session
                            .SetMute(mute, std::ptr::null())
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
