//! Pure decoding of what the hardware reports. No I/O, so it is unit-tested.

/// STM32G030 RAM record the module firmware keeps for live input (ADR 0008).
pub const LIVE_STATE_ADDR: u64 = 0x2000_0000;
pub const LIVE_STATE_LEN: usize = 32;
const LIVE_MAGIC: u32 = 0x4556_494C; // bytes "LIVE"
const LIVE_VERSION: u8 = 1;

/// UF2 block magic numbers and the RP2040 family ID (UF2 spec).
const UF2_MAGIC_START0: u32 = 0x0A32_4655;
const UF2_MAGIC_START1: u32 = 0x9E5D_5157;
const UF2_FLAG_FAMILY: u32 = 0x0000_2000;
pub const RP2040_FAMILY: u32 = 0xE48B_FF56;

/// Debounced controls of a module, as the firmware last published them.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveState {
    pub preset: u8,
    pub seq: u16,
    /// Bit n: control ID n pressed (keys and encoder pushes).
    pub pressed: u16,
    pub analog_valid: bool,
    pub encoder_valid: bool,
    /// i-th pot or fader in control-ID order, 0-127; 0xFF when not wired.
    pub analog: [u8; 8],
    /// i-th encoder in control-ID order, running detent count.
    pub encoder: [i16; 4],
}

fn u16_at(bytes: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([bytes[offset], bytes[offset + 1]])
}

fn u32_at(bytes: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes([
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
    ])
}

/// Decodes the 32-byte record. `None` when there is no valid record, or it was
/// caught mid-update (odd sequence number).
pub fn parse_live_state(bytes: &[u8]) -> Option<LiveState> {
    if bytes.len() < LIVE_STATE_LEN || u32_at(bytes, 0) != LIVE_MAGIC || bytes[4] != LIVE_VERSION {
        return None;
    }
    let seq = u16_at(bytes, 6);
    if seq % 2 == 1 {
        return None;
    }
    let flags = bytes[10];
    let mut analog = [0u8; 8];
    analog.copy_from_slice(&bytes[12..20]);
    let mut encoder = [0i16; 4];
    for (i, value) in encoder.iter_mut().enumerate() {
        *value = u16_at(bytes, 20 + i * 2) as i16;
    }
    Some(LiveState {
        preset: bytes[5],
        seq,
        pressed: u16_at(bytes, 8),
        analog_valid: flags & 0x01 != 0,
        encoder_valid: flags & 0x02 != 0,
        analog,
        encoder,
    })
}

/// DIP switch value from GPIOB's input register. DIP bits 0-3 (switches 1-4)
/// sit on PB6, PB7, PB8 and PB9, active-low (firmware/stm32/config/board_pins.c, dip.c).
pub fn decode_dip(gpiob_idr: u32) -> u8 {
    let levels = [6, 7, 8, 9]
        .iter()
        .enumerate()
        .fold(0u8, |acc, (bit, pin)| {
            acc | ((((gpiob_idr >> pin) & 1) as u8) << bit)
        });
    !levels & 0x0F
}

/// Hub firmware version from its USB bcdDevice, encoded 0xMMmp
/// (firmware/pico/config/usb_identity.h).
pub fn decode_bcd_version(bcd: u16) -> String {
    let major = ((bcd >> 12) & 0xF) * 10 + ((bcd >> 8) & 0xF);
    format!("{}.{}.{}", major, (bcd >> 4) & 0xF, bcd & 0xF)
}

/// Whether a UF2 file starts with a valid block targeting the RP2040.
pub fn is_rp2040_uf2(first_block: &[u8]) -> bool {
    first_block.len() >= 512
        && u32_at(first_block, 0) == UF2_MAGIC_START0
        && u32_at(first_block, 4) == UF2_MAGIC_START1
        && u32_at(first_block, 8) & UF2_FLAG_FAMILY != 0
        && u32_at(first_block, 28) == RP2040_FAMILY
}

/// Name for an STM32 DBGMCU DEV_ID, where we know it.
pub fn chip_name(dev_id: u32) -> Option<&'static str> {
    Some(match dev_id {
        0x466 => "STM32G030",
        0x460 => "STM32G07x",
        0x467 => "STM32G0Bx",
        0x456 => "STM32G05x",
        0x468 => "STM32G43x",
        0x469 => "STM32G47x",
        0x413 => "STM32F40x",
        0x410 => "STM32F10x",
        _ => return None,
    })
}

/// Splits digits from text so "15_2" sorts after "9_1".
pub fn natural_key(text: &str) -> Vec<(u64, String)> {
    let mut key = Vec::new();
    let mut digits = String::new();
    let mut letters = String::new();
    for ch in text.chars() {
        if ch.is_ascii_digit() {
            if !letters.is_empty() {
                key.push((0, std::mem::take(&mut letters)));
            }
            digits.push(ch);
        } else {
            if !digits.is_empty() {
                key.push((digits.parse().unwrap_or(0), String::new()));
                digits.clear();
            }
            letters.push(ch);
        }
    }
    if !digits.is_empty() {
        key.push((digits.parse().unwrap_or(0), String::new()));
    }
    if !letters.is_empty() {
        key.push((0, letters));
    }
    key
}

/// What one hub log line says about the modules on the bus
/// (firmware/pico/core/bus_monitor.c): a module came or went, or the
/// once-a-second summary listing every module present.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HubLine {
    Module { addr: u8, present: bool },
    Present(Vec<u8>),
}

pub fn parse_hub_line(line: &str) -> Option<HubLine> {
    let rest = line.trim().strip_prefix("bus: ")?;
    if let Some(module) = rest.strip_prefix("module ") {
        let (addr, state) = module.split_once(' ')?;
        let present = match state {
            "present" => true,
            "absent" => false,
            _ => return None,
        };
        return Some(HubLine::Module {
            addr: hub_addr(addr)?,
            present,
        });
    }
    let list = rest.split_once("present [")?.1.split_once(']')?.0;
    let addrs = list
        .split(',')
        .filter(|addr| !addr.is_empty())
        .map(hub_addr)
        .collect::<Option<Vec<_>>>()?;
    Some(HubLine::Present(addrs))
}

/// Bus address 1-16 (firmware/shared/protocol/protocol.h)
fn hub_addr(text: &str) -> Option<u8> {
    text.trim()
        .parse()
        .ok()
        .filter(|addr| (1..=16).contains(addr))
}

/// Note for control ID 0 (firmware/pico/config/midi_config.h)
pub const MIDI_BASE_NOTE: u8 = 36;

/// One control report as the hub sends it over MIDI (firmware plan §11):
/// channel = address - 1; keys and pushes are notes from MIDI_BASE_NOTE,
/// pots, faders and encoders are CCs numbered by control ID.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HubInput {
    pub addr: u8,
    pub control_id: u8,
    /// "note": value 1 pressed / 0 released; "cc": the raw CC value
    pub kind: &'static str,
    pub value: u8,
}

pub fn parse_hub_midi(message: &[u8]) -> Option<HubInput> {
    let [status, data1, data2] = *message else {
        return None;
    };
    let addr = (status & 0x0F) + 1;
    let (kind, control_id, value) = match status & 0xF0 {
        0x80 => ("note", data1.checked_sub(MIDI_BASE_NOTE)?, 0),
        0x90 => (
            "note",
            data1.checked_sub(MIDI_BASE_NOTE)?,
            u8::from(data2 > 0),
        ),
        0xB0 => ("cc", data1, data2),
        _ => return None,
    };
    (control_id < 16).then_some(HubInput {
        addr,
        control_id,
        kind,
        value,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(seq: u16, pressed: u16, flags: u8) -> [u8; 32] {
        let mut bytes = [0u8; 32];
        bytes[0..4].copy_from_slice(&LIVE_MAGIC.to_le_bytes());
        bytes[4] = 1;
        bytes[5] = 2;
        bytes[6..8].copy_from_slice(&seq.to_le_bytes());
        bytes[8..10].copy_from_slice(&pressed.to_le_bytes());
        bytes[10] = flags;
        bytes[12..20].copy_from_slice(&[10, 20, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]);
        bytes[20..22].copy_from_slice(&(-3i16).to_le_bytes());
        bytes
    }

    #[test]
    fn live_state_round_trip() {
        let state = parse_live_state(&record(4, 0b1000_0000_0000_0101, 0x03)).unwrap();
        assert_eq!(state.preset, 2);
        assert_eq!(state.seq, 4);
        assert_eq!(state.pressed, 0b1000_0000_0000_0101);
        assert!(state.analog_valid && state.encoder_valid);
        assert_eq!(state.analog[..2], [10, 20]);
        assert_eq!(state.encoder[0], -3);
    }

    #[test]
    fn live_state_rejects_bad_records() {
        assert!(
            parse_live_state(&record(5, 0, 0)).is_none(),
            "odd seq is mid-update"
        );
        let mut wrong_magic = record(2, 0, 0);
        wrong_magic[0] = 0;
        assert!(parse_live_state(&wrong_magic).is_none());
        let mut wrong_version = record(2, 0, 0);
        wrong_version[4] = 2;
        assert!(parse_live_state(&wrong_version).is_none());
        assert!(parse_live_state(&[0u8; 8]).is_none());
    }

    #[test]
    fn dip_is_active_low_on_pb6_to_pb9() {
        // All pulled up (off): 0
        assert_eq!(decode_dip(0b11_1100_0000), 0);
        // Switch 1 (PB6) on: 1
        assert_eq!(decode_dip(0b11_1000_0000), 1);
        // Switch 2 (PB7) on: 2
        assert_eq!(decode_dip(0b11_0100_0000), 2);
        // Switch 4 (PB9) on: 8; other pins are ignored
        assert_eq!(decode_dip(0b01_1100_0000 | 0xFFFF_0000), 8);
        // All on: 15
        assert_eq!(decode_dip(0), 15);
    }

    #[test]
    fn bcd_versions() {
        assert_eq!(decode_bcd_version(0x0010), "0.1.0");
        assert_eq!(decode_bcd_version(0x0009), "0.0.9");
        assert_eq!(decode_bcd_version(0x1234), "12.3.4");
    }

    #[test]
    fn uf2_family_check() {
        let mut block = [0u8; 512];
        block[0..4].copy_from_slice(&UF2_MAGIC_START0.to_le_bytes());
        block[4..8].copy_from_slice(&UF2_MAGIC_START1.to_le_bytes());
        block[8..12].copy_from_slice(&UF2_FLAG_FAMILY.to_le_bytes());
        block[28..32].copy_from_slice(&RP2040_FAMILY.to_le_bytes());
        assert!(is_rp2040_uf2(&block));
        block[28] ^= 1;
        assert!(!is_rp2040_uf2(&block));
        assert!(!is_rp2040_uf2(&block[..100]));
    }

    #[test]
    fn natural_sort() {
        let mut dirs = vec!["13_2_Rel1", "15_2_Rel1", "9_1_Rel1"];
        dirs.sort_by_key(|d| natural_key(d));
        assert_eq!(dirs, ["9_1_Rel1", "13_2_Rel1", "15_2_Rel1"]);
    }

    #[test]
    fn hub_presence_lines() {
        assert_eq!(
            parse_hub_line("bus: module 5 present\r"),
            Some(HubLine::Module {
                addr: 5,
                present: true
            })
        );
        assert_eq!(
            parse_hub_line("bus: module 16 absent"),
            Some(HubLine::Module {
                addr: 16,
                present: false
            })
        );
        assert_eq!(
            parse_hub_line("bus: sweeps/s 412, last sweep 2410 us, present [5,6], uart ovr 0 fe 0 brk 0 ring 0 rx 9 echo 4"),
            Some(HubLine::Present(vec![5, 6]))
        );
        assert_eq!(
            parse_hub_line("bus: sweeps/s 60, last sweep 16000 us, present [], uart ovr 0"),
            Some(HubLine::Present(vec![]))
        );
        assert_eq!(parse_hub_line("bus: module 17 present"), None);
        assert_eq!(parse_hub_line("bus: module 0 present"), None);
        assert_eq!(
            parse_hub_line("bus: addr 5 ok 10 timeout 0 crc 0 bad 0"),
            None
        );
        assert_eq!(parse_hub_line("hub v0.1.0 up 12s"), None);
    }

    #[test]
    fn hub_midi_messages() {
        let input = |addr, control_id, kind, value| HubInput {
            addr,
            control_id,
            kind,
            value,
        };
        assert_eq!(
            parse_hub_midi(&[0x94, 36, 100]),
            Some(input(5, 0, "note", 1))
        );
        assert_eq!(parse_hub_midi(&[0x94, 39, 0]), Some(input(5, 3, "note", 0)));
        assert_eq!(
            parse_hub_midi(&[0x80, 51, 0]),
            Some(input(1, 15, "note", 0))
        );
        assert_eq!(parse_hub_midi(&[0xBF, 6, 65]), Some(input(16, 6, "cc", 65)));
        assert_eq!(parse_hub_midi(&[0x90, 35, 100]), None);
        assert_eq!(parse_hub_midi(&[0x90, 52, 100]), None);
        assert_eq!(parse_hub_midi(&[0xE0, 0, 64]), None);
        assert_eq!(parse_hub_midi(&[0xF8]), None);
    }
}
