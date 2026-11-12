//! The window in front: halves, thirds, quarters, maximise, centre, other
//! displays and back again, as window managers do. macOS moves it through the
//! Accessibility permission macros already need; Windows through the window
//! itself. Frames here are in screen points from the top left of the main
//! display, the way both systems' window APIs count.

use std::collections::HashMap;
use std::sync::Mutex;

use super::config::{Frame, WindowOp};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    fn center(&self) -> (f64, f64) {
        (self.x + self.w / 2.0, self.y + self.h / 2.0)
    }

    fn contains(&self, (x, y): (f64, f64)) -> bool {
        x >= self.x && x < self.x + self.w && y >= self.y && y < self.y + self.h
    }

    fn overlap(&self, other: &Rect) -> f64 {
        let w = (self.x + self.w).min(other.x + other.w) - self.x.max(other.x);
        let h = (self.y + self.h).min(other.y + other.h) - self.y.max(other.y);
        w.max(0.0) * h.max(0.0)
    }

    /// Part of this rectangle, as fractions of it
    fn part(&self, x: f64, y: f64, w: f64, h: f64) -> Rect {
        Rect {
            x: (self.x + self.w * x).round(),
            y: (self.y + self.h * y).round(),
            w: (self.w * w).round(),
            h: (self.h * h).round(),
        }
    }
}

/// Where a window was before each move, to put it back
static BEFORE: Mutex<Option<HashMap<u64, Rect>>> = Mutex::new(None);

fn remember(key: u64, frame: Rect) {
    BEFORE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get_or_insert_with(HashMap::new)
        .insert(key, frame);
}

fn remembered(key: u64) -> Option<Rect> {
    BEFORE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_mut()
        .and_then(|m| m.remove(&key))
}

/// The screen a window is mostly on, by index into `screens`
fn screen_of(window: &Rect, screens: &[Rect]) -> usize {
    screens
        .iter()
        .position(|s| s.contains(window.center()))
        .or_else(|| {
            screens
                .iter()
                .enumerate()
                .max_by(|a, b| a.1.overlap(window).total_cmp(&b.1.overlap(window)))
                .map(|(i, _)| i)
        })
        .unwrap_or(0)
}

/// Where `op` puts a window now at `window`, on screens with these usable
/// areas; None for the ops that are not a move
pub fn target(op: WindowOp, frame: Option<Frame>, window: Rect, screens: &[Rect]) -> Option<Rect> {
    if screens.is_empty() {
        return None;
    }
    let index = screen_of(&window, screens);
    let screen = screens[index];
    let third = 1.0 / 3.0;
    Some(match op {
        WindowOp::LeftHalf => screen.part(0.0, 0.0, 0.5, 1.0),
        WindowOp::RightHalf => screen.part(0.5, 0.0, 0.5, 1.0),
        WindowOp::TopHalf => screen.part(0.0, 0.0, 1.0, 0.5),
        WindowOp::BottomHalf => screen.part(0.0, 0.5, 1.0, 0.5),
        WindowOp::LeftThird => screen.part(0.0, 0.0, third, 1.0),
        WindowOp::CenterThird => screen.part(third, 0.0, third, 1.0),
        WindowOp::RightThird => screen.part(2.0 * third, 0.0, third, 1.0),
        WindowOp::LeftTwoThirds => screen.part(0.0, 0.0, 2.0 * third, 1.0),
        WindowOp::RightTwoThirds => screen.part(third, 0.0, 2.0 * third, 1.0),
        WindowOp::TopLeft => screen.part(0.0, 0.0, 0.5, 0.5),
        WindowOp::TopRight => screen.part(0.5, 0.0, 0.5, 0.5),
        WindowOp::BottomLeft => screen.part(0.0, 0.5, 0.5, 0.5),
        WindowOp::BottomRight => screen.part(0.5, 0.5, 0.5, 0.5),
        WindowOp::Maximize => screen,
        WindowOp::AlmostMaximize => screen.part(0.05, 0.05, 0.9, 0.9),
        WindowOp::Center => {
            let (w, h) = (window.w.min(screen.w), window.h.min(screen.h));
            Rect {
                x: (screen.x + (screen.w - w) / 2.0).round(),
                y: (screen.y + (screen.h - h) / 2.0).round(),
                w,
                h,
            }
        }
        WindowOp::Custom => {
            let f = frame.unwrap_or(Frame { x: 0.0, y: 0.0, w: 100.0, h: 100.0 });
            let pct = |v: f32| f64::from(v.clamp(0.0, 100.0)) / 100.0;
            screen.part(pct(f.x), pct(f.y), pct(f.w).max(0.05), pct(f.h).max(0.05))
        }
        WindowOp::NextDisplay | WindowOp::PreviousDisplay => {
            if screens.len() < 2 {
                return Some(window);
            }
            let next = if op == WindowOp::NextDisplay {
                (index + 1) % screens.len()
            } else {
                (index + screens.len() - 1) % screens.len()
            };
            // Same place and share of the screen on the other display
            let to = screens[next];
            let fx = (window.x - screen.x) / screen.w;
            let fy = (window.y - screen.y) / screen.h;
            let fw = (window.w / screen.w).min(1.0);
            let fh = (window.h / screen.h).min(1.0);
            let mut rect = to.part(fx.clamp(0.0, 1.0 - fw), fy.clamp(0.0, 1.0 - fh), fw, fh);
            rect.x = rect.x.max(to.x);
            rect.y = rect.y.max(to.y);
            rect
        }
        WindowOp::Restore | WindowOp::Minimize | WindowOp::FullScreen | WindowOp::Close => return None,
    })
}

/// A short name for the pop-up
pub fn label(op: WindowOp) -> &'static str {
    match op {
        WindowOp::LeftHalf => "Left half",
        WindowOp::RightHalf => "Right half",
        WindowOp::TopHalf => "Top half",
        WindowOp::BottomHalf => "Bottom half",
        WindowOp::LeftThird => "Left third",
        WindowOp::CenterThird => "Center third",
        WindowOp::RightThird => "Right third",
        WindowOp::LeftTwoThirds => "Left two thirds",
        WindowOp::RightTwoThirds => "Right two thirds",
        WindowOp::TopLeft => "Top left",
        WindowOp::TopRight => "Top right",
        WindowOp::BottomLeft => "Bottom left",
        WindowOp::BottomRight => "Bottom right",
        WindowOp::Maximize => "Maximize",
        WindowOp::AlmostMaximize => "Almost maximize",
        WindowOp::Center => "Center",
        WindowOp::Restore => "Restore",
        WindowOp::NextDisplay => "Next display",
        WindowOp::PreviousDisplay => "Previous display",
        WindowOp::Minimize => "Minimize",
        WindowOp::FullScreen => "Full screen",
        WindowOp::Close => "Close window",
        WindowOp::Custom => "Window layout",
    }
}

#[cfg(test)]
pub fn screens_for_test() -> Vec<Rect> {
    imp::screens()
}

pub fn apply(op: WindowOp, frame: Option<Frame>) -> Result<(), String> {
    let window = imp::Front::get()?;
    match op {
        WindowOp::Minimize => return window.minimize(),
        WindowOp::FullScreen => return window.full_screen(),
        WindowOp::Close => return window.close(),
        _ => {}
    }
    let now = window.frame()?;
    let to = if op == WindowOp::Restore {
        remembered(window.key()).ok_or("Nothing to restore: the window has not been moved")?
    } else {
        let screens = imp::screens();
        let Some(to) = target(op, frame, now, &screens) else {
            return Ok(());
        };
        remember(window.key(), now);
        to
    };
    window.set_frame(to)
}

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::c_void;

    use core_foundation::base::{CFGetTypeID, CFHash, CFRelease, CFTypeRef, TCFType};
    use core_foundation::boolean::{CFBoolean, CFBooleanRef};
    use core_foundation::string::{CFString, CFStringRef};
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSScreen, NSWorkspace};

    use super::Rect;

    #[repr(C)]
    #[derive(Default, Clone, Copy)]
    struct Point {
        x: f64,
        y: f64,
    }

    #[repr(C)]
    #[derive(Default, Clone, Copy)]
    struct Size {
        w: f64,
        h: f64,
    }

    const POINT_TYPE: u32 = 1;
    const SIZE_TYPE: u32 = 2;

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXUIElementCreateApplication(pid: i32) -> CFTypeRef;
        fn AXUIElementCopyAttributeValue(element: CFTypeRef, attribute: CFStringRef, value: *mut CFTypeRef) -> i32;
        fn AXUIElementSetAttributeValue(element: CFTypeRef, attribute: CFStringRef, value: CFTypeRef) -> i32;
        fn AXUIElementPerformAction(element: CFTypeRef, action: CFStringRef) -> i32;
        fn AXValueCreate(kind: u32, value: *const c_void) -> CFTypeRef;
        fn AXValueGetValue(value: CFTypeRef, kind: u32, out: *mut c_void) -> bool;
    }

    extern "C" {
        static _dispatch_main_q: c_void;
        fn dispatch_async_f(queue: *const c_void, context: *mut c_void, work: extern "C" fn(*mut c_void));
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CgRect {
        origin: Point,
        size: Size,
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGGetActiveDisplayList(max: u32, displays: *mut u32, count: *mut u32) -> i32;
        fn CGDisplayBounds(display: u32) -> CgRect;
        fn CGMainDisplayID() -> u32;
    }

    /// How long to wait for the main thread before guessing the menu bar
    const MAIN_THREAD_WAIT: std::time::Duration = std::time::Duration::from_millis(400);
    const MENU_BAR: f64 = 25.0;

    fn visible_frames() -> Vec<Rect> {
        let mtm = unsafe { MainThreadMarker::new_unchecked() };
        let screens = NSScreen::screens(mtm);
        let Some(main) = screens.iter().next() else {
            return Vec::new();
        };
        // AppKit counts up from the bottom of the main display
        let top = main.frame().size.height;
        screens
            .iter()
            .map(|screen| {
                let f = screen.visibleFrame();
                Rect {
                    x: f.origin.x,
                    y: top - (f.origin.y + f.size.height),
                    w: f.size.width,
                    h: f.size.height,
                }
            })
            .collect()
    }

    /// Whole displays less the menu bar, for when AppKit can't be asked
    fn display_bounds() -> Vec<Rect> {
        let mut ids = [0u32; 16];
        let mut count = 0u32;
        unsafe {
            if CGGetActiveDisplayList(16, ids.as_mut_ptr(), &mut count) != 0 {
                return Vec::new();
            }
            let main = CGMainDisplayID();
            ids[..count as usize]
                .iter()
                .map(|&id| {
                    let b = CGDisplayBounds(id);
                    let bar = if id == main { MENU_BAR } else { 0.0 };
                    Rect { x: b.origin.x, y: b.origin.y + bar, w: b.size.w, h: b.size.h - bar }
                })
                .collect()
        }
    }

    /// The usable part of each display (without the menu bar and Dock). AppKit
    /// wants the main thread for it; should that be busy, the displays' own
    /// bounds do
    pub fn screens() -> Vec<Rect> {
        extern "C" fn read(context: *mut c_void) {
            let tx = unsafe { Box::from_raw(context as *mut std::sync::mpsc::Sender<Vec<Rect>>) };
            let _ = tx.send(visible_frames());
        }
        if MainThreadMarker::new().is_some() {
            return visible_frames();
        }
        let (tx, rx) = std::sync::mpsc::channel::<Vec<Rect>>();
        unsafe {
            dispatch_async_f(&_dispatch_main_q, Box::into_raw(Box::new(tx)) as *mut c_void, read);
        }
        match rx.recv_timeout(MAIN_THREAD_WAIT) {
            Ok(list) if !list.is_empty() => list,
            _ => display_bounds(),
        }
    }

    unsafe fn copy(element: CFTypeRef, name: &str) -> Option<CFTypeRef> {
        let name = CFString::new(name);
        let mut value: CFTypeRef = std::ptr::null();
        (AXUIElementCopyAttributeValue(element, name.as_concrete_TypeRef(), &mut value) == 0 && !value.is_null())
            .then_some(value)
    }

    unsafe fn set(element: CFTypeRef, name: &str, value: CFTypeRef) -> i32 {
        let name = CFString::new(name);
        AXUIElementSetAttributeValue(element, name.as_concrete_TypeRef(), value)
    }

    /// The focused window of the app in front
    pub struct Front {
        window: CFTypeRef,
    }

    impl Drop for Front {
        fn drop(&mut self) {
            unsafe { CFRelease(self.window) };
        }
    }

    impl Front {
        pub fn get() -> Result<Self, String> {
            if !super::super::system::accessibility_trusted(false) {
                return Err("Allow OpenMacropad under Privacy & Security > Accessibility to move windows".into());
            }
            let app = NSWorkspace::sharedWorkspace()
                .frontmostApplication()
                .ok_or("No app is in front")?;
            unsafe {
                let element = AXUIElementCreateApplication(app.processIdentifier());
                if element.is_null() {
                    return Err("No app is in front".into());
                }
                let window = copy(element, "AXFocusedWindow").or_else(|| copy(element, "AXMainWindow"));
                CFRelease(element);
                window.map(|window| Self { window }).ok_or_else(|| "The app in front has no window".into())
            }
        }

        pub fn key(&self) -> u64 {
            unsafe { CFHash(self.window) as u64 }
        }

        pub fn frame(&self) -> Result<Rect, String> {
            unsafe {
                let mut point = Point::default();
                let mut size = Size::default();
                for (name, kind, out) in [
                    ("AXPosition", POINT_TYPE, &mut point as *mut Point as *mut c_void),
                    ("AXSize", SIZE_TYPE, &mut size as *mut Size as *mut c_void),
                ] {
                    let value = copy(self.window, name).ok_or("The window can't be moved")?;
                    AXValueGetValue(value, kind, out);
                    CFRelease(value);
                }
                Ok(Rect {
                    x: point.x,
                    y: point.y,
                    w: size.w,
                    h: size.h,
                })
            }
        }

        fn set_size(&self, rect: Rect) -> i32 {
            let size = Size { w: rect.w, h: rect.h };
            unsafe {
                let value = AXValueCreate(SIZE_TYPE, &size as *const Size as *const c_void);
                let err = set(self.window, "AXSize", value);
                CFRelease(value);
                err
            }
        }

        fn set_position(&self, rect: Rect) -> i32 {
            let point = Point { x: rect.x, y: rect.y };
            unsafe {
                let value = AXValueCreate(POINT_TYPE, &point as *const Point as *const c_void);
                let err = set(self.window, "AXPosition", value);
                CFRelease(value);
                err
            }
        }

        pub fn set_frame(&self, rect: Rect) -> Result<(), String> {
            // Size first so it fits where it goes, then again in case the
            // display it came from held it back
            self.set_size(rect);
            let err = self.set_position(rect);
            self.set_size(rect);
            if err != 0 {
                return Err("The window can't be moved".into());
            }
            Ok(())
        }

        pub fn minimize(&self) -> Result<(), String> {
            match unsafe { set(self.window, "AXMinimized", CFBoolean::true_value().as_CFTypeRef()) } {
                0 => Ok(()),
                _ => Err("The window can't be minimized".into()),
            }
        }

        pub fn full_screen(&self) -> Result<(), String> {
            unsafe {
                let on = copy(self.window, "AXFullScreen")
                    .map(|value| {
                        let on = CFGetTypeID(value) == CFBoolean::type_id()
                            && CFBoolean::wrap_under_get_rule(value as CFBooleanRef) == CFBoolean::true_value();
                        CFRelease(value);
                        on
                    })
                    .unwrap_or(false);
                let next = if on { CFBoolean::false_value() } else { CFBoolean::true_value() };
                match set(self.window, "AXFullScreen", next.as_CFTypeRef()) {
                    0 => Ok(()),
                    _ => Err("The window can't go full screen".into()),
                }
            }
        }

        pub fn close(&self) -> Result<(), String> {
            unsafe {
                let button = copy(self.window, "AXCloseButton").ok_or("The window can't be closed")?;
                let action = CFString::new("AXPress");
                let err = AXUIElementPerformAction(button, action.as_concrete_TypeRef());
                CFRelease(button);
                match err {
                    0 => Ok(()),
                    _ => Err("The window can't be closed".into()),
                }
            }
        }
    }
}

#[cfg(windows)]
mod imp {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowRect, IsZoomed, PostMessageW, SetWindowPos, ShowWindow,
        SWP_NOACTIVATE, SWP_NOZORDER, SW_MAXIMIZE, SW_MINIMIZE, SW_RESTORE, WM_CLOSE,
    };

    use super::Rect;

    fn rect(r: RECT) -> Rect {
        Rect {
            x: f64::from(r.left),
            y: f64::from(r.top),
            w: f64::from(r.right - r.left),
            h: f64::from(r.bottom - r.top),
        }
    }

    unsafe extern "system" fn collect(monitor: HMONITOR, _: HDC, _: *mut RECT, param: LPARAM) -> BOOL {
        let list = &mut *(param.0 as *mut Vec<Rect>);
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(monitor, &mut info).as_bool() {
            list.push(rect(info.rcWork));
        }
        BOOL(1)
    }

    /// Each display's work area (without the taskbar), left to right
    pub fn screens() -> Vec<Rect> {
        let mut list: Vec<Rect> = Vec::new();
        unsafe {
            let _ = EnumDisplayMonitors(None, None, Some(collect), LPARAM(&mut list as *mut _ as isize));
        }
        list.sort_by(|a, b| a.x.total_cmp(&b.x).then(a.y.total_cmp(&b.y)));
        list
    }

    pub struct Front {
        hwnd: HWND,
    }

    impl Front {
        pub fn get() -> Result<Self, String> {
            let hwnd = unsafe { GetForegroundWindow() };
            if hwnd.is_invalid() {
                return Err("No window is in front".into());
            }
            Ok(Self { hwnd })
        }

        pub fn key(&self) -> u64 {
            self.hwnd.0 as u64
        }

        /// The window's outer rectangle and its visible one: Windows 10 and
        /// 11 draw an invisible resize border around most windows
        fn rects(&self) -> Result<(RECT, RECT), String> {
            unsafe {
                let mut outer = RECT::default();
                GetWindowRect(self.hwnd, &mut outer).map_err(|_| "The window can't be moved".to_string())?;
                let mut visible = RECT::default();
                if DwmGetWindowAttribute(
                    self.hwnd,
                    DWMWA_EXTENDED_FRAME_BOUNDS,
                    &mut visible as *mut RECT as *mut _,
                    std::mem::size_of::<RECT>() as u32,
                )
                .is_err()
                {
                    visible = outer;
                }
                Ok((outer, visible))
            }
        }

        pub fn frame(&self) -> Result<Rect, String> {
            Ok(rect(self.rects()?.1))
        }

        pub fn set_frame(&self, to: Rect) -> Result<(), String> {
            unsafe {
                if IsZoomed(self.hwnd).as_bool() {
                    let _ = ShowWindow(self.hwnd, SW_RESTORE);
                }
                let (outer, visible) = self.rects()?;
                let left = f64::from(visible.left - outer.left);
                let top = f64::from(visible.top - outer.top);
                let right = f64::from(outer.right - visible.right);
                let bottom = f64::from(outer.bottom - visible.bottom);
                SetWindowPos(
                    self.hwnd,
                    None,
                    (to.x - left) as i32,
                    (to.y - top) as i32,
                    (to.w + left + right) as i32,
                    (to.h + top + bottom) as i32,
                    SWP_NOZORDER | SWP_NOACTIVATE,
                )
                .map_err(|_| "The window can't be moved".to_string())
            }
        }

        pub fn minimize(&self) -> Result<(), String> {
            unsafe {
                let _ = ShowWindow(self.hwnd, SW_MINIMIZE);
            }
            Ok(())
        }

        /// Windows has no full screen for every window: maximise, or back
        pub fn full_screen(&self) -> Result<(), String> {
            unsafe {
                let zoomed = IsZoomed(self.hwnd).as_bool();
                let _ = ShowWindow(self.hwnd, if zoomed { SW_RESTORE } else { SW_MAXIMIZE });
            }
            Ok(())
        }

        pub fn close(&self) -> Result<(), String> {
            unsafe { PostMessageW(Some(self.hwnd), WM_CLOSE, Default::default(), Default::default()) }
                .map_err(|_| "The window can't be closed".to_string())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Snaps the window in front left and back; run by hand with a Finder
    /// window in front: `cargo test snaps -- --ignored`
    #[test]
    #[ignore]
    fn snaps_the_front_window() {
        let before = imp::Front::get().unwrap().frame().unwrap();
        apply(WindowOp::LeftHalf, None).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(300));
        let left = imp::Front::get().unwrap().frame().unwrap();
        println!("before {before:?} left half {left:?}");
        apply(WindowOp::Restore, None).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(300));
        let after = imp::Front::get().unwrap().frame().unwrap();
        println!("restored {after:?}");
        assert_eq!(left.x, 0.0);
        assert_eq!(after, before);
    }

    const SCREEN: Rect = Rect { x: 0.0, y: 25.0, w: 1200.0, h: 775.0 };
    const SECOND: Rect = Rect { x: 1200.0, y: 0.0, w: 1920.0, h: 1080.0 };

    #[test]
    fn halves_and_thirds_fill_the_screen() {
        let window = Rect { x: 100.0, y: 100.0, w: 400.0, h: 300.0 };
        let left = target(WindowOp::LeftHalf, None, window, &[SCREEN]).unwrap();
        assert_eq!(left, Rect { x: 0.0, y: 25.0, w: 600.0, h: 775.0 });
        let third = target(WindowOp::RightThird, None, window, &[SCREEN]).unwrap();
        assert_eq!(third.x + third.w, 1200.0);
        let corner = target(WindowOp::BottomRight, None, window, &[SCREEN]).unwrap();
        assert_eq!((corner.x, corner.y), (600.0, 413.0));
    }

    #[test]
    fn next_display_keeps_the_share_of_the_screen() {
        let window = Rect { x: 0.0, y: 25.0, w: 600.0, h: 775.0 };
        let moved = target(WindowOp::NextDisplay, None, window, &[SCREEN, SECOND]).unwrap();
        assert_eq!(moved, Rect { x: 1200.0, y: 0.0, w: 960.0, h: 1080.0 });
        let back = target(WindowOp::NextDisplay, None, moved, &[SCREEN, SECOND]).unwrap();
        assert_eq!(back, window);
    }

    #[test]
    fn center_keeps_the_size() {
        let window = Rect { x: 0.0, y: 25.0, w: 400.0, h: 300.0 };
        let centered = target(WindowOp::Center, None, window, &[SCREEN]).unwrap();
        assert_eq!(centered, Rect { x: 400.0, y: 263.0, w: 400.0, h: 300.0 });
    }

    #[test]
    fn custom_frames_are_percent() {
        let frame = Frame { x: 25.0, y: 0.0, w: 50.0, h: 100.0 };
        let window = Rect { x: 0.0, y: 25.0, w: 10.0, h: 10.0 };
        let custom = target(WindowOp::Custom, Some(frame), window, &[SCREEN]).unwrap();
        assert_eq!(custom, Rect { x: 300.0, y: 25.0, w: 600.0, h: 775.0 });
    }
}
