#![allow(dead_code)]
// Compile the project's actual config.rs, without linking the desktop app or
// loading/saving a user's configuration. AppInfo is its only external type.
mod context {
    pub struct AppInfo {
        pub id: String,
    }
}
#[path = "../../../website/src-tauri/src/macros/config.rs"]
mod config;
#[path = "../../../website/src-tauri/src/macros/marketplace.rs"]
mod marketplace;

fn difference(a: &serde_json::Value, b: &serde_json::Value, path: String) -> String {
    if let (Some(a), Some(b)) = (a.as_object(), b.as_object()) {
        for key in a.keys().chain(b.keys()) {
            if a.get(key) != b.get(key) {
                return difference(a.get(key).unwrap_or(&serde_json::Value::Null), b.get(key).unwrap_or(&serde_json::Value::Null), format!("{path}.{key}"));
            }
        }
    }
    if let (Some(a), Some(b)) = (a.as_array(), b.as_array()) {
        for (i, (a, b)) in a.iter().zip(b).enumerate() {
            if a != b { return difference(a, b, format!("{path}[{i}]")); }
        }
    }
    format!("{path}: input={a}, roundtrip={b}")
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    if std::env::args().any(|a| a == "--packs") {
        use std::io::BufRead;
        let mut count = 0;
        for line in std::io::stdin().lock().lines() {
            marketplace::parse(&line?).map_err(|e| format!("Pack {}: {e}", count + 1))?;
            count += 1;
        }
        if count == 0 { return Err("No packs were supplied".into()); }
        println!("{count} marketplace exports passed the actual Pack parser and semantic checks.");
        return Ok(());
    }
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
    let catalog: serde_json::Value = serde_json::from_slice(&std::fs::read(root.join("catalog.json"))?)?;
    let mut count = 0;
    for entry in catalog["profiles"].as_array().unwrap() {
        let path = root.join(entry["path"].as_str().unwrap());
        let package: serde_json::Value = serde_json::from_slice(&std::fs::read(&path)?)?;
        for (platform, value) in package["configs"].as_object().unwrap() {
            let parsed: config::Config = serde_json::from_value(value.clone())
                .map_err(|e| format!("{} ({platform}): {e}", path.display()))?;
            let serialized = serde_json::to_value(&parsed)?;
            if &serialized != value {
                return Err(format!("{} ({platform}): {}", path.display(), difference(value, &serialized, "$".into())).into());
            }
            count += 1;
        }
    }
    println!("{count} platform configurations passed the actual Rust Config deserializer and lossless round-trip.");
    Ok(())
}
