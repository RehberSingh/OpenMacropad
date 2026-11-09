//! ST-Link worker: finds the probe, identifies the STM32 on it, reads its DIP
//! switch and polls its LiveState record. probe-rs sessions block, so one
//! thread owns the probe and takes commands over a channel.

use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::thread;
use std::time::{Duration, Instant};

use probe_rs::probe::list::Lister;
use probe_rs::probe::DebugProbeInfo;
use probe_rs::{Core, MemoryInterface, Permissions, Session};
use serde_json::{json, Value};

use super::images::{Source, MODULE_PRESETS};
use super::parse::{self, chip_name, decode_dip, parse_live_state};
use super::Events;

/// probe-rs target the module is attached as (firmware plan §4.1)
pub const TARGET: &str = "STM32G030C8";
/// RM0454 addresses
const DBGMCU_IDCODE: u64 = 0x4001_5800;
const FLASH_SIZE: u64 = 0x1FFF_75E0;
const UID_BASE: u64 = 0x1FFF_7590;
pub const FLASH_BASE: u64 = 0x0800_0000;
const RCC_IOPENR: u64 = 0x4002_1034;
const RCC_IOPENR_GPIOBEN: u32 = 1 << 1;
const GPIOB_MODER: u64 = 0x5000_0400;
const GPIOB_PUPDR: u64 = 0x5000_040C;
const GPIOB_IDR: u64 = 0x5000_0410;
/// DIP switch pins, PB9..PB6 (firmware/stm32/config/board_pins.c)
const DIP_PINS: [u32; 4] = [9, 8, 7, 6];
const G030_DEV_ID: u32 = 0x466;

const LIST_EVERY: Duration = Duration::from_millis(400);
const RETRY_ATTACH_EVERY: Duration = Duration::from_millis(1200);
const LIVE_EVERY: Duration = Duration::from_millis(16);
const SLOW_CHECK_EVERY: Duration = Duration::from_millis(1000);
const IDLE_TICK: Duration = Duration::from_millis(100);

#[derive(Debug, Clone, PartialEq)]
enum OnChip {
    Blank,
    Unknown,
    /// Firmware that publishes LiveState, with its preset number
    Module(u8),
}

#[derive(Debug, Clone, PartialEq)]
struct Target {
    chip_id: u32,
    flash_kb: u32,
    uid: String,
    dip: Option<u8>,
    on_chip: OnChip,
    live: bool,
}

impl Target {
    fn to_json(&self) -> Value {
        let on_chip = match self.on_chip {
            OnChip::Blank => json!("blank"),
            OnChip::Unknown => json!("unknown"),
            OnChip::Module(number) => match MODULE_PRESETS.get(number.wrapping_sub(1) as usize) {
                Some(preset) => json!({ "preset": preset, "version": null }),
                None => json!("unknown"),
            },
        };
        json!({
            "chipId": self.chip_id,
            "chipName": chip_name(self.chip_id),
            "flashKb": self.flash_kb,
            "uid": self.uid,
            "dip": self.dip,
            "onChip": on_chip,
            "liveState": self.live,
        })
    }
}

struct Attached {
    probe_id: String,
    session: Session,
    target: Target,
    last_seq: Option<u16>,
}

pub(super) enum Cmd {}

pub struct Handle {
    #[allow(dead_code)]
    tx: Sender<Cmd>,
}

fn probe_id(info: &DebugProbeInfo) -> String {
    format!("{:04x}:{:04x}:{}", info.vendor_id, info.product_id, info.serial_number.as_deref().unwrap_or(""))
}

fn read_u32(core: &mut Core, address: u64) -> Option<u32> {
    core.read_word_32(address).ok()
}

/// Reads the DIP switch. When the firmware has already set PB6-PB9 up as
/// pulled-up inputs this only reads GPIOB. Otherwise (a blank chip) it halts
/// the core, sets the pins up, reads them, puts every register back and lets
/// the core run again; `invasive` allows that.
fn read_dip(core: &mut Core, invasive: bool) -> Option<u8> {
    let iopenr = read_u32(core, RCC_IOPENR)?;
    let moder = read_u32(core, GPIOB_MODER)?;
    let pupdr = read_u32(core, GPIOB_PUPDR)?;
    let mask: u32 = DIP_PINS.iter().map(|pin| 3 << (pin * 2)).sum();
    let pull_ups: u32 = DIP_PINS.iter().map(|pin| 1 << (pin * 2)).sum();
    let ready = iopenr & RCC_IOPENR_GPIOBEN != 0 && moder & mask == 0 && pupdr & mask == pull_ups;
    if ready {
        return read_u32(core, GPIOB_IDR).map(decode_dip);
    }
    if !invasive {
        return None;
    }
    let was_running = !core.core_halted().ok()?;
    if was_running {
        core.halt(Duration::from_millis(100)).ok()?;
    }
    let mut configure = || -> Option<u8> {
        core.write_word_32(RCC_IOPENR, iopenr | RCC_IOPENR_GPIOBEN).ok()?;
        core.write_word_32(GPIOB_PUPDR, (pupdr & !mask) | pull_ups).ok()?;
        core.write_word_32(GPIOB_MODER, moder & !mask).ok()?;
        thread::sleep(Duration::from_millis(2));
        let idr = read_u32(core, GPIOB_IDR);
        core.write_word_32(GPIOB_MODER, moder).ok()?;
        core.write_word_32(GPIOB_PUPDR, pupdr).ok()?;
        core.write_word_32(RCC_IOPENR, iopenr).ok()?;
        idr.map(decode_dip)
    };
    let dip = configure();
    if was_running {
        let _ = core.run();
    }
    dip
}

fn read_live(core: &mut Core) -> Option<parse::LiveState> {
    let mut bytes = [0u8; parse::LIVE_STATE_LEN];
    core.read(parse::LIVE_STATE_ADDR, &mut bytes).ok()?;
    let state = parse_live_state(&bytes)?;
    // Sequence lock: the record is only good if seq did not move meanwhile
    let again = read_u32(core, parse::LIVE_STATE_ADDR + 4)? >> 16;
    (again as u16 == state.seq).then_some(state)
}

fn identify(session: &mut Session) -> Result<Target, String> {
    let mut core = session.core(0).map_err(|err| err.to_string())?;
    let chip_id = read_u32(&mut core, DBGMCU_IDCODE).map(|id| id & 0xFFF).unwrap_or(0);
    if chip_id != G030_DEV_ID {
        return Ok(Target { chip_id, flash_kb: 0, uid: String::new(), dip: None, on_chip: OnChip::Unknown, live: false });
    }
    let flash_kb = read_u32(&mut core, FLASH_SIZE).map(|value| value & 0xFFFF).unwrap_or(0);
    let uid = (0..3)
        .rev()
        .filter_map(|i| read_u32(&mut core, UID_BASE + i * 4))
        .map(|word| format!("{word:08X}"))
        .collect::<String>();
    let blank = read_u32(&mut core, FLASH_BASE) == Some(0xFFFF_FFFF);
    let live = if blank { None } else { read_live(&mut core) };
    let on_chip = match (&live, blank) {
        (_, true) => OnChip::Blank,
        (Some(state), _) => OnChip::Module(state.preset),
        _ => OnChip::Unknown,
    };
    let dip = read_dip(&mut core, true);
    Ok(Target { chip_id, flash_kb, uid, dip, on_chip, live: live.is_some() })
}

struct Worker {
    events: Events,
    #[allow(dead_code)]
    firmware: Option<Source>,
    lister: Lister,
    attached: Option<Attached>,
    probes: Vec<DebugProbeInfo>,
    next_list: Instant,
    next_attach: Instant,
    next_slow: Instant,
}

impl Worker {
    fn run(mut self, rx: Receiver<Cmd>) {
        loop {
            let wait = if self.attached.as_ref().is_some_and(|a| a.target.live) { LIVE_EVERY } else { IDLE_TICK };
            match rx.recv_timeout(wait) {
                Ok(command) => match command {},
                Err(RecvTimeoutError::Timeout) => self.tick(),
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    }

    fn tick(&mut self) {
        let now = Instant::now();
        if now >= self.next_list {
            self.next_list = now + LIST_EVERY;
            self.refresh_probes();
        }
        if self.attached.as_ref().is_some_and(|a| a.target.live) {
            self.poll_live();
        }
        if self.attached.is_some() && now >= self.next_slow {
            self.next_slow = now + SLOW_CHECK_EVERY;
            self.slow_check();
        }
    }

    fn refresh_probes(&mut self) {
        let probes = self.lister.list_all();
        let changed = probes.len() != self.probes.len()
            || probes.iter().zip(&self.probes).any(|(a, b)| probe_id(a) != probe_id(b));
        self.probes = probes;
        if self.probes.len() != 1 {
            // None, or more than one: never guess which probe to use
            self.attached = None;
        } else {
            let id = probe_id(&self.probes[0]);
            if self.attached.as_ref().is_some_and(|a| a.probe_id != id) {
                self.attached = None;
            }
            if self.attached.is_none() && (changed || Instant::now() >= self.next_attach) {
                self.next_attach = Instant::now() + RETRY_ATTACH_EVERY;
                self.attach(id);
            }
        }
        self.publish();
    }

    fn attach(&mut self, probe_id: String) {
        let Ok(probe) = self.probes[0].open() else { return };
        let Ok(mut session) = probe.attach(TARGET, Permissions::default()) else { return };
        if let Ok(target) = identify(&mut session) {
            self.attached = Some(Attached { probe_id, session, target, last_seq: None });
        }
    }

    /// Board still there, DIP changed, firmware published LiveState since
    fn slow_check(&mut self) {
        let Some(attached) = self.attached.as_mut() else { return };
        // Some(true): publish, Some(false): nothing new, None: the board is gone
        let outcome = (|| {
            let mut core = attached.session.core(0).ok()?;
            read_u32(&mut core, DBGMCU_IDCODE)?;
            if attached.target.chip_id != G030_DEV_ID {
                return Some(false);
            }
            let mut target = attached.target.clone();
            target.dip = read_dip(&mut core, false).or(target.dip);
            if let Some(state) = read_live(&mut core) {
                target.live = true;
                target.on_chip = OnChip::Module(state.preset);
            }
            drop(core);
            let changed = target != attached.target;
            attached.target = target;
            Some(changed)
        })();
        match outcome {
            Some(false) => {}
            Some(true) => self.publish(),
            None => {
                self.attached = None;
                self.publish();
            }
        }
    }

    fn poll_live(&mut self) {
        let Some(attached) = self.attached.as_mut() else { return };
        let Ok(mut core) = attached.session.core(0) else { return };
        let Some(state) = read_live(&mut core) else { return };
        if attached.last_seq != Some(state.seq) {
            attached.last_seq = Some(state.seq);
            self.events.live(state);
        }
    }

    fn publish(&self) {
        let probes = self
            .probes
            .iter()
            .map(|info| {
                let id = probe_id(info);
                let target = self
                    .attached
                    .as_ref()
                    .filter(|a| a.probe_id == id && self.probes.len() == 1)
                    .map(|a| a.target.to_json())
                    .unwrap_or(Value::Null);
                json!({ "id": id, "serial": info.serial_number, "name": info.identifier, "target": target })
            })
            .collect::<Vec<_>>();
        self.events.probes(Value::Array(probes));
    }
}

pub fn spawn(events: Events, firmware: Option<Source>) -> Handle {
    let (tx, rx) = mpsc::channel();
    // The lister is not Send, so the worker is built on its own thread
    thread::Builder::new()
        .name("stlink".into())
        .spawn(move || {
            let now = Instant::now();
            let worker = Worker {
                events,
                firmware,
                lister: Lister::new(),
                attached: None,
                probes: Vec::new(),
                next_list: now,
                next_attach: now,
                next_slow: now,
            };
            worker.run(rx);
        })
        .expect("cannot start the ST-Link worker");
    Handle { tx }
}
