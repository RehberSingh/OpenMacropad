//! Display brightness, of the display under the pointer when it can be set,
//! else the first one that can. macOS sets built-in and Apple displays through
//! DisplayServices (what the brightness keys use); Windows sets monitors over
//! DDC/CI and a laptop's own panel through WMI.

use super::config::LevelMode;

/// Applies a brightness action: percentages for Set and Change
pub fn apply(mode: LevelMode, value: i32) -> Result<(), String> {
    match mode {
        LevelMode::Set => set_brightness(value as f32 / 100.0),
        LevelMode::Change => set_brightness(brightness()? + value as f32 / 100.0),
        _ => Err("Brightness can be set or changed, not muted".into()),
    }
}

pub fn brightness() -> Result<f32, String> {
    imp::brightness()
}

pub fn set_brightness(level: f32) -> Result<(), String> {
    imp::set_brightness(level.clamp(0.0, 1.0))
}

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::{c_void, CStr};
    use std::sync::OnceLock;

    type Get = unsafe extern "C" fn(u32, *mut f32) -> i32;
    type Set = unsafe extern "C" fn(u32, f32) -> i32;
    type Can = unsafe extern "C" fn(u32) -> bool;

    struct Services {
        get: Get,
        set: Set,
        can: Option<Can>,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Point {
        x: f64,
        y: f64,
    }

    extern "C" {
        fn dlopen(path: *const std::ffi::c_char, mode: i32) -> *mut c_void;
        fn dlsym(handle: *mut c_void, symbol: *const std::ffi::c_char) -> *mut c_void;
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventCreate(source: *const c_void) -> *mut c_void;
        fn CGEventGetLocation(event: *const c_void) -> Point;
        fn CGGetDisplaysWithPoint(point: Point, max: u32, displays: *mut u32, count: *mut u32) -> i32;
        fn CGGetOnlineDisplayList(max: u32, displays: *mut u32, count: *mut u32) -> i32;
        fn CGMainDisplayID() -> u32;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRelease(object: *const c_void);
    }

    fn services() -> Option<&'static Services> {
        static SERVICES: OnceLock<Option<Services>> = OnceLock::new();
        SERVICES
            .get_or_init(|| unsafe {
                let path: &CStr = c"/System/Library/PrivateFrameworks/DisplayServices.framework/DisplayServices";
                let handle = dlopen(path.as_ptr(), 1);
                if handle.is_null() {
                    return None;
                }
                let symbol = |name: &CStr| dlsym(handle, name.as_ptr());
                let (get, set, can) = (
                    symbol(c"DisplayServicesGetBrightness"),
                    symbol(c"DisplayServicesSetBrightness"),
                    symbol(c"DisplayServicesCanChangeBrightness"),
                );
                if get.is_null() || set.is_null() {
                    return None;
                }
                Some(Services {
                    get: std::mem::transmute::<*mut c_void, Get>(get),
                    set: std::mem::transmute::<*mut c_void, Set>(set),
                    can: (!can.is_null()).then(|| std::mem::transmute::<*mut c_void, Can>(can)),
                })
            })
            .as_ref()
    }

    /// The display under the pointer, the main one, then the rest
    fn candidates() -> Vec<u32> {
        let mut list = Vec::new();
        unsafe {
            let event = CGEventCreate(std::ptr::null());
            if !event.is_null() {
                let point = CGEventGetLocation(event);
                CFRelease(event);
                let mut ids = [0u32; 4];
                let mut count = 0u32;
                if CGGetDisplaysWithPoint(point, 4, ids.as_mut_ptr(), &mut count) == 0 {
                    list.extend_from_slice(&ids[..count as usize]);
                }
            }
            list.push(CGMainDisplayID());
            let mut ids = [0u32; 16];
            let mut count = 0u32;
            if CGGetOnlineDisplayList(16, ids.as_mut_ptr(), &mut count) == 0 {
                list.extend_from_slice(&ids[..count as usize]);
            }
        }
        let mut seen = Vec::new();
        list.retain(|id| !seen.contains(id) && {
            seen.push(*id);
            true
        });
        list
    }

    fn display() -> Result<(u32, &'static Services), String> {
        let services = services().ok_or("This Mac does not offer display brightness")?;
        for id in candidates() {
            let can = services.can.is_none_or(|can| unsafe { can(id) });
            let mut level = 0f32;
            if can && unsafe { (services.get)(id, &mut level) } == 0 {
                return Ok((id, services));
            }
        }
        Err("No display here can have its brightness set by macOS (external monitors other than Apple's can't)".into())
    }

    pub fn brightness() -> Result<f32, String> {
        let (id, services) = display()?;
        let mut level = 0f32;
        unsafe { (services.get)(id, &mut level) };
        Ok(level)
    }

    pub fn set_brightness(level: f32) -> Result<(), String> {
        let (id, services) = display()?;
        match unsafe { (services.set)(id, level) } {
            0 => Ok(()),
            err => Err(format!("Could not set the brightness ({err})")),
        }
    }
}

#[cfg(windows)]
mod imp {
    use std::process::Command;
    use std::sync::Mutex;

    use windows::Win32::Devices::Display::{
        DestroyPhysicalMonitors, GetMonitorBrightness, GetNumberOfPhysicalMonitorsFromHMONITOR,
        GetPhysicalMonitorsFromHMONITOR, SetMonitorBrightness, PHYSICAL_MONITOR,
    };
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::{MonitorFromPoint, MONITOR_DEFAULTTOPRIMARY};
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

    /// The monitors of the display under the pointer, over DDC/CI
    fn with_monitor<T>(f: impl Fn(&PHYSICAL_MONITOR) -> Option<T>) -> Option<T> {
        unsafe {
            let mut point = POINT::default();
            let _ = GetCursorPos(&mut point);
            let monitor = MonitorFromPoint(point, MONITOR_DEFAULTTOPRIMARY);
            let mut count = 0u32;
            GetNumberOfPhysicalMonitorsFromHMONITOR(monitor, &mut count).ok()?;
            if count == 0 {
                return None;
            }
            let mut monitors = vec![PHYSICAL_MONITOR::default(); count as usize];
            GetPhysicalMonitorsFromHMONITOR(monitor, &mut monitors).ok()?;
            let result = monitors.iter().find_map(&f);
            let _ = DestroyPhysicalMonitors(&monitors);
            result
        }
    }

    fn ddc_get() -> Option<f32> {
        with_monitor(|m| unsafe {
            let (mut min, mut current, mut max) = (0u32, 0u32, 0u32);
            if GetMonitorBrightness(m.hPhysicalMonitor, &mut min, &mut current, &mut max) == 0 || max <= min {
                return None;
            }
            Some((current - min) as f32 / (max - min) as f32)
        })
    }

    fn ddc_set(level: f32) -> Option<()> {
        with_monitor(|m| unsafe {
            let (mut min, mut current, mut max) = (0u32, 0u32, 0u32);
            if GetMonitorBrightness(m.hPhysicalMonitor, &mut min, &mut current, &mut max) == 0 || max <= min {
                return None;
            }
            let value = min + ((max - min) as f32 * level).round() as u32;
            (SetMonitorBrightness(m.hPhysicalMonitor, value) != 0).then_some(())
        })
    }

    /// A laptop panel's brightness is WMI's, reached through PowerShell; the
    /// last level set is kept so changes need not ask again
    static PANEL: Mutex<Option<f32>> = Mutex::new(None);

    fn powershell(script: &str) -> Result<String, String> {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let output = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Err("This display's brightness can't be set from Windows".into());
        }
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    }

    fn panel_get() -> Result<f32, String> {
        if let Some(level) = *PANEL.lock().unwrap_or_else(|e| e.into_inner()) {
            return Ok(level);
        }
        let text = powershell("(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness | Select-Object -First 1).CurrentBrightness")?;
        let level = text
            .parse::<f32>()
            .map_err(|_| "This display's brightness can't be set from Windows".to_string())?
            / 100.0;
        *PANEL.lock().unwrap_or_else(|e| e.into_inner()) = Some(level);
        Ok(level)
    }

    fn panel_set(level: f32) -> Result<(), String> {
        let percent = (level * 100.0).round() as u32;
        powershell(&format!(
            "Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{{Timeout=0;Brightness={percent}}} | Out-Null"
        ))?;
        *PANEL.lock().unwrap_or_else(|e| e.into_inner()) = Some(level);
        Ok(())
    }

    pub fn brightness() -> Result<f32, String> {
        match ddc_get() {
            Some(level) => Ok(level),
            None => panel_get(),
        }
    }

    pub fn set_brightness(level: f32) -> Result<(), String> {
        match ddc_set(level) {
            Some(()) => Ok(()),
            None => panel_set(level),
        }
    }
}
