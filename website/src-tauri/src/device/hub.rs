//! The running hub's bus, live: which modules are plugged in, from its CDC log
//! (firmware/pico/core/bus_monitor.c), and their controls, from its USB MIDI
//! port (firmware plan §11). Both are let go while a hub install runs, so the
//! installer can use the serial port.

use std::io::{ErrorKind, Read};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use midir::{Ignore, MidiInput, MidiInputConnection};
use serialport::{SerialPort, SerialPortType};

use super::parse::{parse_hub_line, parse_hub_midi, HubLine};
use super::pico::HUB_ID;
use super::Events;

/// Substring of the hub's MIDI port name (firmware/pico/config/usb_identity.h)
const MIDI_NAME: &str = "Modular Macropad Hub";
const LOG_BAUD: u32 = 115_200;
const READ_TIMEOUT: Duration = Duration::from_millis(100);
const IDLE_WAIT: Duration = Duration::from_millis(500);
const MIDI_RETRY: Duration = Duration::from_secs(1);
/// How long the last list of modules stands while the log is gone: a hub
/// that browns out and restarts is back with a new list within about 1.5 s
const LIST_HOLD: Duration = Duration::from_secs(3);
/// A log line is far shorter; anything longer is not a line
const LINE_MAX: usize = 512;

/// The hub's serial port: macOS lists it twice, and the call-out device is the
/// one to open
pub fn log_port() -> Option<String> {
    let mut names: Vec<_> = serialport::available_ports()
        .ok()?
        .into_iter()
        .filter(|port| matches!(&port.port_type, SerialPortType::UsbPort(usb) if (usb.vid, usb.pid) == HUB_ID))
        .map(|port| port.port_name)
        .collect();
    names.sort_by_key(|name| !name.contains("/cu."));
    names.into_iter().next()
}

fn open_log(name: &str) -> Option<Box<dyn SerialPort>> {
    let mut port = serialport::new(name, LOG_BAUD)
        .timeout(READ_TIMEOUT)
        .open()
        .ok()?;
    // The hub writes its log only while a terminal holds DTR
    port.write_data_terminal_ready(true).ok()?;
    Some(port)
}

fn connect_midi(events: &Events) -> Option<MidiInputConnection<()>> {
    let mut input = MidiInput::new("OpenMacropad").ok()?;
    input.ignore(Ignore::All);
    let port = input.ports().into_iter().find(|port| {
        input
            .port_name(port)
            .is_ok_and(|name| name.contains(MIDI_NAME))
    })?;
    let events = events.clone();
    input
        .connect(
            &port,
            "openmacropad-hub",
            move |_, message, _| {
                if let Some(report) = parse_hub_midi(message) {
                    events.hub_input(report);
                }
            },
            (),
        )
        .ok()
}

/// Modules on the bus, as the log has told them so far
#[derive(Default)]
struct Presence {
    present: [bool; 17],
    known: bool,
}

impl Presence {
    fn apply(&mut self, line: HubLine) {
        match line {
            HubLine::Module { addr, present } => self.present[addr as usize] = present,
            HubLine::Present(addrs) => {
                self.present = [false; 17];
                addrs
                    .into_iter()
                    .for_each(|addr| self.present[addr as usize] = true);
                self.known = true;
            }
        }
    }

    /// `None` until a summary line has listed every module
    fn modules(&self) -> Option<Vec<u8>> {
        self.known.then(|| {
            (1..=16)
                .filter(|&addr| self.present[addr as usize])
                .collect()
        })
    }
}

struct Link {
    log: Option<Box<dyn SerialPort>>,
    line: Vec<u8>,
    presence: Presence,
    midi: Option<MidiInputConnection<()>>,
    midi_tried: Option<Instant>,
    /// When the log went away while a list of modules stood
    lost_at: Option<Instant>,
    listed: bool,
}

impl Link {
    fn new() -> Self {
        Self {
            log: None,
            line: Vec::new(),
            presence: Presence::default(),
            midi: None,
            midi_tried: None,
            lost_at: None,
            listed: false,
        }
    }

    /// Lets go of the log and MIDI. The last list stands for LIST_HOLD, so
    /// a hub that restarts keeps its modules on screen.
    fn close(&mut self, events: &Events) {
        self.log = None;
        self.line.clear();
        self.presence = Presence::default();
        if self.midi.take().is_some() {
            events.hub_input_lost();
        }
        self.midi_tried = None;
        if self.listed && self.lost_at.is_none() {
            self.lost_at = Some(Instant::now());
        }
    }

    fn expire_list(&mut self, events: &Events) {
        if self.lost_at.is_some_and(|lost| lost.elapsed() >= LIST_HOLD) {
            self.lost_at = None;
            self.listed = false;
            events.hub_modules(None);
        }
    }

    /// Reads what the log has sent; false when the port failed
    fn read_log(&mut self, events: &Events) -> bool {
        let Some(port) = self.log.as_mut() else {
            return true;
        };
        let mut buffer = [0u8; 256];
        // Zero bytes without a timeout means the port went away
        let read = match port.read(&mut buffer) {
            Ok(0) => return false,
            Ok(read) => read,
            Err(err) if err.kind() == ErrorKind::TimedOut => return true,
            Err(_) => return false,
        };
        for &byte in &buffer[..read] {
            if byte != b'\n' {
                if self.line.len() < LINE_MAX {
                    self.line.push(byte);
                }
                continue;
            }
            if let Some(line) = parse_hub_line(&String::from_utf8_lossy(&self.line)) {
                self.presence.apply(line);
                // Until the first summary after (re)opening, the old list stands
                if let Some(modules) = self.presence.modules() {
                    self.lost_at = None;
                    self.listed = true;
                    events.hub_modules(Some(modules));
                }
            }
            self.line.clear();
        }
        true
    }
}

pub fn spawn(events: Events, installing: Arc<AtomicBool>) {
    thread::Builder::new()
        .name("hub".into())
        .spawn(move || {
            let mut link = Link::new();
            loop {
                link.expire_list(&events);
                if installing.load(Ordering::Relaxed) {
                    link.close(&events);
                    thread::sleep(IDLE_WAIT);
                    continue;
                }
                // While the log is open, a failed read is what notices an unplug
                if link.log.is_none() {
                    let Some(port) = log_port() else {
                        link.close(&events);
                        thread::sleep(IDLE_WAIT);
                        continue;
                    };
                    // Another terminal may hold the port; MIDI still works then
                    link.log = open_log(&port);
                }
                if link.midi.is_none()
                    && link
                        .midi_tried
                        .is_none_or(|tried| tried.elapsed() >= MIDI_RETRY)
                {
                    link.midi_tried = Some(Instant::now());
                    link.midi = connect_midi(&events);
                }
                if link.log.is_none() {
                    thread::sleep(IDLE_WAIT);
                } else if !link.read_log(&events) {
                    link.close(&events);
                }
            }
        })
        .expect("cannot start the hub worker");
}
