//! Turns the hub's control reports into the triggers they fire. Pure state:
//! the caller passes the time and how to find a control's binding, and gets
//! back what to run. Timed triggers (hold, the wait for a second tap) come
//! due in `tick`; `next_deadline` says when to call it.
//!
//! A press resolves its binding once, so its release, hold and taps stay
//! with the profile and layer that were active when it went down.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use super::config::{Binding, Config, ControlKind, ControlRef, Profile, TriggerOn, ValueTarget};
use crate::device::HubInput;

/// Relative encoder CCs are binary offset (firmware/pico/config/midi_config.h)
const ENC_CENTER: i32 = 64;
/// Detents closer together than this count as a fast turn
const ACCEL_FAST: Duration = Duration::from_millis(25);
const ACCEL_MEDIUM: Duration = Duration::from_millis(60);

/// A binding inside the config snapshot it was found in
#[derive(Clone)]
pub struct BindingAt {
    pub config: Arc<Config>,
    pub profile: usize,
    pub binding: usize,
}

impl BindingAt {
    pub fn profile(&self) -> &Profile {
        &self.config.profiles[self.profile]
    }

    pub fn binding(&self) -> &Binding {
        &self.profile().bindings[self.binding]
    }

    fn has(&self, on: TriggerOn) -> bool {
        self.binding().triggers.iter().any(|t| t.on == on)
    }

    fn triggers(&self, on: TriggerOn) -> impl Iterator<Item = usize> + '_ {
        self.binding()
            .triggers
            .iter()
            .enumerate()
            .filter(move |(_, t)| t.on == on)
            .map(|(i, _)| i)
    }
}

/// Something to run
pub enum Fire {
    Trigger {
        at: BindingAt,
        trigger: usize,
        /// Encoder steps
        times: u32,
        /// True while the control that fired it is held down
        held: Arc<AtomicBool>,
    },
    /// A pot or fader moved; `value` is 0–127 after any inversion
    Value { at: BindingAt, value: u8 },
    /// A pot or fader entered a zone
    Zone { at: BindingAt, zone: usize },
    /// No binding: the report as it came
    Unbound(HubInput),
}

#[derive(Default)]
struct KeyState {
    down: bool,
    at: Option<BindingAt>,
    held: Arc<AtomicBool>,
    hold_deadline: Option<Instant>,
    hold_fired: bool,
    /// Used up by a combo or a turn while pushed: no tap, hold or release
    consumed: bool,
    tap_deadline: Option<Instant>,
    tap_at: Option<BindingAt>,
}

#[derive(Default)]
pub struct Engine {
    keys: HashMap<(u8, u8), KeyState>,
    last_turn: HashMap<(u8, u8), Instant>,
    zones: HashMap<(u8, u8), usize>,
}

impl Engine {
    /// One report from the hub. `resolve` finds the binding in force now.
    pub fn input(
        &mut self,
        input: HubInput,
        now: Instant,
        resolve: &dyn Fn(u8, u8) -> Option<BindingAt>,
    ) -> Vec<Fire> {
        let mut fires = Vec::new();
        let key = (input.addr, input.control_id);
        if input.kind == "note" {
            if input.value != 0 {
                self.press(key, input, now, resolve, &mut fires);
            } else {
                self.release(key, input, now, &mut fires);
            }
            return fires;
        }
        let Some(at) = resolve(input.addr, input.control_id) else {
            fires.push(Fire::Unbound(input));
            return fires;
        };
        match at.binding().kind {
            ControlKind::Encoder => self.turn(key, input.value, now, at, &mut fires),
            ControlKind::Pot | ControlKind::Fader => self.slide(key, input.value, at, &mut fires),
            // A CC on a control bound as a key: the binding is for another module type
            ControlKind::Key => fires.push(Fire::Unbound(input)),
        }
        fires
    }

    fn press(
        &mut self,
        key: (u8, u8),
        input: HubInput,
        now: Instant,
        resolve: &dyn Fn(u8, u8) -> Option<BindingAt>,
        fires: &mut Vec<Fire>,
    ) {
        let waiting_tap = self.keys.get(&key).and_then(|s| s.tap_deadline).is_some();
        let state = self.keys.entry(key).or_default();
        if state.down {
            return;
        }
        state.down = true;
        state.hold_fired = false;
        state.consumed = false;
        state.held = Arc::new(AtomicBool::new(true));
        // The second tap of a double tap belongs to the first one's binding
        state.at = if waiting_tap {
            state.tap_at.clone()
        } else {
            resolve(key.0, key.1)
        };
        let Some(at) = state.at.clone() else {
            fires.push(Fire::Unbound(input));
            return;
        };
        let held = state.held.clone();

        // A combo: this control pressed while another one is held
        let combo = at.binding().triggers.iter().position(|t| {
            t.on == TriggerOn::Press
                && t.with.is_some_and(|other| {
                    let ControlRef { addr, control } = other;
                    (addr, control) != key && self.keys.get(&(addr, control)).is_some_and(|s| s.down)
                })
        });
        if let Some(index) = combo {
            let other = at.binding().triggers[index].with.unwrap();
            if let Some(other) = self.keys.get_mut(&(other.addr, other.control)) {
                other.consumed = true;
                other.hold_deadline = None;
            }
            let state = self.keys.get_mut(&key).unwrap();
            state.consumed = true;
            fires.push(Fire::Trigger {
                at,
                trigger: index,
                times: 1,
                held,
            });
            return;
        }

        for trigger in at.triggers(TriggerOn::Press) {
            if at.binding().triggers[trigger].with.is_none() {
                fires.push(Fire::Trigger {
                    at: at.clone(),
                    trigger,
                    times: 1,
                    held: held.clone(),
                });
            }
        }
        if at.has(TriggerOn::Hold) {
            let state = self.keys.get_mut(&key).unwrap();
            state.hold_deadline = Some(now + Duration::from_millis(at.binding().hold_ms.into()));
        }
    }

    fn release(&mut self, key: (u8, u8), input: HubInput, now: Instant, fires: &mut Vec<Fire>) {
        let Some(state) = self.keys.get_mut(&key) else {
            fires.push(Fire::Unbound(input));
            return;
        };
        if !state.down {
            return;
        }
        state.down = false;
        state.held.store(false, Ordering::Relaxed);
        state.hold_deadline = None;
        let Some(at) = state.at.take() else {
            fires.push(Fire::Unbound(input));
            return;
        };
        let released = Arc::new(AtomicBool::new(false));
        if state.consumed {
            state.tap_deadline = None;
            state.tap_at = None;
            return;
        }
        for trigger in at.triggers(TriggerOn::Release) {
            fires.push(Fire::Trigger {
                at: at.clone(),
                trigger,
                times: 1,
                held: released.clone(),
            });
        }
        if state.hold_fired {
            state.tap_deadline = None;
            state.tap_at = None;
            return;
        }
        if at.has(TriggerOn::DoubleTap) {
            if state.tap_deadline.take().is_some() {
                state.tap_at = None;
                for trigger in at.triggers(TriggerOn::DoubleTap) {
                    fires.push(Fire::Trigger {
                        at: at.clone(),
                        trigger,
                        times: 1,
                        held: released.clone(),
                    });
                }
            } else {
                state.tap_deadline =
                    Some(now + Duration::from_millis(at.binding().double_tap_ms.into()));
                state.tap_at = Some(at);
            }
            return;
        }
        for trigger in at.triggers(TriggerOn::Tap) {
            fires.push(Fire::Trigger {
                at: at.clone(),
                trigger,
                times: 1,
                held: released.clone(),
            });
        }
    }

    fn turn(&mut self, key: (u8, u8), value: u8, now: Instant, at: BindingAt, fires: &mut Vec<Fire>) {
        let delta = i32::from(value) - ENC_CENTER;
        if delta == 0 {
            return;
        }
        let pushed = self.keys.get(&key).is_some_and(|s| s.down);
        let (cw, ccw) = if pushed && (at.has(TriggerOn::PushTurnCw) || at.has(TriggerOn::PushTurnCcw)) {
            // Turning while pushed is its own gesture: the push does nothing else
            if let Some(state) = self.keys.get_mut(&key) {
                state.consumed = true;
                state.hold_deadline = None;
            }
            (TriggerOn::PushTurnCw, TriggerOn::PushTurnCcw)
        } else {
            (TriggerOn::TurnCw, TriggerOn::TurnCcw)
        };
        let factor = if at.binding().acceleration {
            match self.last_turn.get(&key).map(|last| now.duration_since(*last)) {
                Some(gap) if gap < ACCEL_FAST => 4,
                Some(gap) if gap < ACCEL_MEDIUM => 2,
                _ => 1,
            }
        } else {
            1
        };
        self.last_turn.insert(key, now);
        let on = if delta > 0 { cw } else { ccw };
        let times = delta.unsigned_abs() * factor;
        let held = Arc::new(AtomicBool::new(false));
        for trigger in at.triggers(on) {
            fires.push(Fire::Trigger {
                at: at.clone(),
                trigger,
                times,
                held: held.clone(),
            });
        }
    }

    fn slide(&mut self, key: (u8, u8), value: u8, at: BindingAt, fires: &mut Vec<Fire>) {
        let value = if at.binding().invert { 127 - value.min(127) } else { value.min(127) };
        match &at.binding().value {
            Some(ValueTarget::Zones { zones }) => {
                let Some(zone) = zones.iter().position(|z| (z.from..=z.to).contains(&value)) else {
                    self.zones.remove(&key);
                    return;
                };
                if self.zones.insert(key, zone) != Some(zone) {
                    fires.push(Fire::Zone { at, zone });
                }
            }
            Some(_) => fires.push(Fire::Value { at, value }),
            None => {}
        }
    }

    /// Hold and double-tap timeouts that have come due
    pub fn tick(&mut self, now: Instant) -> Vec<Fire> {
        let mut fires = Vec::new();
        for state in self.keys.values_mut() {
            if state.hold_deadline.is_some_and(|due| due <= now) {
                state.hold_deadline = None;
                if let (true, Some(at)) = (state.down, state.at.clone()) {
                    state.hold_fired = true;
                    for trigger in at.triggers(TriggerOn::Hold) {
                        fires.push(Fire::Trigger {
                            at: at.clone(),
                            trigger,
                            times: 1,
                            held: state.held.clone(),
                        });
                    }
                }
            }
            if state.tap_deadline.is_some_and(|due| due <= now) {
                state.tap_deadline = None;
                if let Some(at) = state.tap_at.take() {
                    for trigger in at.triggers(TriggerOn::Tap) {
                        fires.push(Fire::Trigger {
                            at: at.clone(),
                            trigger,
                            times: 1,
                            held: Arc::new(AtomicBool::new(false)),
                        });
                    }
                }
            }
        }
        fires
    }

    pub fn next_deadline(&self) -> Option<Instant> {
        self.keys
            .values()
            .flat_map(|s| [s.hold_deadline, s.tap_deadline])
            .flatten()
            .min()
    }

    /// Lets go of everything, as when the hub goes away
    pub fn reset(&mut self) {
        for state in self.keys.values() {
            state.held.store(false, Ordering::Relaxed);
        }
        self.keys.clear();
        self.last_turn.clear();
        self.zones.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::macros::config::Config;

    fn config(bindings: &str) -> Arc<Config> {
        let json = format!(r#"{{ "profiles": [{{ "id": "default", "name": "Default", "bindings": {bindings} }}] }}"#);
        Arc::new(serde_json::from_str(&json).unwrap())
    }

    fn resolver(config: Arc<Config>) -> impl Fn(u8, u8) -> Option<BindingAt> {
        move |addr, control| {
            let profile = &config.profiles[0];
            profile
                .bindings
                .iter()
                .position(|b| b.addr == addr && b.control == control)
                .map(|binding| BindingAt {
                    config: config.clone(),
                    profile: 0,
                    binding,
                })
        }
    }

    fn note(control: u8, down: bool) -> HubInput {
        HubInput {
            addr: 1,
            control_id: control,
            kind: "note",
            value: u8::from(down),
        }
    }

    fn cc(control: u8, value: u8) -> HubInput {
        HubInput {
            addr: 1,
            control_id: control,
            kind: "cc",
            value,
        }
    }

    /// What fired, as trigger kinds and step counts
    fn names(fires: &[Fire]) -> Vec<String> {
        fires
            .iter()
            .map(|fire| match fire {
                Fire::Trigger { at, trigger, times, .. } => {
                    format!("{:?}x{times}", at.binding().triggers[*trigger].on)
                }
                Fire::Value { value, .. } => format!("value {value}"),
                Fire::Zone { zone, .. } => format!("zone {zone}"),
                Fire::Unbound(input) => format!("unbound {}", input.control_id),
            })
            .collect()
    }

    const KEY: &str = r#"[{ "addr": 1, "control": 0, "kind": "key", "triggers": [
        { "on": "press" }, { "on": "release" }, { "on": "tap" }, { "on": "hold" }, { "on": "doubleTap" }
    ]}]"#;

    #[test]
    fn tap_waits_for_a_possible_second_tap() {
        let resolve = resolver(config(KEY));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        assert_eq!(names(&engine.input(note(0, true), t0, &resolve)), ["Pressx1"]);
        assert_eq!(names(&engine.input(note(0, false), t0 + Duration::from_millis(50), &resolve)), ["Releasex1"]);
        assert!(engine.tick(t0 + Duration::from_millis(200)).is_empty());
        assert_eq!(names(&engine.tick(t0 + Duration::from_millis(400))), ["Tapx1"]);
        assert!(engine.next_deadline().is_none());
    }

    #[test]
    fn double_tap_replaces_the_tap() {
        let resolve = resolver(config(KEY));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        engine.input(note(0, true), t0, &resolve);
        engine.input(note(0, false), t0 + Duration::from_millis(40), &resolve);
        engine.input(note(0, true), t0 + Duration::from_millis(120), &resolve);
        let fires = engine.input(note(0, false), t0 + Duration::from_millis(160), &resolve);
        assert_eq!(names(&fires), ["Releasex1", "DoubleTapx1"]);
        assert!(engine.tick(t0 + Duration::from_secs(2)).is_empty());
    }

    #[test]
    fn hold_fires_while_down_and_skips_the_tap() {
        let resolve = resolver(config(KEY));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        engine.input(note(0, true), t0, &resolve);
        assert_eq!(engine.next_deadline(), Some(t0 + Duration::from_millis(400)));
        let fires = engine.tick(t0 + Duration::from_millis(401));
        assert_eq!(names(&fires), ["Holdx1"]);
        let Fire::Trigger { held, .. } = &fires[0] else { unreachable!() };
        assert!(held.load(Ordering::Relaxed));
        assert_eq!(names(&engine.input(note(0, false), t0 + Duration::from_millis(600), &resolve)), ["Releasex1"]);
        assert!(!held.load(Ordering::Relaxed));
        assert!(engine.tick(t0 + Duration::from_secs(2)).is_empty());
    }

    #[test]
    fn plain_tap_fires_on_release() {
        let resolve = resolver(config(r#"[{ "addr": 1, "control": 0, "kind": "key", "triggers": [{ "on": "tap" }] }]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        assert!(engine.input(note(0, true), t0, &resolve).is_empty());
        assert_eq!(names(&engine.input(note(0, false), t0, &resolve)), ["Tapx1"]);
    }

    #[test]
    fn combo_uses_up_both_keys() {
        let resolve = resolver(config(r#"[
            { "addr": 1, "control": 0, "kind": "key", "triggers": [{ "on": "tap" }] },
            { "addr": 1, "control": 1, "kind": "key", "triggers": [
                { "on": "press", "with": { "addr": 1, "control": 0 } }, { "on": "tap" }
            ]}
        ]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        engine.input(note(0, true), t0, &resolve);
        assert_eq!(names(&engine.input(note(1, true), t0, &resolve)), ["Pressx1"]);
        assert!(engine.input(note(1, false), t0, &resolve).is_empty());
        assert!(engine.input(note(0, false), t0, &resolve).is_empty());
        // Alone, the second key taps
        engine.input(note(1, true), t0, &resolve);
        assert_eq!(names(&engine.input(note(1, false), t0, &resolve)), ["Tapx1"]);
    }

    #[test]
    fn encoder_turns_and_push_turns() {
        let resolve = resolver(config(r#"[{ "addr": 1, "control": 12, "kind": "encoder", "acceleration": true, "triggers": [
            { "on": "turnCw" }, { "on": "turnCcw" }, { "on": "pushTurnCw" }, { "on": "tap" }
        ]}]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        assert_eq!(names(&engine.input(cc(12, 66), t0, &resolve)), ["TurnCwx2"]);
        // A quick second detent counts four times
        assert_eq!(names(&engine.input(cc(12, 63), t0 + Duration::from_millis(10), &resolve)), ["TurnCcwx4"]);
        engine.input(note(12, true), t0 + Duration::from_secs(1), &resolve);
        assert_eq!(names(&engine.input(cc(12, 65), t0 + Duration::from_secs(2), &resolve)), ["PushTurnCwx1"]);
        // The push was used by the turn, so no tap
        assert!(engine.input(note(12, false), t0 + Duration::from_secs(2), &resolve).is_empty());
    }

    #[test]
    fn fader_values_and_zones() {
        let resolve = resolver(config(r#"[
            { "addr": 1, "control": 8, "kind": "fader", "invert": true, "value": { "type": "volume" } },
            { "addr": 1, "control": 9, "kind": "pot", "value": { "type": "zones", "zones": [
                { "from": 0, "to": 63 }, { "from": 64, "to": 127 }
            ]}}
        ]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        assert_eq!(names(&engine.input(cc(8, 27), t0, &resolve)), ["value 100"]);
        assert_eq!(names(&engine.input(cc(9, 10), t0, &resolve)), ["zone 0"]);
        assert!(engine.input(cc(9, 20), t0, &resolve).is_empty());
        assert_eq!(names(&engine.input(cc(9, 100), t0, &resolve)), ["zone 1"]);
    }

    #[test]
    fn unbound_controls_pass_through() {
        let resolve = resolver(config("[]"));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        assert_eq!(names(&engine.input(note(3, true), t0, &resolve)), ["unbound 3"]);
        assert_eq!(names(&engine.input(note(3, false), t0, &resolve)), ["unbound 3"]);
        assert_eq!(names(&engine.input(cc(4, 70), t0, &resolve)), ["unbound 4"]);
    }
}
