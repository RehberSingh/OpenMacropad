//! Apps, the system and audio devices: quit or hide an app, lock the screen,
//! sleep, dark mode, screenshots, keep awake, the default output or input.
//! Each is done the way the system itself offers it, so nothing needs a
//! helper app or a script from the user.

use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use serde::Serialize;

use super::config::{AppOp, AppRef, SystemOp};

/// An output or input device, for the editor and for moving to the next one
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDevice {
    pub name: String,
    pub input: bool,
    pub default: bool,
}

/// A short name for the pop-up
pub fn system_label(op: SystemOp) -> &'static str {
    match op {
        SystemOp::LockScreen => "Lock screen",
        SystemOp::Sleep => "Sleep",
        SystemOp::DisplaySleep => "Display off",
        SystemOp::ScreenSaver => "Screen saver",
        SystemOp::ShowDesktop => "Show desktop",
        SystemOp::MissionControl => {
            if cfg!(windows) {
                "Task view"
            } else {
                "Mission Control"
            }
        }
        SystemOp::DarkMode => "Dark mode",
        SystemOp::EmptyTrash => {
            if cfg!(windows) {
                "Empty Recycle Bin"
            } else {
                "Empty Trash"
            }
        }
        SystemOp::ScreenshotArea => "Screenshot of an area",
        SystemOp::ScreenshotWindow => "Screenshot of a window",
        SystemOp::ScreenshotScreen => "Screenshot",
        SystemOp::ScreenshotTools => "Screenshot tools",
        SystemOp::KeepAwake => "Keep awake",
    }
}

pub fn app_label(op: AppOp) -> &'static str {
    match op {
        AppOp::Quit => "Quit",
        AppOp::Hide => "Hide",
        AppOp::Toggle => "Show or hide",
        AppOp::HideOthers => "Hide others",
    }
}

/// The keep-awake helper while it runs: `caffeinate` on macOS; on Windows a
/// thread that holds the system awake until told to stop
enum Awake {
    #[allow(dead_code)]
    Process(Child),
    #[allow(dead_code)]
    Thread(std::sync::mpsc::Sender<()>),
}

static AWAKE: Mutex<Option<Awake>> = Mutex::new(None);

/// Turns keep awake on or off, and says which it is now
pub fn toggle_awake() -> Result<bool, String> {
    let mut awake = AWAKE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(running) = awake.take() {
        if let Awake::Process(mut child) = running {
            let _ = child.kill();
            let _ = child.wait();
        }
        // Dropping the sender ends the Windows thread
        return Ok(false);
    }
    *awake = Some(imp::keep_awake()?);
    Ok(true)
}

pub fn awake() -> bool {
    AWAKE.lock().unwrap_or_else(|e| e.into_inner()).is_some()
}

/// Lets the system sleep again when the app quits
pub fn release() {
    if let Some(Awake::Process(mut child)) = AWAKE.lock().unwrap_or_else(|e| e.into_inner()).take() {
        let _ = child.kill();
    }
}

fn run(program: &str, args: &[&str]) -> Result<(), String> {
    let mut command = Command::new(program);
    command.args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().map_err(|e| format!("Could not start {program}: {e}"))?;
    if output.status.success() {
        return Ok(());
    }
    let err = String::from_utf8_lossy(&output.stderr);
    let line = err.lines().find(|l| !l.trim().is_empty()).unwrap_or("").trim();
    Err(if line.contains("-1743") || line.contains("Not authorized") {
        "Allow OpenMacropad to control the app under Privacy & Security > Automation".into()
    } else if line.is_empty() {
        format!("{program} failed")
    } else {
        line.to_string()
    })
}

pub use imp::{app, audio_devices, set_audio_device, system};

/// The device after the current default, for "next output"
pub fn next_device(input: bool) -> Result<String, String> {
    let devices: Vec<AudioDevice> = audio_devices().into_iter().filter(|d| d.input == input).collect();
    if devices.is_empty() {
        return Err("No audio devices".into());
    }
    let current = devices.iter().position(|d| d.default).unwrap_or(0);
    Ok(devices[(current + 1) % devices.len()].name.clone())
}

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::{c_void, CStr};
    use std::process::Command;
    use std::thread;
    use std::time::Duration;

    use core_foundation::base::TCFType;
    use core_foundation::string::{CFString, CFStringRef};
    use enigo::{Direction, Enigo, Key, Keyboard, Settings};
    use objc2_app_kit::{NSApplicationActivationPolicy, NSRunningApplication, NSWorkspace};
    use objc2_foundation::NSString;

    use super::{run, Awake, AudioDevice, AppOp, AppRef, SystemOp};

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
    const DEVICES: u32 = code(b"dev#");
    const NAME: u32 = code(b"lnam");
    const STREAMS: u32 = code(b"stm#");
    const DEFAULT_OUTPUT: u32 = code(b"dOut");
    const DEFAULT_INPUT: u32 = code(b"dIn ");
    const SCOPE_GLOBAL: u32 = code(b"glob");
    const SCOPE_OUTPUT: u32 = code(b"outp");
    const SCOPE_INPUT: u32 = code(b"inpt");

    #[link(name = "CoreAudio", kind = "framework")]
    extern "C" {
        fn AudioObjectGetPropertyDataSize(id: u32, address: *const Address, qs: u32, q: *const c_void, size: *mut u32) -> i32;
        fn AudioObjectGetPropertyData(id: u32, address: *const Address, qs: u32, q: *const c_void, size: *mut u32, data: *mut c_void) -> i32;
        fn AudioObjectSetPropertyData(id: u32, address: *const Address, qs: u32, q: *const c_void, size: u32, data: *const c_void) -> i32;
    }

    extern "C" {
        fn dlopen(path: *const std::ffi::c_char, mode: i32) -> *mut c_void;
        fn dlsym(handle: *mut c_void, symbol: *const std::ffi::c_char) -> *mut c_void;
    }

    fn ids(id: u32, selector: u32, scope: u32) -> Vec<u32> {
        let address = Address { selector, scope, element: 0 };
        let mut size = 0u32;
        unsafe {
            if AudioObjectGetPropertyDataSize(id, &address, 0, std::ptr::null(), &mut size) != 0 {
                return Vec::new();
            }
            let mut list = vec![0u32; size as usize / 4];
            if AudioObjectGetPropertyData(id, &address, 0, std::ptr::null(), &mut size, list.as_mut_ptr() as *mut c_void) != 0 {
                return Vec::new();
            }
            list
        }
    }

    fn name(id: u32) -> String {
        let address = Address { selector: NAME, scope: SCOPE_GLOBAL, element: 0 };
        let mut value: CFStringRef = std::ptr::null();
        let mut size = std::mem::size_of::<CFStringRef>() as u32;
        unsafe {
            if AudioObjectGetPropertyData(id, &address, 0, std::ptr::null(), &mut size, &mut value as *mut _ as *mut c_void) != 0
                || value.is_null()
            {
                return String::new();
            }
            CFString::wrap_under_create_rule(value).to_string()
        }
    }

    fn default_device(input: bool) -> u32 {
        let address = Address {
            selector: if input { DEFAULT_INPUT } else { DEFAULT_OUTPUT },
            scope: SCOPE_GLOBAL,
            element: 0,
        };
        let mut id = 0u32;
        let mut size = 4u32;
        unsafe {
            AudioObjectGetPropertyData(SYSTEM_OBJECT, &address, 0, std::ptr::null(), &mut size, &mut id as *mut u32 as *mut c_void);
        }
        id
    }

    /// Every device with outputs, then every one with inputs; private ones
    /// (such as app volume's own) are left out by having no name
    pub fn audio_devices() -> Vec<AudioDevice> {
        let all = ids(SYSTEM_OBJECT, DEVICES, SCOPE_GLOBAL);
        let mut list = Vec::new();
        for input in [false, true] {
            let default = default_device(input);
            for &id in &all {
                if ids(id, STREAMS, if input { SCOPE_INPUT } else { SCOPE_OUTPUT }).is_empty() {
                    continue;
                }
                let name = name(id);
                if name.is_empty() || name.starts_with("OpenMacropad") {
                    continue;
                }
                list.push(AudioDevice { name, input, default: id == default });
            }
        }
        list
    }

    pub fn set_audio_device(name: &str, input: bool) -> Result<(), String> {
        let id = ids(SYSTEM_OBJECT, DEVICES, SCOPE_GLOBAL)
            .into_iter()
            .find(|&id| {
                !ids(id, STREAMS, if input { SCOPE_INPUT } else { SCOPE_OUTPUT }).is_empty()
                    && super::super::matches_name(&self::name(id), name)
            })
            .ok_or_else(|| format!("No audio device called {name}"))?;
        let address = Address {
            selector: if input { DEFAULT_INPUT } else { DEFAULT_OUTPUT },
            scope: SCOPE_GLOBAL,
            element: 0,
        };
        match unsafe { AudioObjectSetPropertyData(SYSTEM_OBJECT, &address, 0, std::ptr::null(), 4, &id as *const u32 as *const c_void) } {
            0 => Ok(()),
            err => Err(format!("Could not switch to {name} ({err})")),
        }
    }

    fn running(app: &AppRef) -> Vec<objc2::rc::Retained<NSRunningApplication>> {
        if app.mac.is_empty() {
            return NSWorkspace::sharedWorkspace().frontmostApplication().into_iter().collect();
        }
        NSRunningApplication::runningApplicationsWithBundleIdentifier(&NSString::from_str(&app.mac))
            .iter()
            .collect()
    }

    pub fn app(op: AppOp, app: &AppRef) -> Result<(), String> {
        let found = running(app);
        // Hiding or quitting this app itself is AppKit's to do on the main thread
        let own = std::process::id() as i32;
        let main_thread = super::super::main_thread::is_main();
        if !main_thread && (found.iter().any(|a| a.processIdentifier() == own) || op == AppOp::HideOthers) {
            let app = app.clone();
            return super::super::main_thread::run(move || self::app(op, &app))
                .unwrap_or_else(|| Err("OpenMacropad did not respond".into()));
        }
        match op {
            AppOp::Quit => {
                for a in &found {
                    a.terminate();
                }
            }
            AppOp::Hide => {
                for a in &found {
                    a.hide();
                }
            }
            AppOp::Toggle => {
                if found.is_empty() {
                    return super::super::runner::launch(app);
                }
                let front = found.iter().any(|a| a.isActive());
                if front {
                    for a in &found {
                        a.hide();
                    }
                } else {
                    for a in &found {
                        a.unhide();
                    }
                    return super::super::runner::launch(app);
                }
            }
            AppOp::HideOthers => {
                let keep: Vec<i32> = found.iter().map(|a| a.processIdentifier()).collect();
                for other in NSWorkspace::sharedWorkspace().runningApplications().iter() {
                    if other.activationPolicy() == NSApplicationActivationPolicy::Regular
                        && !keep.contains(&other.processIdentifier())
                        && other.processIdentifier() != std::process::id() as i32
                    {
                        other.hide();
                    }
                }
            }
        }
        if found.is_empty() && op != AppOp::HideOthers {
            return Err(format!("{} is not running", if app.name.is_empty() { "The app" } else { &app.name }));
        }
        Ok(())
    }

    fn keys(chord: &[Key]) -> Result<(), String> {
        if !super::super::system::accessibility_trusted(false) {
            return Err("Allow OpenMacropad under Privacy & Security > Accessibility to send keys".into());
        }
        let mut enigo = Enigo::new(&Settings {
            open_prompt_to_get_permissions: false,
            ..Settings::default()
        })
        .map_err(|e| e.to_string())?;
        let (last, mods) = chord.split_last().ok_or("No keys")?;
        for m in mods {
            enigo.key(*m, Direction::Press).map_err(|e| e.to_string())?;
        }
        let result = enigo.key(*last, Direction::Click).map_err(|e| e.to_string());
        for m in mods.iter().rev() {
            let _ = enigo.key(*m, Direction::Release);
        }
        result
    }

    fn lock_screen() -> Result<(), String> {
        unsafe {
            let path: &CStr = c"/System/Library/PrivateFrameworks/login.framework/Versions/Current/login";
            let handle = dlopen(path.as_ptr(), 1);
            if !handle.is_null() {
                let lock = dlsym(handle, c"SACLockScreenImmediate".as_ptr());
                if !lock.is_null() {
                    let lock: extern "C" fn() -> i32 = std::mem::transmute(lock);
                    lock();
                    return Ok(());
                }
            }
        }
        keys(&[Key::Control, Key::Meta, Key::Unicode('q')])
    }

    pub fn system(op: SystemOp) -> Result<(), String> {
        match op {
            SystemOp::LockScreen => lock_screen(),
            SystemOp::Sleep => run("pmset", &["sleepnow"]),
            SystemOp::DisplaySleep => run("pmset", &["displaysleepnow"]),
            SystemOp::ScreenSaver => run("open", &["-a", "ScreenSaverEngine"]),
            SystemOp::ShowDesktop => {
                // Mission Control's own way in: argument 1 shows the desktop
                Command::new("/System/Applications/Mission Control.app/Contents/MacOS/Mission Control")
                    .arg("1")
                    .spawn()
                    .map(|_| ())
                    .map_err(|e| e.to_string())
            }
            SystemOp::MissionControl => run("open", &["-a", "Mission Control"]),
            SystemOp::DarkMode => run(
                "osascript",
                &["-e", "tell application \"System Events\" to tell appearance preferences to set dark mode to not dark mode"],
            ),
            SystemOp::EmptyTrash => run("osascript", &["-e", "tell application \"Finder\" to empty trash"]),
            // The system's own shortcuts, so screenshots land where the user set
            SystemOp::ScreenshotArea => keys(&[Key::Meta, Key::Shift, Key::Unicode('4')]),
            SystemOp::ScreenshotScreen => keys(&[Key::Meta, Key::Shift, Key::Unicode('3')]),
            SystemOp::ScreenshotTools => keys(&[Key::Meta, Key::Shift, Key::Unicode('5')]),
            SystemOp::ScreenshotWindow => {
                keys(&[Key::Meta, Key::Shift, Key::Unicode('4')])?;
                thread::sleep(Duration::from_millis(250));
                keys(&[Key::Space])
            }
            SystemOp::KeepAwake => super::toggle_awake().map(|_| ()),
        }
    }

    pub(super) fn keep_awake() -> Result<Awake, String> {
        Command::new("caffeinate")
            .args(["-di", "-w", &std::process::id().to_string()])
            .spawn()
            .map(Awake::Process)
            .map_err(|e| format!("Could not keep awake: {e}"))
    }
}

#[cfg(windows)]
mod imp {
    use std::path::Path;
    use std::sync::mpsc;
    use std::thread;
    use std::time::Duration;

    use enigo::{Direction, Enigo, Key, Keyboard, Settings};
    use windows::core::{Interface, BOOL, GUID, PCWSTR, PWSTR};
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, WPARAM};
    use windows::Win32::Media::Audio::{
        eCapture, eCommunications, eConsole, eMultimedia, eRender, IMMDeviceEnumerator,
        MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ};
    use windows::Win32::System::Power::{SetSuspendState, SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED};
    use windows::Win32::System::Shutdown::LockWorkStation;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Shell::{SHEmptyRecycleBinW, SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI, SHERB_NOSOUND};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetForegroundWindow, GetWindowThreadProcessId, IsIconic, IsWindowVisible, PostMessageW,
        SetForegroundWindow, ShowWindow, HWND_BROADCAST, SC_MONITORPOWER, SW_MINIMIZE, SW_RESTORE,
        WM_CLOSE, WM_SYSCOMMAND,
    };

    use super::{run, Awake, AudioDevice, AppOp, AppRef, SystemOp};

    const SC_SCREENSAVE: u32 = 0xF140;

    fn com() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
    }

    fn file_name(pid: u32) -> Option<String> {
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buffer = [0u16; 1024];
            let mut len = buffer.len() as u32;
            let ok = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buffer.as_mut_ptr()), &mut len);
            let _ = CloseHandle(process);
            ok.ok()?;
            let path = String::from_utf16_lossy(&buffer[..len as usize]);
            Path::new(&path).file_name().map(|n| n.to_string_lossy().into_owned())
        }
    }

    fn pid_of(hwnd: HWND) -> u32 {
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
        pid
    }

    struct Search {
        name: String,
        found: Vec<HWND>,
    }

    unsafe extern "system" fn collect(hwnd: HWND, param: LPARAM) -> BOOL {
        let search = &mut *(param.0 as *mut Search);
        if IsWindowVisible(hwnd).as_bool() && file_name(pid_of(hwnd)).is_some_and(|n| n.eq_ignore_ascii_case(&search.name)) {
            search.found.push(hwnd);
        }
        BOOL(1)
    }

    /// The app's visible top-level windows; the app in front when it names none
    fn windows_of(app: &AppRef) -> Vec<HWND> {
        let name = if app.win.is_empty() {
            match file_name(pid_of(unsafe { GetForegroundWindow() })) {
                Some(name) => name,
                None => return Vec::new(),
            }
        } else {
            app.win.clone()
        };
        let mut search = Search { name, found: Vec::new() };
        unsafe {
            let _ = EnumWindows(Some(collect), LPARAM(&mut search as *mut Search as isize));
        }
        search.found
    }

    fn bring_forward(hwnd: HWND) {
        unsafe {
            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            }
            // Windows lets a background app take the front right after a key
            // press of its own
            if let Ok(mut enigo) = Enigo::new(&Settings::default()) {
                let _ = enigo.key(Key::Alt, Direction::Click);
            }
            let _ = SetForegroundWindow(hwnd);
        }
    }

    pub fn app(op: AppOp, app: &AppRef) -> Result<(), String> {
        let windows = windows_of(app);
        let missing = || Err(format!("{} is not running", if app.name.is_empty() { "The app" } else { &app.name }));
        match op {
            AppOp::Quit => {
                if windows.is_empty() {
                    return missing();
                }
                for hwnd in windows {
                    unsafe {
                        let _ = PostMessageW(Some(hwnd), WM_CLOSE, WPARAM(0), LPARAM(0));
                    }
                }
            }
            AppOp::Hide => {
                if windows.is_empty() {
                    return missing();
                }
                for hwnd in windows {
                    unsafe {
                        let _ = ShowWindow(hwnd, SW_MINIMIZE);
                    }
                }
            }
            AppOp::Toggle => {
                if windows.is_empty() {
                    return super::super::runner::launch(app);
                }
                let front = unsafe { GetForegroundWindow() };
                if windows.contains(&front) {
                    for hwnd in windows {
                        unsafe {
                            let _ = ShowWindow(hwnd, SW_MINIMIZE);
                        }
                    }
                } else {
                    bring_forward(windows[0]);
                }
            }
            AppOp::HideOthers => {
                struct All(Vec<HWND>);
                unsafe extern "system" fn every(hwnd: HWND, param: LPARAM) -> BOOL {
                    let all = &mut *(param.0 as *mut All);
                    if IsWindowVisible(hwnd).as_bool() {
                        all.0.push(hwnd);
                    }
                    BOOL(1)
                }
                let mut all = All(Vec::new());
                unsafe {
                    let _ = EnumWindows(Some(every), LPARAM(&mut all as *mut All as isize));
                }
                let own = std::process::id();
                for hwnd in all.0 {
                    if !windows.contains(&hwnd) && pid_of(hwnd) != own {
                        unsafe {
                            let _ = ShowWindow(hwnd, SW_MINIMIZE);
                        }
                    }
                }
            }
        }
        Ok(())
    }

    fn keys(chord: &[Key]) -> Result<(), String> {
        let mut enigo = Enigo::new(&Settings::default()).map_err(|e| e.to_string())?;
        let (last, mods) = chord.split_last().ok_or("No keys")?;
        for m in mods {
            enigo.key(*m, Direction::Press).map_err(|e| e.to_string())?;
        }
        let result = enigo.key(*last, Direction::Click).map_err(|e| e.to_string());
        for m in mods.iter().rev() {
            let _ = enigo.key(*m, Direction::Release);
        }
        result
    }

    pub fn system(op: SystemOp) -> Result<(), String> {
        unsafe {
            match op {
                SystemOp::LockScreen => LockWorkStation().map_err(|e| e.to_string()),
                SystemOp::Sleep => {
                    if SetSuspendState(false, false, false) {
                        Ok(())
                    } else {
                        Err("Windows would not sleep".into())
                    }
                }
                SystemOp::DisplaySleep => PostMessageW(Some(HWND_BROADCAST), WM_SYSCOMMAND, WPARAM(SC_MONITORPOWER as usize), LPARAM(2))
                    .map_err(|e| e.to_string()),
                SystemOp::ScreenSaver => PostMessageW(Some(HWND_BROADCAST), WM_SYSCOMMAND, WPARAM(SC_SCREENSAVE as usize), LPARAM(0))
                    .map_err(|e| e.to_string()),
                SystemOp::ShowDesktop => keys(&[Key::Meta, Key::Unicode('d')]),
                SystemOp::MissionControl => keys(&[Key::Meta, Key::Tab]),
                SystemOp::DarkMode => run(
                    "powershell",
                    &[
                        "-NoProfile",
                        "-NonInteractive",
                        "-Command",
                        "$k='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'; \
                         $v=1-(Get-ItemProperty $k).AppsUseLightTheme; \
                         Set-ItemProperty $k AppsUseLightTheme $v; Set-ItemProperty $k SystemUsesLightTheme $v",
                    ],
                ),
                SystemOp::EmptyTrash => {
                    // An empty bin reports an error that is no failure
                    let _ = SHEmptyRecycleBinW(None, PCWSTR::null(), SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND);
                    Ok(())
                }
                SystemOp::ScreenshotArea | SystemOp::ScreenshotTools => super::super::runner::open("ms-screenclip:"),
                SystemOp::ScreenshotWindow => keys(&[Key::Alt, Key::PrintScr]),
                SystemOp::ScreenshotScreen => keys(&[Key::Meta, Key::PrintScr]),
                SystemOp::KeepAwake => super::toggle_awake().map(|_| ()),
            }
        }
    }

    pub(super) fn keep_awake() -> Result<Awake, String> {
        let (tx, rx) = mpsc::channel::<()>();
        thread::Builder::new()
            .name("keep-awake".into())
            .spawn(move || unsafe {
                SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED);
                // Until the sender is dropped
                while let Err(mpsc::RecvTimeoutError::Timeout) = rx.recv_timeout(Duration::from_secs(60)) {}
                SetThreadExecutionState(ES_CONTINUOUS);
            })
            .map_err(|e| e.to_string())?;
        Ok(Awake::Thread(tx))
    }

    fn enumerator() -> Result<IMMDeviceEnumerator, String> {
        com();
        unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string()) }
    }

    /// Every active device: id and friendly name
    fn devices(input: bool) -> Vec<(String, String)> {
        let Ok(enumerator) = enumerator() else {
            return Vec::new();
        };
        let mut list = Vec::new();
        unsafe {
            let Ok(collection) = enumerator.EnumAudioEndpoints(if input { eCapture } else { eRender }, DEVICE_STATE_ACTIVE) else {
                return list;
            };
            for i in 0..collection.GetCount().unwrap_or(0) {
                let Ok(device) = collection.Item(i) else {
                    continue;
                };
                let Ok(id) = device.GetId() else {
                    continue;
                };
                let id_text = id.to_string().unwrap_or_default();
                windows::Win32::System::Com::CoTaskMemFree(Some(id.0 as *const _));
                let name = device
                    .OpenPropertyStore(STGM_READ)
                    .and_then(|store| store.GetValue(&PKEY_Device_FriendlyName))
                    .map(|value| value.to_string())
                    .unwrap_or_default();
                list.push((id_text, name));
            }
        }
        list
    }

    fn default_id(input: bool) -> String {
        let Ok(enumerator) = enumerator() else {
            return String::new();
        };
        unsafe {
            let Ok(device) = enumerator.GetDefaultAudioEndpoint(if input { eCapture } else { eRender }, eConsole) else {
                return String::new();
            };
            let Ok(id) = device.GetId() else {
                return String::new();
            };
            let text = id.to_string().unwrap_or_default();
            windows::Win32::System::Com::CoTaskMemFree(Some(id.0 as *const _));
            text
        }
    }

    pub fn audio_devices() -> Vec<AudioDevice> {
        let mut list = Vec::new();
        for input in [false, true] {
            let default = default_id(input);
            for (id, name) in devices(input) {
                list.push(AudioDevice { default: id == default, name, input });
            }
        }
        list
    }

    /// The undocumented interface Windows' own Sound settings use to set the
    /// default device; its methods before SetDefaultEndpoint are placeholders
    #[allow(non_snake_case)]
    mod policy {
        use windows::core::{HRESULT, PCWSTR};
        use windows::Win32::Media::Audio::ERole;

        #[windows::core::interface("f8679f50-850a-41cf-9c72-430f290290c8")]
        pub unsafe trait IPolicyConfig: windows::core::IUnknown {
            fn GetMixFormat(&self) -> HRESULT;
            fn GetDeviceFormat(&self) -> HRESULT;
            fn ResetDeviceFormat(&self) -> HRESULT;
            fn SetDeviceFormat(&self) -> HRESULT;
            fn GetProcessingPeriod(&self) -> HRESULT;
            fn SetProcessingPeriod(&self) -> HRESULT;
            fn GetShareMode(&self) -> HRESULT;
            fn SetShareMode(&self) -> HRESULT;
            fn GetPropertyValue(&self) -> HRESULT;
            fn SetPropertyValue(&self) -> HRESULT;
            fn SetDefaultEndpoint(&self, id: PCWSTR, role: ERole) -> HRESULT;
            fn SetEndpointVisibility(&self) -> HRESULT;
        }

        pub fn set_default(policy: &IPolicyConfig, id: PCWSTR, role: ERole) -> HRESULT {
            unsafe { policy.SetDefaultEndpoint(id, role) }
        }
    }
    use policy::IPolicyConfig;

    const POLICY_CONFIG_CLIENT: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

    pub fn set_audio_device(name: &str, input: bool) -> Result<(), String> {
        let (id, _) = devices(input)
            .into_iter()
            .find(|(_, n)| super::super::matches_name(n, name))
            .ok_or_else(|| format!("No audio device called {name}"))?;
        com();
        let wide: Vec<u16> = id.encode_utf16().chain(std::iter::once(0)).collect();
        unsafe {
            let policy: windows::core::IUnknown =
                CoCreateInstance(&POLICY_CONFIG_CLIENT, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
            let policy: IPolicyConfig = policy.cast().map_err(|e| e.to_string())?;
            for role in [eConsole, eMultimedia, eCommunications] {
                policy::set_default(&policy, PCWSTR(wide.as_ptr()), role).ok().map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }
}
