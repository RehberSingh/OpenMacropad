//! Downloads from the window (the Hardware Downloads, the studio's saved
//! layouts): a webview only saves files when it has a download handler. Each
//! one goes into the Downloads folder under a name that is not taken, and the
//! page hears when it is done so it can offer to show it.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::webview::DownloadEvent;
use tauri::{AppHandle, Manager, Runtime, State};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadDone {
    pub name: String,
    pub path: String,
    pub success: bool,
}

#[derive(Default)]
pub struct Downloads {
    /// Where each download in progress is going, by URL (macOS does not say
    /// where a finished one went)
    pending: Mutex<HashMap<String, PathBuf>>,
    /// Finished downloads, the only paths `download_reveal` shows
    saved: Mutex<HashSet<PathBuf>>,
    watcher: Mutex<Option<Channel<DownloadDone>>>,
}

/// `dir/name`, or `name (1)`, `name (2)`… before the extension when taken
pub fn unique_path(dir: &Path, name: &str, taken: impl Fn(&Path) -> bool) -> PathBuf {
    let first = dir.join(name);
    if !taken(&first) {
        return first;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => name.split_at(i),
        _ => (name, ""),
    };
    (1..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|path| !taken(path))
        .expect("some name is free")
}

/// The file name the page suggested (the link's `download` name or the URL's
/// last part), without any folders
fn file_name(suggested: &Path, url: &tauri::Url) -> String {
    suggested
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .map(str::to_owned)
        .or_else(|| url.path_segments()?.next_back().filter(|s| !s.is_empty()).map(str::to_owned))
        .unwrap_or_else(|| "download".to_owned())
}

/// The window's download handler
pub fn on_download<R: Runtime>(app: &AppHandle<R>, event: DownloadEvent<'_>) -> bool {
    let state = app.state::<Downloads>();
    match event {
        DownloadEvent::Requested { url, destination } => {
            let Ok(dir) = app.path().download_dir() else {
                eprintln!("[downloads] no Downloads folder");
                return false;
            };
            let name = file_name(destination, &url);
            let pending = state.pending.lock().unwrap();
            let path = unique_path(&dir, &name, |path| {
                path.exists() || pending.values().any(|going| going == path)
            });
            drop(pending);
            *destination = path.clone();
            state.pending.lock().unwrap().insert(url.to_string(), path);
            true
        }
        DownloadEvent::Finished { url, path, success } => {
            let path = state.pending.lock().unwrap().remove(url.as_str()).or(path);
            let Some(path) = path else { return true };
            if success {
                state.saved.lock().unwrap().insert(path.clone());
            }
            let done = DownloadDone {
                name: path.file_name().and_then(|n| n.to_str()).unwrap_or_default().to_owned(),
                path: path.to_string_lossy().into_owned(),
                success,
            };
            if let Some(channel) = state.watcher.lock().unwrap().as_ref() {
                let _ = channel.send(done);
            }
            true
        }
        _ => true,
    }
}

#[tauri::command]
pub fn downloads_watch(state: State<'_, Downloads>, channel: Channel<DownloadDone>) {
    *state.watcher.lock().unwrap() = Some(channel);
}

/// Shows a finished download in Finder or Explorer
#[tauri::command]
pub fn download_reveal(state: State<'_, Downloads>, path: String) -> Result<(), String> {
    let path = PathBuf::from(path);
    if !state.saved.lock().unwrap().contains(&path) {
        return Err("not a download from this window".into());
    }
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open").arg("-R").arg(&path).spawn();
    #[cfg(target_os = "windows")]
    let result = std::process::Command::new("explorer")
        .arg(format!("/select,{}", path.display()))
        .spawn();
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let result = std::process::Command::new("xdg-open")
        .arg(path.parent().unwrap_or(&path))
        .spawn();
    result.map(|_| ()).map_err(|err| err.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unique_names() {
        let dir = Path::new("/d");
        let taken = |names: &'static [&'static str]| move |p: &Path| names.iter().any(|n| p == dir.join(n));
        assert_eq!(unique_path(dir, "a.zip", taken(&[])), dir.join("a.zip"));
        assert_eq!(unique_path(dir, "a.zip", taken(&["a.zip"])), dir.join("a (1).zip"));
        assert_eq!(unique_path(dir, "a.zip", taken(&["a.zip", "a (1).zip"])), dir.join("a (2).zip"));
        assert_eq!(unique_path(dir, "README", taken(&["README"])), dir.join("README (1)"));
        assert_eq!(unique_path(dir, ".env", taken(&[".env"])), dir.join(".env (1)"));
    }

    #[test]
    fn names_from_the_page() {
        let url = tauri::Url::parse("http://localhost:3000/downloads/macropad-1/x.zip").unwrap();
        assert_eq!(file_name(Path::new("parts.csv"), &url), "parts.csv");
        assert_eq!(file_name(Path::new("/tmp/../etc/evil.zip"), &url), "evil.zip");
        assert_eq!(file_name(Path::new(""), &url), "x.zip");
    }
}
