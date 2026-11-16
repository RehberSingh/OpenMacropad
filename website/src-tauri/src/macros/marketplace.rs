//! Marketplace packs: ready-made macros for one Macropad, for any app or for
//! named apps. A pack is a JSON file (resources/packs/README.md has the
//! format); the app ships some and the user can import more. This reads and
//! checks them; putting one into the setup happens in the editor
//! (src/device/macros/packs.js), like every other edit.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::config::{AppRef, Binding, ControlKind};

/// The pack format this app reads
pub const FORMAT: u32 = 1;
/// Bus addresses, and so Macropad numbers
const MACROPADS: std::ops::RangeInclusive<u8> = 1..=16;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pack {
    pub format: u32,
    /// Stays the same across versions: lowercase letters, digits and dashes
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub author: String,
    /// One line for the card
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub tags: Vec<String>,
    /// The Macropad it is for (its bus address); every binding is on it
    pub macropad: u8,
    /// The apps it is for; none for a general pack that works everywhere
    #[serde(default)]
    pub apps: Vec<AppRef>,
    /// Layers its bindings use besides the base layer
    #[serde(default)]
    pub layers: Vec<String>,
    /// "macos" and/or "windows"; none means both
    #[serde(default)]
    pub platforms: Vec<String>,
    /// The workflow it is for within its app (or a general theme): packs of
    /// one app and theme on different Macropads show together
    #[serde(default)]
    pub theme: String,
    /// "draft" until it has been tried in the app and on the hardware
    #[serde(default)]
    pub status: String,
    /// What to do in the app first, one step each (e.g. shortcuts to assign)
    #[serde(default)]
    pub setup: Vec<String>,
    /// Where its shortcuts come from, for checking them
    #[serde(default)]
    pub links: Vec<String>,
    pub bindings: Vec<Binding>,
}

/// A pack without its bindings: what the marketplace lists. Reading only
/// this keeps a list of thousands of packs quick.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub macropad: u8,
    #[serde(default)]
    pub apps: Vec<AppRef>,
    #[serde(default)]
    pub platforms: Vec<String>,
    #[serde(default)]
    pub theme: String,
    #[serde(default)]
    pub status: String,
    /// How many bindings it has
    #[serde(default, rename = "bindings", serialize_with = "count", deserialize_with = "count_items")]
    pub count: usize,
}

fn count<S: serde::Serializer>(n: &usize, s: S) -> Result<S::Ok, S::Error> {
    s.serialize_u64(*n as u64)
}

fn count_items<'de, D: serde::Deserializer<'de>>(d: D) -> Result<usize, D::Error> {
    Ok(Vec::<serde::de::IgnoredAny>::deserialize(d)?.len())
}

const PLATFORMS: [&str; 2] = ["macos", "windows"];

fn runs_on(platforms: &[String], platform: &str) -> bool {
    platforms.is_empty() || platforms.iter().any(|p| p == platform)
}

/// The system this app is running on, as packs name it
pub fn this_platform() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else {
        "macos"
    }
}

/// A pack file as the marketplace lists it: the pack, or why it can't be used
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Listing {
    /// "bundled" with the app, or "imported" by the user
    pub origin: &'static str,
    pub file: String,
    pub pack: Option<Summary>,
    pub error: Option<String>,
}

/// Reads and checks a pack. Its bindings leave out `addr`: they are all on
/// the pack's Macropad.
pub fn parse(text: &str) -> Result<Pack, String> {
    let mut value: Value = serde_json::from_str(text).map_err(|e| format!("Not valid JSON: {e}"))?;
    let object = value.as_object_mut().ok_or("A pack is a JSON object")?;
    let format = object.get("format").and_then(Value::as_u64).ok_or("No \"format\" (it is 1)")?;
    if format != u64::from(FORMAT) {
        return Err(format!("Format {format} is not one this app reads (it reads {FORMAT})"));
    }
    let macropad = object
        .get("macropad")
        .and_then(Value::as_u64)
        .and_then(|n| u8::try_from(n).ok())
        .filter(|n| MACROPADS.contains(n))
        .ok_or("\"macropad\" must be a Macropad number, 1 to 16")?;
    let bindings = object
        .get_mut("bindings")
        .and_then(Value::as_array_mut)
        .ok_or("No \"bindings\" list")?;
    // Each binding on its own, so an error says which one
    let mut parsed = Vec::with_capacity(bindings.len());
    for (i, binding) in bindings.iter_mut().enumerate() {
        let what = binding_name(binding, i);
        let fields = binding.as_object_mut().ok_or_else(|| format!("{what} is not an object"))?;
        if fields.get("addr").is_some_and(|addr| addr.as_u64() != Some(u64::from(macropad))) {
            return Err(format!("{what} has an \"addr\": leave it out, every binding is on Macropad {macropad}"));
        }
        if fields.contains_key("pack") {
            return Err(format!("{what} has a \"pack\": the app sets that when it is installed"));
        }
        fields.insert("addr".into(), macropad.into());
        let binding: Binding = serde_json::from_value(binding.clone()).map_err(|e| format!("{what}: {e}"))?;
        parsed.push(binding);
    }
    object.insert("bindings".into(), Value::Array(Vec::new()));
    let mut pack: Pack = serde_json::from_value(value).map_err(|e| e.to_string())?;
    pack.bindings = parsed;
    check(&pack)?;
    Ok(pack)
}

fn binding_name(binding: &Value, index: usize) -> String {
    match binding.get("control").and_then(Value::as_u64) {
        Some(control) => format!("Binding {} (control {control})", index + 1),
        None => format!("Binding {}", index + 1),
    }
}

/// What the JSON shape can't say on its own
fn check(pack: &Pack) -> Result<(), String> {
    let id_ok = (2..=64).contains(&pack.id.len())
        && pack.id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        && !pack.id.starts_with('-');
    if !id_ok {
        return Err(format!("\"id\" \"{}\" must be 2–64 lowercase letters, digits and dashes", pack.id));
    }
    if pack.name.trim().is_empty() {
        return Err("\"name\" is empty".into());
    }
    if pack.version.trim().is_empty() {
        return Err("\"version\" is empty (e.g. \"1.0.0\")".into());
    }
    if let Some(other) = pack.platforms.iter().find(|p| !PLATFORMS.contains(&p.as_str())) {
        return Err(format!("\"platforms\" has \"{other}\": use \"macos\" and/or \"windows\""));
    }
    for app in &pack.apps {
        if app.name.trim().is_empty() || (app.mac.trim().is_empty() && app.win.trim().is_empty()) {
            return Err(format!(
                "Each app needs a \"name\" and a \"mac\" bundle ID or \"win\" program name (\"{}\")",
                app.name
            ));
        }
    }
    if pack.bindings.is_empty() {
        return Err("\"bindings\" is empty".into());
    }
    let mut seen = HashSet::new();
    for (i, b) in pack.bindings.iter().enumerate() {
        let what = format!("Binding {} (control {})", i + 1, b.control);
        if !seen.insert((b.control, b.layer.as_str())) {
            return Err(format!("{what} is the second one for that control{}", layer_note(&b.layer)));
        }
        if !b.layer.is_empty() && !pack.layers.contains(&b.layer) {
            return Err(format!("{what} is on layer \"{}\", which is not in \"layers\"", b.layer));
        }
        match b.kind {
            ControlKind::Key | ControlKind::Encoder => {
                if b.value.is_some() {
                    return Err(format!("{what}: a key or encoder has triggers, not a \"value\""));
                }
                if !b.triggers.iter().any(|t| !t.actions.is_empty()) {
                    return Err(format!("{what} does nothing: no trigger has actions"));
                }
            }
            ControlKind::Pot | ControlKind::Fader => {
                if b.value.is_none() {
                    return Err(format!("{what} does nothing: a pot or fader needs a \"value\""));
                }
                if !b.triggers.is_empty() {
                    return Err(format!("{what}: a pot or fader has a \"value\", not triggers"));
                }
            }
        }
    }
    Ok(())
}

fn layer_note(layer: &str) -> String {
    if layer.is_empty() {
        String::new()
    } else {
        format!(" on layer \"{layer}\"")
    }
}

/// Every pack file in the folders that is for `platform`, without its
/// bindings; an imported pack with the same id as a bundled one stands in for it
pub fn list(bundled: Option<&Path>, imported: &Path, platform: &str) -> Vec<Listing> {
    let mut listings = read_dir(imported, "imported", platform);
    let ids: HashSet<String> = listings.iter().filter_map(|l| l.pack.as_ref().map(|p| p.id.clone())).collect();
    if let Some(dir) = bundled {
        listings.extend(
            read_dir(dir, "bundled", platform)
                .into_iter()
                .filter(|l| l.pack.as_ref().is_none_or(|p| !ids.contains(&p.id))),
        );
    }
    listings.sort_by_key(|l| (l.pack.is_none(), l.pack.as_ref().map(|p| p.name.to_lowercase()), l.file.clone()));
    listings
}

fn json_files(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut files: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|ext| ext == "json"))
        .collect();
    files.sort();
    files
}

fn file_name(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

fn read_dir(dir: &Path, origin: &'static str, platform: &str) -> Vec<Listing> {
    json_files(dir)
        .into_iter()
        .filter_map(|path| {
            let file = file_name(&path);
            let result = fs::read_to_string(&path)
                .map_err(|e| e.to_string())
                .and_then(|text| serde_json::from_str::<Summary>(&text).map_err(|e| format!("Not a pack: {e}")));
            match result {
                Ok(summary) if !runs_on(&summary.platforms, platform) => None,
                Ok(summary) => Some(Listing { origin, file, pack: Some(summary), error: None }),
                Err(error) => Some(Listing { origin, file, pack: None, error: Some(error) }),
            }
        })
        .collect()
}

/// One listed pack in full, checked: `origin` and `file` as the list gave them
pub fn read(bundled: Option<&Path>, imported: &Path, origin: &str, file: &str) -> Result<Pack, String> {
    let dir = match origin {
        "imported" => imported,
        "bundled" => bundled.ok_or("The app has no bundled packs")?,
        _ => return Err(format!("No pack origin \"{origin}\"")),
    };
    if file.contains(['/', '\\']) || file.starts_with('.') || !file.ends_with(".json") {
        return Err("Not a pack file name".into());
    }
    let text = fs::read_to_string(dir.join(file)).map_err(|e| format!("Could not read {file}: {e}"))?;
    parse(&text).map_err(|e| format!("{file}: {e}"))
}

/// Checks a pack and keeps it in the imported folder, as `<id>.json`
pub fn import(text: &str, imported: &Path) -> Result<Pack, String> {
    let pack = parse(text)?;
    fs::create_dir_all(imported).map_err(|e| format!("Could not make the packs folder: {e}"))?;
    fs::write(imported.join(format!("{}.json", pack.id)), text).map_err(|e| format!("Could not save the pack: {e}"))?;
    Ok(pack)
}

/// Removes an imported pack's file (bundled ones stay)
pub fn forget(id: &str, imported: &Path) -> Result<(), String> {
    if !id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') {
        return Err("Not a pack id".into());
    }
    let path = imported.join(format!("{id}.json"));
    if path.is_file() {
        fs::remove_file(path).map_err(|e| format!("Could not remove the pack: {e}"))?;
    }
    Ok(())
}

/// The packs that ship with the app: the repository's while developing, the
/// bundled resources in a release
pub fn bundled_dir(resource_dir: Option<PathBuf>) -> Option<PathBuf> {
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/packs");
    let bundled = resource_dir.map(|dir| dir.join("packs")).filter(|dir| dir.is_dir());
    if cfg!(debug_assertions) && repo.is_dir() {
        Some(repo)
    } else {
        bundled.or_else(|| repo.is_dir().then_some(repo))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GOOD: &str = r#"{
        "format": 1, "id": "figma-essentials", "name": "Figma essentials", "version": "1.0.0",
        "macropad": 3, "apps": [{ "name": "Figma", "mac": "com.figma.Desktop", "win": "Figma.exe" }],
        "bindings": [
            { "control": 0, "kind": "key", "name": "Frame", "triggers": [{ "on": "press", "actions": [{ "type": "keys", "modifiers": [], "key": "f" }] }] },
            { "control": 12, "kind": "pot", "value": { "type": "volume" } }
        ]
    }"#;

    fn with(change: impl FnOnce(&mut Value)) -> String {
        let mut value: Value = serde_json::from_str(GOOD).unwrap();
        change(&mut value);
        value.to_string()
    }

    #[test]
    fn a_pack_reads_with_its_bindings_on_its_macropad() {
        let pack = parse(GOOD).unwrap();
        assert_eq!(pack.id, "figma-essentials");
        assert!(pack.bindings.iter().all(|b| b.addr == 3 && b.pack.is_empty()));
        assert_eq!(pack.bindings[0].triggers[0].actions.len(), 1);
    }

    #[test]
    fn mistakes_say_what_and_where() {
        let error = |change: fn(&mut Value)| parse(&with(change)).unwrap_err();
        assert!(error(|v| v["format"] = 2.into()).contains("Format 2"));
        assert!(error(|v| v["macropad"] = 0.into()).contains("1 to 16"));
        assert!(error(|v| v["id"] = "Figma Pack".into()).contains("lowercase"));
        assert!(error(|v| v["bindings"][0]["addr"] = 5.into()).contains("leave it out"));
        assert!(error(|v| v["bindings"][1]["control"] = 0.into()).contains("second one for that control"));
        assert!(error(|v| v["bindings"][0]["triggers"][0]["actions"][0]["type"] = "teleport".into())
            .starts_with("Binding 1 (control 0): unknown variant `teleport`"));
        assert!(error(|v| v["bindings"][0]["layer"] = "Fn".into()).contains("not in \"layers\""));
        assert!(error(|v| v["bindings"][1].as_object_mut().unwrap().remove("value").map(drop).unwrap()).contains("needs a \"value\""));
        assert!(error(|v| { v["apps"][0]["mac"] = "".into(); v["apps"][0]["win"] = "".into(); }).contains("bundle ID"));
    }

    #[test]
    fn imported_packs_stand_in_for_bundled_ones_and_broken_files_are_listed() {
        let root = std::env::temp_dir().join(format!("packs-{}", std::process::id()));
        let (bundled, imported) = (root.join("bundled"), root.join("imported"));
        fs::create_dir_all(&bundled).unwrap();
        fs::write(bundled.join("figma.json"), GOOD).unwrap();
        fs::write(bundled.join("broken.json"), "{").unwrap();
        fs::write(bundled.join("README.md"), "not a pack").unwrap();
        fs::write(bundled.join("windows.json"), with(|v| { v["id"] = "only-windows".into(); v["platforms"] = serde_json::json!(["windows"]); })).unwrap();
        let newer = with(|v| v["version"] = "1.1.0".into());
        import(&newer, &imported).unwrap();
        let listings = list(Some(&bundled), &imported, "macos");
        assert_eq!(listings.len(), 2, "the Windows-only pack is not listed on a Mac");
        let summary = listings[0].pack.as_ref().unwrap();
        assert_eq!((listings[0].origin, summary.version.as_str(), summary.count), ("imported", "1.1.0", 2));
        assert!(listings[1].error.as_ref().unwrap().starts_with("Not a pack"));
        assert_eq!(list(Some(&bundled), &imported, "windows").len(), 3);
        // Opened, a listed pack is read in full and checked
        let pack = read(Some(&bundled), &imported, "bundled", "figma.json").unwrap();
        assert_eq!(pack.bindings.len(), 2);
        assert!(read(Some(&bundled), &imported, "bundled", "../figma.json").is_err());
        assert!(read(Some(&bundled), &imported, "bundled", "broken.json").unwrap_err().starts_with("broken.json: Not valid JSON"));
        forget("figma-essentials", &imported).unwrap();
        assert_eq!(list(Some(&bundled), &imported, "macos")[0].origin, "bundled");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn platforms_are_named_as_packs_name_them() {
        assert!(parse(&with(|v| v["platforms"] = serde_json::json!(["linux"]))).unwrap_err().contains("\"macos\" and/or \"windows\""));
        assert!(parse(&with(|v| v["platforms"] = serde_json::json!(["macos", "windows"]))).is_ok());
    }

    /// Checks a folder of packs before they are added, and times the list:
    /// `PACKS_DIR=/path cargo test --release packs_in_dir -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn packs_in_dir() {
        let dir = PathBuf::from(std::env::var("PACKS_DIR").expect("set PACKS_DIR"));
        let empty = std::env::temp_dir().join("no-imported-packs");
        let start = std::time::Instant::now();
        let mac = list(Some(&dir), &empty, "macos");
        let listed = start.elapsed();
        let windows = list(Some(&dir), &empty, "windows");
        let start = std::time::Instant::now();
        let mut errors = Vec::new();
        for path in json_files(&dir) {
            if let Err(error) = fs::read_to_string(&path).map_err(|e| e.to_string()).and_then(|text| parse(&text)) {
                errors.push(format!("{}: {error}", file_name(&path)));
            }
        }
        println!(
            "{} files; listed {} for macOS in {listed:?}, {} for Windows; read in full in {:?}; {} with problems",
            json_files(&dir).len(), mac.len(), windows.len(), start.elapsed(), errors.len()
        );
        for error in errors.iter().take(20) {
            println!("  {error}");
        }
        assert!(errors.is_empty());
    }

    /// The packs in resources/packs must all read in full: run
    /// `cargo test bundled_packs_are_valid` after adding some
    #[test]
    fn bundled_packs_are_valid() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/packs");
        let mut seen = HashSet::new();
        let mut errors = Vec::new();
        for path in json_files(&dir) {
            let file = file_name(&path);
            match fs::read_to_string(&path).map_err(|e| e.to_string()).and_then(|text| parse(&text)) {
                Err(error) => errors.push(format!("{file}: {error}")),
                Ok(pack) => {
                    // One id per system: a Mac and a Windows variant may share it
                    let platforms = if pack.platforms.is_empty() { PLATFORMS.map(String::from).to_vec() } else { pack.platforms.clone() };
                    for platform in platforms {
                        if !seen.insert((pack.id.clone(), platform.clone())) {
                            errors.push(format!("{file}: id {} is used twice on {platform}", pack.id));
                        }
                    }
                }
            }
        }
        assert!(errors.is_empty(), "{} pack file(s) have problems:\n{}", errors.len(), errors.join("\n"));
    }
}
