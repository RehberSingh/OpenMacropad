//! The app in front, its focused window's title, and the apps the editor can
//! pick from. macOS names an app by its bundle identifier, Windows by its
//! program's file name (config::AppRef keeps both).

use serde::Serialize;

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    /// Bundle identifier on macOS, file name ("Code.exe") on Windows
    pub id: String,
    pub name: String,
    pub path: String,
    /// Only filled in when asked for: reading it costs a round trip to the app
    pub title: String,
    /// Windows: the app runs as administrator and this app does not, so
    /// Windows drops the input macros send it
    pub blocks_input: bool,
}

/// An app the editor can offer, with its icon as a PNG data URL
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppEntry {
    #[serde(flatten)]
    pub app: AppInfo,
    pub icon: Option<String>,
    pub running: bool,
}

pub use imp::{frontmost, icon_for_path, installed_apps, running_apps};
#[cfg(windows)]
pub use imp::process_path;

fn data_url(png: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(22 + png.len() * 4 / 3 + 4);
    out.push_str("data:image/png;base64,");
    for chunk in png.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(TABLE[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// Running apps first, then installed ones not running, each once, by name
pub fn all_apps() -> Vec<AppEntry> {
    let mut apps = running_apps();
    for app in installed_apps() {
        if !apps
            .iter()
            .any(|known| known.app.id.eq_ignore_ascii_case(&app.app.id))
        {
            apps.push(app);
        }
    }
    apps.sort_by(|a, b| {
        b.running
            .cmp(&a.running)
            .then_with(|| a.app.name.to_lowercase().cmp(&b.app.name.to_lowercase()))
    });
    apps
}

#[cfg(target_os = "macos")]
mod imp {
    use std::collections::HashMap;
    use std::path::Path;
    use std::sync::Mutex;

    use core_foundation::base::{CFRelease, CFTypeRef, TCFType};
    use core_foundation::string::{CFString, CFStringRef};
    use objc2::rc::Retained;
    use objc2::AnyThread;
    use objc2_app_kit::{
        NSApplicationActivationPolicy, NSBitmapImageFileType, NSBitmapImageRep, NSImage,
        NSRunningApplication, NSWorkspace,
    };
    use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize, NSString};

    use super::{data_url, AppEntry, AppInfo};

    const ICON_PX: f64 = 64.0;

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXUIElementCreateApplication(pid: i32) -> CFTypeRef;
        fn AXUIElementCopyAttributeValue(
            element: CFTypeRef,
            attribute: CFStringRef,
            value: *mut CFTypeRef,
        ) -> i32;
    }

    fn info(app: &NSRunningApplication) -> Option<AppInfo> {
        let id = app.bundleIdentifier()?.to_string();
        Some(AppInfo {
            name: app
                .localizedName()
                .map(|n| n.to_string())
                .unwrap_or_else(|| id.clone()),
            path: app
                .bundleURL()
                .and_then(|url| url.path())
                .map(|p| p.to_string())
                .unwrap_or_default(),
            id,
            title: String::new(),
            blocks_input: false,
        })
    }

    /// Reads one Accessibility attribute; the caller releases the result
    unsafe fn copy_attribute(element: CFTypeRef, name: &str) -> Option<CFTypeRef> {
        let name = CFString::new(name);
        let mut value: CFTypeRef = std::ptr::null();
        let err = AXUIElementCopyAttributeValue(element, name.as_concrete_TypeRef(), &mut value);
        (err == 0 && !value.is_null()).then_some(value)
    }

    /// The focused window's title, through the Accessibility permission
    /// macros need anyway; empty without it
    fn window_title(pid: i32) -> String {
        unsafe {
            let app = AXUIElementCreateApplication(pid);
            if app.is_null() {
                return String::new();
            }
            let mut title = String::new();
            if let Some(window) = copy_attribute(app, "AXFocusedWindow") {
                if let Some(value) = copy_attribute(window, "AXTitle") {
                    if core_foundation::base::CFGetTypeID(value) == CFString::type_id() {
                        title = CFString::wrap_under_get_rule(value as CFStringRef).to_string();
                    }
                    CFRelease(value);
                }
                CFRelease(window);
            }
            CFRelease(app);
            title
        }
    }

    pub fn frontmost(with_title: bool) -> Option<AppInfo> {
        let app = NSWorkspace::sharedWorkspace().frontmostApplication()?;
        let mut info = info(&app)?;
        if with_title {
            info.title = window_title(app.processIdentifier());
        }
        Some(info)
    }

    static ICONS: Mutex<Option<HashMap<String, Option<String>>>> = Mutex::new(None);

    fn png(image: &NSImage) -> Option<String> {
        unsafe {
            let mut rect = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(ICON_PX, ICON_PX));
            let cg = image.CGImageForProposedRect_context_hints(&mut rect, None, None)?;
            let rep = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &cg);
            let data = rep.representationUsingType_properties(
                NSBitmapImageFileType::PNG,
                &NSDictionary::new(),
            )?;
            Some(data_url(&data.to_vec()))
        }
    }

    fn cached_icon(key: &str, make: impl FnOnce() -> Option<Retained<NSImage>>) -> Option<String> {
        let mut cache = ICONS.lock().unwrap_or_else(|e| e.into_inner());
        let cache = cache.get_or_insert_with(HashMap::new);
        if let Some(icon) = cache.get(key) {
            return icon.clone();
        }
        let icon = make().and_then(|image| png(&image));
        cache.insert(key.to_string(), icon.clone());
        icon
    }

    pub fn icon_for_path(path: &str) -> Option<String> {
        if path.is_empty() {
            return None;
        }
        cached_icon(path, || {
            Some(NSWorkspace::sharedWorkspace().iconForFile(&NSString::from_str(path)))
        })
    }

    pub fn running_apps() -> Vec<AppEntry> {
        let workspace = NSWorkspace::sharedWorkspace();
        workspace
            .runningApplications()
            .iter()
            .filter(|app| app.activationPolicy() == NSApplicationActivationPolicy::Regular)
            .filter_map(|app| {
                let info = info(&app)?;
                let icon = cached_icon(&info.path, || app.icon());
                Some(AppEntry {
                    app: info,
                    icon,
                    running: true,
                })
            })
            .collect()
    }

    fn bundle_id(app: &Path) -> Option<String> {
        // Info.plist is XML or binary; the system reads both
        let bundle = objc2_foundation::NSBundle::bundleWithPath(&NSString::from_str(
            app.to_str()?,
        ))?;
        bundle.bundleIdentifier().map(|id| id.to_string())
    }

    /// Apps in the usual folders, one level deep plus Utilities
    pub fn installed_apps() -> Vec<AppEntry> {
        let mut dirs = vec![
            "/Applications".to_string(),
            "/Applications/Utilities".to_string(),
            "/System/Applications".to_string(),
            "/System/Applications/Utilities".to_string(),
        ];
        if let Some(home) = std::env::var_os("HOME") {
            dirs.push(format!("{}/Applications", home.to_string_lossy()));
        }
        let mut apps = Vec::new();
        for dir in dirs {
            let Ok(entries) = std::fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().is_none_or(|ext| ext != "app") {
                    continue;
                }
                let Some(id) = bundle_id(&path) else {
                    continue;
                };
                let name = path
                    .file_stem()
                    .map(|s| s.to_string_lossy().into_owned())
                    .unwrap_or_default();
                apps.push(AppEntry {
                    app: AppInfo {
                        id,
                        name,
                        path: path.to_string_lossy().into_owned(),
                        title: String::new(),
                        blocks_input: false,
                    },
                    // Loaded when the editor shows it (icon_for_path)
                    icon: None,
                    running: false,
                });
            }
        }
        apps
    }
}

#[cfg(windows)]
mod imp {
    use std::collections::HashMap;
    use std::path::Path;
    use std::sync::Mutex;

    use windows::core::{BOOL, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM};
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    };
    use windows::Win32::Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY};
    use windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES;
    use windows::Win32::System::Threading::{
        GetCurrentProcess, OpenProcess, OpenProcessToken, QueryFullProcessImageNameW,
        PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Shell::{SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON};
    use windows::Win32::UI::WindowsAndMessaging::{
        DestroyIcon, EnumWindows, GetForegroundWindow, GetIconInfo, GetWindow, GetWindowLongW,
        GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible, GWL_EXSTYLE,
        GW_OWNER, ICONINFO, WS_EX_TOOLWINDOW,
    };

    use super::{data_url, AppEntry, AppInfo};

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(Some(0)).collect()
    }

    /// The program a process runs, by its full path
    pub fn process_path(pid: u32) -> Option<String> {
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

    /// None when the token cannot be read, which for another user's or an
    /// elevated process is itself the answer
    fn elevated(process: HANDLE) -> Option<bool> {
        unsafe {
            let mut token = HANDLE::default();
            OpenProcessToken(process, TOKEN_QUERY, &mut token).ok()?;
            let mut elevation = TOKEN_ELEVATION::default();
            let mut len = 0u32;
            let ok = GetTokenInformation(
                token,
                TokenElevation,
                Some(&mut elevation as *mut _ as *mut _),
                std::mem::size_of::<TOKEN_ELEVATION>() as u32,
                &mut len,
            );
            let _ = CloseHandle(token);
            ok.ok()?;
            Some(elevation.TokenIsElevated != 0)
        }
    }

    fn self_elevated() -> bool {
        unsafe { elevated(GetCurrentProcess()).unwrap_or(false) }
    }

    fn other_elevated(pid: u32) -> bool {
        unsafe {
            let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                return false;
            };
            let result = elevated(process).unwrap_or(true);
            let _ = CloseHandle(process);
            result
        }
    }

    fn display_name(path: &str) -> String {
        Path::new(path)
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default()
    }

    fn file_name(path: &str) -> String {
        Path::new(path)
            .file_name()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default()
    }

    fn window_text(hwnd: HWND) -> String {
        unsafe {
            let len = GetWindowTextLengthW(hwnd);
            if len <= 0 {
                return String::new();
            }
            let mut buffer = vec![0u16; len as usize + 1];
            let read = GetWindowTextW(hwnd, &mut buffer);
            String::from_utf16_lossy(&buffer[..read.max(0) as usize])
        }
    }

    fn info_for_window(hwnd: HWND, with_title: bool) -> Option<AppInfo> {
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
        if pid == 0 {
            return None;
        }
        let path = process_path(pid).unwrap_or_default();
        let blocks_input = other_elevated(pid) && !self_elevated();
        // An elevated app hides its path from a normal one; its title still names it
        let id = if path.is_empty() {
            String::new()
        } else {
            file_name(&path)
        };
        Some(AppInfo {
            name: if path.is_empty() {
                window_text(hwnd)
            } else {
                display_name(&path)
            },
            id,
            title: if with_title {
                window_text(hwnd)
            } else {
                String::new()
            },
            path,
            blocks_input,
        })
    }

    pub fn frontmost(with_title: bool) -> Option<AppInfo> {
        let hwnd = unsafe { GetForegroundWindow() };
        if hwnd.0.is_null() {
            return None;
        }
        info_for_window(hwnd, with_title)
    }

    unsafe extern "system" fn collect(hwnd: HWND, param: LPARAM) -> BOOL {
        let windows = &mut *(param.0 as *mut Vec<isize>);
        let tool = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0;
        let owned = GetWindow(hwnd, GW_OWNER).is_ok_and(|owner| !owner.0.is_null());
        if IsWindowVisible(hwnd).as_bool() && !tool && !owned && GetWindowTextLengthW(hwnd) > 0 {
            windows.push(hwnd.0 as isize);
        }
        BOOL(1)
    }

    pub fn running_apps() -> Vec<AppEntry> {
        let mut handles: Vec<isize> = Vec::new();
        unsafe {
            let _ = EnumWindows(Some(collect), LPARAM(&mut handles as *mut _ as isize));
        }
        let mut apps: Vec<AppEntry> = Vec::new();
        for handle in handles {
            let Some(info) = info_for_window(HWND(handle as *mut _), false) else {
                continue;
            };
            if info.id.is_empty()
                || info.id.eq_ignore_ascii_case("explorer.exe")
                || info.id.eq_ignore_ascii_case("ApplicationFrameHost.exe")
                || apps.iter().any(|a| a.app.id.eq_ignore_ascii_case(&info.id))
            {
                continue;
            }
            let icon = icon_for_path(&info.path);
            apps.push(AppEntry {
                app: info,
                icon,
                running: true,
            });
        }
        apps
    }

    /// Start menu shortcuts would need COM to resolve; the running list and
    /// the editor's file picker cover the rest
    pub fn installed_apps() -> Vec<AppEntry> {
        Vec::new()
    }

    static ICONS: Mutex<Option<HashMap<String, Option<String>>>> = Mutex::new(None);

    pub fn icon_for_path(path: &str) -> Option<String> {
        if path.is_empty() {
            return None;
        }
        let mut cache = ICONS.lock().unwrap_or_else(|e| e.into_inner());
        let cache = cache.get_or_insert_with(HashMap::new);
        if let Some(icon) = cache.get(path) {
            return icon.clone();
        }
        let icon = extract_icon(path);
        cache.insert(path.to_string(), icon.clone());
        icon
    }

    fn extract_icon(path: &str) -> Option<String> {
        unsafe {
            let wide_path = wide(path);
            let mut info = SHFILEINFOW::default();
            let found = SHGetFileInfoW(
                PCWSTR(wide_path.as_ptr()),
                FILE_FLAGS_AND_ATTRIBUTES(0),
                Some(&mut info),
                std::mem::size_of::<SHFILEINFOW>() as u32,
                SHGFI_ICON | SHGFI_LARGEICON,
            );
            if found == 0 || info.hIcon.is_invalid() {
                return None;
            }
            let mut icon_info = ICONINFO::default();
            let got = GetIconInfo(info.hIcon, &mut icon_info);
            let _ = DestroyIcon(info.hIcon);
            got.ok()?;
            let color = icon_info.hbmColor;
            let mut bitmap = BITMAP::default();
            GetObjectW(
                color.into(),
                std::mem::size_of::<BITMAP>() as i32,
                Some(&mut bitmap as *mut _ as *mut _),
            );
            let (w, h) = (bitmap.bmWidth, bitmap.bmHeight);
            let mut header = BITMAPINFO::default();
            header.bmiHeader = BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            };
            let mut pixels = vec![0u8; (w * h * 4).max(0) as usize];
            let dc = CreateCompatibleDC(None);
            let lines = GetDIBits(
                dc,
                color,
                0,
                h as u32,
                Some(pixels.as_mut_ptr() as *mut _),
                &mut header,
                DIB_RGB_COLORS,
            );
            let _ = DeleteDC(dc);
            let _ = DeleteObject(color.into());
            let _ = DeleteObject(icon_info.hbmMask.into());
            if lines == 0 || w <= 0 || h <= 0 {
                return None;
            }
            // BGRA to RGBA
            for px in pixels.chunks_exact_mut(4) {
                px.swap(0, 2);
            }
            let mut png = Vec::new();
            {
                let mut encoder = png::Encoder::new(&mut png, w as u32, h as u32);
                encoder.set_color(png::ColorType::Rgba);
                encoder.set_depth(png::BitDepth::Eight);
                let mut writer = encoder.write_header().ok()?;
                writer.write_image_data(&pixels).ok()?;
            }
            Some(data_url(&png))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_padding() {
        assert_eq!(data_url(b"M"), "data:image/png;base64,TQ==");
        assert_eq!(data_url(b"Ma"), "data:image/png;base64,TWE=");
        assert_eq!(data_url(b"Man"), "data:image/png;base64,TWFu");
    }
}
