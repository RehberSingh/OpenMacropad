//! AppKit wants the main thread for anything that touches this app's own
//! windows. Actions run on their own threads, and when the app in front is
//! this one, macOS answers Accessibility calls in this process, on the
//! calling thread: AppKit then stops the app. Such work goes through here.

use std::ffi::c_void;
use std::sync::mpsc;
use std::time::Duration;

use objc2::MainThreadMarker;
use objc2_app_kit::NSWorkspace;

/// How long a caller waits for the main thread before giving up
const WAIT: Duration = Duration::from_secs(2);

extern "C" {
    static _dispatch_main_q: c_void;
    fn dispatch_async_f(queue: *const c_void, context: *mut c_void, work: extern "C" fn(*mut c_void));
}

type Work = Box<dyn FnOnce() + Send>;

extern "C" fn call(context: *mut c_void) {
    let work = unsafe { Box::from_raw(context as *mut Work) };
    work();
}

pub fn is_main() -> bool {
    MainThreadMarker::new().is_some()
}

/// Whether the app in front is this one
pub fn own_app_in_front() -> bool {
    NSWorkspace::sharedWorkspace()
        .frontmostApplication()
        .is_some_and(|app| app.processIdentifier() == std::process::id() as i32)
}

/// Runs `f` on the main thread and waits for it; None when the main thread
/// did not get to it in time (it still runs, later)
pub fn run<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    if is_main() {
        return Some(f());
    }
    let (tx, rx) = mpsc::channel();
    let work: Work = Box::new(move || {
        let _ = tx.send(f());
    });
    unsafe {
        dispatch_async_f(&_dispatch_main_q, Box::into_raw(Box::new(work)) as *mut c_void, call);
    }
    rx.recv_timeout(WAIT).ok()
}
