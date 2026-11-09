//! The Pico hub over USB: whether one is plugged in (BOOTSEL or running hub
//! firmware, with its version), and installing hub firmware by copying the
//! UF2 to the RPI-RP2 drive the RP2040 boot ROM mounts.

use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::ipc::Channel;

use super::images::Source;
use super::parse::{decode_bcd_version, is_rp2040_uf2};
use super::{Events, FlashError, FlashEvent};

/// RP2040 boot ROM, and the hub firmware's development VID:PID (ADR 0007)
const BOOTSEL_ID: (u16, u16) = (0x2E8A, 0x0003);
const HUB_ID: (u16, u16) = (0x1209, 0x0001);

const POLL_EVERY: Duration = Duration::from_millis(500);
const REBOOT_WAIT: Duration = Duration::from_secs(8);
const DRIVE_WAIT: Duration = Duration::from_secs(10);
const RETURN_WAIT: Duration = Duration::from_secs(15);
const COPY_CHUNK: usize = 32 * 1024;

#[derive(Debug, Clone, PartialEq)]
enum Pico {
    Bootsel,
    Running(String),
}

fn find() -> Option<Pico> {
    nusb::list_devices()
        .ok()?
        .find_map(|device| match (device.vendor_id(), device.product_id()) {
            BOOTSEL_ID => Some(Pico::Bootsel),
            HUB_ID => Some(Pico::Running(decode_bcd_version(device.device_version()))),
            _ => None,
        })
}

fn to_json(pico: &Option<Pico>) -> Value {
    match pico {
        None => Value::Null,
        Some(Pico::Bootsel) => json!({ "mode": "bootsel" }),
        Some(Pico::Running(version)) => json!({ "mode": "running", "version": version }),
    }
}

pub fn spawn(events: Events) {
    thread::Builder::new()
        .name("pico".into())
        .spawn(move || loop {
            events.pico(to_json(&find()));
            thread::sleep(POLL_EVERY);
        })
        .expect("cannot start the Pico worker");
}

fn wait_for(limit: Duration, mut done: impl FnMut() -> bool) -> bool {
    let until = Instant::now() + limit;
    while Instant::now() < until {
        if done() {
            return true;
        }
        thread::sleep(Duration::from_millis(200));
    }
    false
}

/// Opening the hub's serial port at 1200 baud asks it to restart into BOOTSEL
/// (the Arduino convention). Hub firmware that does not handle it ignores it.
fn touch_1200() {
    let Ok(ports) = serialport::available_ports() else {
        return;
    };
    let mut matching: Vec<_> = ports
        .into_iter()
        .filter(|port| matches!(&port.port_type, serialport::SerialPortType::UsbPort(usb) if (usb.vid, usb.pid) == HUB_ID))
        .map(|port| port.port_name)
        .collect();
    // macOS lists every port twice; the call-out device is the one to open
    matching.sort_by_key(|name| !name.contains("/cu."));
    if let Some(name) = matching.first() {
        if let Ok(port) = serialport::new(name.as_str(), 1200)
            .timeout(Duration::from_millis(200))
            .open()
        {
            thread::sleep(Duration::from_millis(100));
            drop(port);
        }
    }
}

/// Folders where an RPI-RP2 drive can be mounted on this OS
fn mount_roots() -> Vec<PathBuf> {
    let children = |dir: &Path| -> Vec<PathBuf> {
        std::fs::read_dir(dir)
            .map(|entries| entries.flatten().map(|e| e.path()).collect())
            .unwrap_or_default()
    };
    if cfg!(target_os = "macos") {
        children(Path::new("/Volumes"))
    } else if cfg!(windows) {
        ('D'..='Z')
            .map(|letter| PathBuf::from(format!("{letter}:\\")))
            .collect()
    } else {
        ["/media", "/run/media"]
            .iter()
            .flat_map(|base| {
                let base = Path::new(base);
                let mut found = children(base);
                found.extend(children(base).iter().flat_map(|user| children(user)));
                found
            })
            .collect()
    }
}

fn rp2_drive() -> Option<PathBuf> {
    mount_roots().into_iter().find(|root| {
        std::fs::read_to_string(root.join("INFO_UF2.TXT"))
            .is_ok_and(|info| info.contains("RPI-RP2"))
    })
}

fn copy_uf2(image: &Path, drive: &Path, report: &dyn Fn(f64, u64, u64)) -> Result<(), String> {
    let mut source =
        File::open(image).map_err(|err| format!("Write failed: cannot read the image: {err}"))?;
    let total = source.metadata().map(|meta| meta.len()).unwrap_or(0);
    let mut dest = File::create(drive.join("macropad_hub.uf2"))
        .map_err(|err| format!("Write failed: cannot write to {}: {err}", drive.display()))?;
    let mut buffer = vec![0u8; COPY_CHUNK];
    let mut done = 0u64;
    loop {
        let read = source
            .read(&mut buffer)
            .map_err(|err| format!("Write failed: {err}"))?;
        if read == 0 {
            break;
        }
        dest.write_all(&buffer[..read])
            .map_err(|err| format!("Write failed: {err}"))?;
        done += read as u64;
        report(done as f64 / total.max(1) as f64, done, total);
    }
    // The Pico restarts as the last block lands, so the drive may already be gone
    let _ = dest.sync_all();
    Ok(())
}

/// Installs the hub image: restart into BOOTSEL when needed, copy the UF2,
/// then wait for the hub to come back with the new version
pub fn install(
    firmware: Option<&Source>,
    progress: &Channel<FlashEvent>,
) -> Result<(), FlashError> {
    let log = |line: &str| {
        let _ = progress.send(FlashEvent::Log {
            line: line.to_string(),
        });
    };
    let report = |step: &'static str, fraction: f64, done: u64, total: u64| {
        let _ = progress.send(FlashEvent::Progress {
            step,
            fraction,
            done,
            total,
        });
    };
    let firmware = firmware.ok_or_else(|| {
        FlashError::new(
            "program",
            "No firmware: no bundled images and no repository",
        )
    })?;
    let image = firmware
        .hub_image(&log)
        .map_err(|err| FlashError::new("program", err))?;
    let mut head = vec![0u8; 512];
    File::open(&image.path)
        .and_then(|mut file| file.read_exact(&mut head))
        .map_err(|err| FlashError::new("program", format!("Bad image: {err}")))?;
    if !is_rp2040_uf2(&head) {
        return Err(FlashError::new("program", "Bad image: not an RP2040 UF2"));
    }

    match find() {
        None => return Err(FlashError::new("reboot", "No Pico: plug the hub in")),
        Some(Pico::Running(version)) => {
            log(&format!(
                "Hub v{version} running; asking it to restart into BOOTSEL"
            ));
            report("reboot", 0.0, 0, 0);
            touch_1200();
            if !wait_for(REBOOT_WAIT, || find() == Some(Pico::Bootsel)) {
                return Err(FlashError::new(
                    "reboot",
                    "Restart failed: hold BOOTSEL while plugging the Pico in, then install again",
                ));
            }
            report("reboot", 1.0, 0, 0);
        }
        Some(Pico::Bootsel) => {}
    }

    let mut drive = None;
    wait_for(DRIVE_WAIT, || {
        drive = rp2_drive();
        drive.is_some()
    });
    let drive = drive.ok_or_else(|| {
        FlashError::new("program", "Write failed: the RPI-RP2 drive did not appear")
    })?;
    log(&format!(
        "Copying {} to {}",
        image.path.display(),
        drive.display()
    ));
    report("program", 0.0, 0, image.size);
    copy_uf2(&image.path, &drive, &|fraction, done, total| {
        report("program", fraction, done, total)
    })
    .map_err(|err| FlashError::new("program", err))?;

    report("verify", 0.0, 0, 0);
    let mut seen = None;
    wait_for(RETURN_WAIT, || {
        seen = find();
        matches!(seen, Some(Pico::Running(_)))
    });
    match seen {
        Some(Pico::Running(version)) if version == image.version => {
            report("verify", 1.0, 0, 0);
            report("reset", 1.0, 0, 0);
            log(&format!("Hub v{version} running"));
            Ok(())
        }
        Some(Pico::Running(version)) => Err(FlashError::new(
            "verify",
            format!(
                "Verify failed: the hub reports v{version}, expected v{}",
                image.version
            ),
        )),
        _ => Err(FlashError::new(
            "verify",
            "Verify failed: the hub did not come back",
        )),
    }
}
