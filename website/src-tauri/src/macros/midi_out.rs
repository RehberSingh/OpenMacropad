//! MIDI that macros send: MIDI actions, pot and fader CCs, and on macOS the
//! controls without a macro passed through. macOS gets a virtual "OpenMacropad"
//! port that DAWs list like a device; Windows has no virtual ports of its own,
//! so it sends to a port the user picks (loopMIDI or similar).

use midir::{MidiOutput, MidiOutputConnection};

/// What other apps see the virtual port as
pub const PORT_NAME: &str = "OpenMacropad";

#[derive(Default)]
pub struct MidiOut {
    connection: Option<MidiOutputConnection>,
    /// The Windows port the connection is for
    connected_to: String,
}

impl MidiOut {
    /// `port` names the Windows output port; macOS ignores it
    pub fn send(&mut self, port: &str, message: &[u8]) -> Result<(), String> {
        if self.connection.is_none() || (cfg!(windows) && self.connected_to != port) {
            self.connection = Some(connect(port)?);
            self.connected_to = port.to_string();
        }
        let connection = self.connection.as_mut().unwrap();
        connection.send(message).map_err(|err| {
            self.connection = None;
            format!("MIDI out: {err}")
        })
    }
}

#[cfg(unix)]
fn connect(_port: &str) -> Result<MidiOutputConnection, String> {
    use midir::os::unix::VirtualOutput;
    MidiOutput::new(PORT_NAME)
        .map_err(|e| e.to_string())?
        .create_virtual(PORT_NAME)
        .map_err(|e| e.to_string())
}

#[cfg(not(unix))]
fn connect(port: &str) -> Result<MidiOutputConnection, String> {
    if port.is_empty() {
        return Err("Choose a MIDI output port in Macros > Settings (e.g. a loopMIDI port)".into());
    }
    let output = MidiOutput::new(PORT_NAME).map_err(|e| e.to_string())?;
    let found = output
        .ports()
        .into_iter()
        .find(|p| output.port_name(p).is_ok_and(|name| name == port))
        .ok_or_else(|| format!("MIDI port \"{port}\" is not there"))?;
    output
        .connect(&found, "openmacropad-out")
        .map_err(|e| e.to_string())
}

/// Output ports to pick from (Windows), leaving out the hub itself
pub fn ports() -> Vec<String> {
    let Ok(output) = MidiOutput::new(PORT_NAME) else {
        return Vec::new();
    };
    output
        .ports()
        .iter()
        .filter_map(|p| output.port_name(p).ok())
        .filter(|name| !name.contains("Modular Macropad Hub"))
        .collect()
}

pub fn message(kind: super::config::MidiKind, channel: u8, number: u8, value: u8) -> Vec<u8> {
    use super::config::MidiKind;
    let channel = channel.clamp(1, 16) - 1;
    match kind {
        MidiKind::Note if value == 0 => vec![0x80 | channel, number & 0x7F, 0],
        MidiKind::Note => vec![0x90 | channel, number & 0x7F, value & 0x7F],
        MidiKind::Cc => vec![0xB0 | channel, number & 0x7F, value & 0x7F],
        MidiKind::Program => vec![0xC0 | channel, number & 0x7F],
    }
}
