//! Firmware images: the STM32 module presets and the Pico hub.
//!
//! Run from the repository (`tauri dev`), images come from the CMake build
//! folders and are built on demand with the same presets as the CLI
//! (firmware/stm32/CMakePresets.json, firmware/pico/CMakePresets.json). A
//! release app ships prebuilt images under its resources (npm run
//! firmware:dist), described by manifest.json.

use std::collections::BTreeMap;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::SystemTime;

use serde::Serialize;

use super::parse::natural_key;

pub const MODULE_PRESETS: [&str; 6] = [
    "keys16",
    "keys12_enc4",
    "keys12_pot4",
    "keys8_fader1_enc4",
    "enc4_fader3",
    "keys8_pot4_enc4",
];

#[derive(Debug, Clone)]
pub enum Source {
    /// The repository's firmware/ folder: build when stale
    Repo(PathBuf),
    /// Prebuilt images bundled with the app
    Bundled(PathBuf),
}

#[derive(Debug, Clone)]
pub struct Image {
    pub path: PathBuf,
    pub version: String,
    pub size: u64,
}

#[derive(Serialize, Clone)]
pub struct ImageInfo {
    pub version: String,
    /// None until the image has been built
    pub size: Option<u64>,
}

#[derive(Serialize, Clone)]
pub struct ImagesInfo {
    pub modules: BTreeMap<String, ImageInfo>,
    pub hub: ImageInfo,
    pub bundled: bool,
}

#[derive(serde::Deserialize)]
struct Manifest {
    version: String,
}

impl Source {
    /// A debug build (`tauri dev`) uses the repository, so code changes get
    /// built; a release build uses the images bundled with it
    pub fn locate(resource_dir: Option<PathBuf>) -> Option<Source> {
        let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../firmware");
        let repo = repo
            .join("VERSION")
            .is_file()
            .then(|| Source::Repo(repo.canonicalize().unwrap_or(repo)));
        let bundled = resource_dir
            .map(|dir| dir.join("firmware"))
            .filter(|dir| dir.join("manifest.json").is_file())
            .map(Source::Bundled);
        if cfg!(debug_assertions) {
            repo.or(bundled)
        } else {
            bundled.or(repo)
        }
    }

    pub fn version(&self) -> Result<String, String> {
        match self {
            Source::Repo(root) => std::fs::read_to_string(root.join("VERSION"))
                .map(|text| text.trim().to_string())
                .map_err(|err| format!("Cannot read firmware/VERSION: {err}")),
            Source::Bundled(dir) => {
                let text = std::fs::read_to_string(dir.join("manifest.json"))
                    .map_err(|err| format!("Cannot read the bundled firmware: {err}"))?;
                serde_json::from_str::<Manifest>(&text)
                    .map(|manifest| manifest.version)
                    .map_err(|err| format!("Bad firmware manifest: {err}"))
            }
        }
    }

    fn module_path(&self, preset: &str, version: &str) -> PathBuf {
        match self {
            Source::Repo(root) => root.join(format!(
                "stm32/build/{preset}/Release/macropad_{preset}_v{version}.bin"
            )),
            Source::Bundled(dir) => dir.join(format!("macropad_{preset}_v{version}.bin")),
        }
    }

    fn hub_path(&self, version: &str) -> PathBuf {
        match self {
            Source::Repo(root) => root.join(format!(
                "pico/build/hub-release/macropad_hub_v{version}.uf2"
            )),
            Source::Bundled(dir) => dir.join(format!("macropad_hub_v{version}.uf2")),
        }
    }

    /// Versions and sizes for the UI, without building anything
    pub fn info(&self) -> ImagesInfo {
        let version = self.version().unwrap_or_default();
        let size = |path: PathBuf| std::fs::metadata(path).ok().map(|meta| meta.len());
        ImagesInfo {
            modules: MODULE_PRESETS
                .iter()
                .map(|preset| {
                    let info = ImageInfo {
                        version: version.clone(),
                        size: size(self.module_path(preset, &version)),
                    };
                    (preset.to_string(), info)
                })
                .collect(),
            hub: ImageInfo {
                version: version.clone(),
                size: size(self.hub_path(&version)),
            },
            bundled: matches!(self, Source::Bundled(_)),
        }
    }

    /// The module image, built first when it is missing or older than its sources
    pub fn module_image(&self, preset: &str, log: &dyn Fn(&str)) -> Result<Image, String> {
        if !MODULE_PRESETS.contains(&preset) {
            return Err(format!("Unknown module preset {preset}"));
        }
        let version = self.version()?;
        let path = self.module_path(preset, &version);
        if let Source::Repo(root) = self {
            let sources = [
                root.join("stm32"),
                root.join("shared"),
                root.join("VERSION"),
            ];
            if is_stale(&path, &sources) {
                log(&format!("Building {preset} (Release)…"));
                let dir = root.join("stm32");
                run(&dir, &["--preset", preset], log)?;
                run(
                    &dir,
                    &["--build", "--preset", &format!("{preset}-release")],
                    log,
                )?;
            }
        }
        image_at(path, version)
    }

    pub fn hub_image(&self, log: &dyn Fn(&str)) -> Result<Image, String> {
        let version = self.version()?;
        let path = self.hub_path(&version);
        if let Source::Repo(root) = self {
            let sources = [root.join("pico"), root.join("shared"), root.join("VERSION")];
            if is_stale(&path, &sources) {
                log("Building the hub (Release)…");
                let dir = root.join("pico");
                run(&dir, &["--preset", "hub-release"], log)?;
                run(&dir, &["--build", "--preset", "hub-release"], log)?;
            }
        }
        image_at(path, version)
    }
}

fn image_at(path: PathBuf, version: String) -> Result<Image, String> {
    let size = std::fs::metadata(&path)
        .map_err(|_| format!("Image not found: {}", path.display()))?
        .len();
    Ok(Image {
        path,
        version,
        size,
    })
}

/// Newest modification time under `path`, skipping build output and vendored code
fn newest(path: &Path) -> Option<SystemTime> {
    let meta = std::fs::metadata(path).ok()?;
    if meta.is_file() {
        return meta.modified().ok();
    }
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if name == "build" || name == "third_party" || name.starts_with('.') {
        return None;
    }
    std::fs::read_dir(path)
        .ok()?
        .flatten()
        .filter_map(|entry| newest(&entry.path()))
        .max()
}

fn is_stale(image: &Path, sources: &[PathBuf]) -> bool {
    let Some(built) = std::fs::metadata(image)
        .ok()
        .and_then(|meta| meta.modified().ok())
    else {
        return true;
    };
    sources
        .iter()
        .filter_map(|source| newest(source))
        .any(|changed| changed > built)
}

/// Runs cmake in `dir`, streaming its output to `log`
fn run(dir: &Path, args: &[&str], log: &dyn Fn(&str)) -> Result<(), String> {
    let path = tool_path();
    let cmake = find_tool("cmake", &path).ok_or_else(|| {
        "Build failed: cmake not found (install it, or the Raspberry Pi Pico VS Code extension)"
            .to_string()
    })?;
    log(&format!("$ cmake {}", args.join(" ")));
    let mut child = Command::new(cmake)
        .args(args)
        .current_dir(dir)
        .env("PATH", &path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|err| format!("Build failed: cannot start cmake: {err}"))?;
    let stderr = child.stderr.take();
    let errors = std::thread::spawn(move || {
        stderr
            .map(|err| {
                BufReader::new(err)
                    .lines()
                    .map_while(Result::ok)
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default()
    });
    if let Some(out) = child.stdout.take() {
        BufReader::new(out)
            .lines()
            .map_while(Result::ok)
            .for_each(|line| log(&line));
    }
    let status = child.wait().map_err(|err| format!("Build failed: {err}"))?;
    let errors = errors.join().unwrap_or_default();
    errors.iter().for_each(|line| log(line));
    if status.success() {
        Ok(())
    } else {
        let last = errors
            .last()
            .cloned()
            .unwrap_or_else(|| format!("cmake exited with {status}"));
        Err(format!("Build failed: {last}"))
    }
}

/// PATH for the build: the Pico extension's tools, Homebrew and the usual
/// prefixes, then the inherited PATH (apps opened from Finder get a bare one)
pub fn tool_path() -> std::ffi::OsString {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
        dirs.extend(pico_sdk_tool_dirs(&PathBuf::from(home).join(".pico-sdk")));
    }
    dirs.extend(
        ["/opt/homebrew/bin", "/usr/local/bin"]
            .iter()
            .map(PathBuf::from),
    );
    if let Some(inherited) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&inherited));
    }
    std::env::join_paths(dirs).unwrap_or_default()
}

/// Newest cmake, ninja and Arm toolchain folders the Pico VS Code extension
/// installed (same search as firmware/tools/flasher)
fn pico_sdk_tool_dirs(root: &Path) -> Vec<PathBuf> {
    let candidates: [(&str, &[&str]); 3] = [
        ("cmake", &["cmake/*/CMake.app/Contents/bin", "cmake/*/bin"]),
        ("ninja", &["ninja/*"]),
        ("arm-none-eabi-gcc", &["toolchain/*/bin"]),
    ];
    candidates
        .iter()
        .filter_map(|(exe, patterns)| {
            patterns
                .iter()
                .flat_map(|pattern| expand(root, pattern))
                .filter(|dir| has_exe(dir, exe))
                .max_by_key(|dir| natural_key(&dir.to_string_lossy()))
        })
        .collect()
}

/// Expands a pattern with `*` standing for one folder level
fn expand(root: &Path, pattern: &str) -> Vec<PathBuf> {
    pattern
        .split('/')
        .fold(vec![root.to_path_buf()], |paths, part| {
            paths
                .into_iter()
                .flat_map(|path| {
                    if part == "*" {
                        std::fs::read_dir(&path)
                            .map(|entries| {
                                entries
                                    .flatten()
                                    .map(|e| e.path())
                                    .filter(|p| p.is_dir())
                                    .collect()
                            })
                            .unwrap_or_default()
                    } else {
                        vec![path.join(part)]
                    }
                })
                .collect()
        })
}

fn has_exe(dir: &Path, exe: &str) -> bool {
    dir.join(exe).is_file() || dir.join(format!("{exe}.exe")).is_file()
}

fn find_tool(exe: &str, path: &std::ffi::OsStr) -> Option<PathBuf> {
    std::env::split_paths(path)
        .map(|dir| dir.join(exe))
        .find(|candidate| candidate.is_file())
        .or_else(|| {
            std::env::split_paths(path)
                .map(|dir| dir.join(format!("{exe}.exe")))
                .find(|c| c.is_file())
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("omp-images-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn repo_paths_follow_the_cmake_presets() {
        let source = Source::Repo(PathBuf::from("/fw"));
        assert_eq!(
            source.module_path("keys12_enc4", "0.1.0"),
            PathBuf::from("/fw/stm32/build/keys12_enc4/Release/macropad_keys12_enc4_v0.1.0.bin")
        );
        assert_eq!(
            source.hub_path("0.1.0"),
            PathBuf::from("/fw/pico/build/hub-release/macropad_hub_v0.1.0.uf2")
        );
    }

    #[test]
    fn stale_when_missing_or_older_than_sources() {
        let dir = temp_dir("stale");
        let image = dir.join("image.bin");
        let source = dir.join("src");
        std::fs::create_dir_all(&source).unwrap();
        assert!(is_stale(&image, std::slice::from_ref(&source)));
        std::fs::write(source.join("a.c"), "x").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        std::fs::write(&image, "bin").unwrap();
        assert!(!is_stale(&image, std::slice::from_ref(&source)));
        std::thread::sleep(std::time::Duration::from_millis(20));
        std::fs::write(source.join("a.c"), "y").unwrap();
        assert!(is_stale(&image, std::slice::from_ref(&source)));
        // Build output does not count as a source change
        std::fs::write(&image, "bin").unwrap();
        std::fs::create_dir_all(source.join("build")).unwrap();
        std::fs::write(source.join("build/out.o"), "o").unwrap();
        assert!(!is_stale(&image, &[source]));
    }

    #[test]
    fn picks_the_newest_pico_sdk_tools() {
        let root = temp_dir("pico-sdk");
        for dir in [
            "toolchain/13_2_Rel1/bin",
            "toolchain/15_2_Rel1/bin",
            "ninja/v1.12.1",
            "cmake/v3.31.5/bin",
        ] {
            std::fs::create_dir_all(root.join(dir)).unwrap();
        }
        for exe in [
            "toolchain/13_2_Rel1/bin/arm-none-eabi-gcc",
            "toolchain/15_2_Rel1/bin/arm-none-eabi-gcc",
            "ninja/v1.12.1/ninja",
            "cmake/v3.31.5/bin/cmake",
        ] {
            std::fs::write(root.join(exe), "").unwrap();
        }
        let dirs = pico_sdk_tool_dirs(&root);
        assert!(dirs.contains(&root.join("toolchain/15_2_Rel1/bin")));
        assert!(!dirs.contains(&root.join("toolchain/13_2_Rel1/bin")));
        assert!(dirs.contains(&root.join("ninja/v1.12.1")));
        assert!(dirs.contains(&root.join("cmake/v3.31.5/bin")));
    }

    #[test]
    fn info_reports_unbuilt_images_without_a_size() {
        let dir = temp_dir("info");
        std::fs::write(dir.join("VERSION"), "0.1.0\n").unwrap();
        let info = Source::Repo(dir).info();
        assert_eq!(info.modules.len(), 6);
        assert_eq!(info.modules["keys16"].version, "0.1.0");
        assert!(info.modules["keys16"].size.is_none());
        assert!(!info.bundled);
    }
}
