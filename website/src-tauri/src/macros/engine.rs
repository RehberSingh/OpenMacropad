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

use super::config::{Action, Binding, Config, ControlKind, ControlRef, LayerMode, Profile, TriggerOn, ValueTarget};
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
    /// Its press steps wait for the release, as a tap (see `waits`); then a
    /// combo or turn that uses it up takes its release too
    deferred: bool,
    /// Something ran while it was down (the press or the hold), so its
    /// release runs whatever else happens
    fired_down: bool,
    /// Used up by a combo or a turn while pushed: no tap, hold or release
    consumed: bool,
    /// A first tap waiting to see if a second one comes; its release waits with it
    tap_deadline: Option<Instant>,
    tap_at: Option<BindingAt>,
    /// This press came inside the wait, so letting go is a double tap
    second: bool,
}

/// Each trigger of a kind (no combos) as a fire
fn fire(fires: &mut Vec<Fire>, at: &BindingAt, on: &[TriggerOn], held: &Arc<AtomicBool>) {
    for (trigger, t) in at.binding().triggers.iter().enumerate() {
        if on.contains(&t.on) && t.with.is_none() {
            fires.push(Fire::Trigger {
                at: at.clone(),
                trigger,
                times: 1,
                held: held.clone(),
            });
        }
    }
}

fn let_go() -> Arc<AtomicBool> {
    Arc::new(AtomicBool::new(false))
}

/// A press that can still become something else runs its press steps when it
/// is let go, as a tap. A hold or double tap always rules out the press; a
/// turn while pushed or a combo happens while it is held, so a press that is
/// one half of a down and up pair (push to talk) runs at once and its release
/// still follows.
fn waits(at: &BindingAt, key: (u8, u8), resolve: &dyn Fn(u8, u8) -> Option<BindingAt>) -> bool {
    at.has(TriggerOn::Hold)
        || at.has(TriggerOn::DoubleTap)
        || (!down_and_up(at)
            && (at.has(TriggerOn::PushTurnCw) || at.has(TriggerOn::PushTurnCcw) || is_held_for_combo(at, key, resolve)))
}

/// The press lasts as long as the control is down: it has a release to pair
/// with, repeats while held, or holds keys or a layer
fn down_and_up(at: &BindingAt) -> bool {
    let lasts = |a: &Action| matches!(a, Action::HoldKeys { .. } | Action::Layer { mode: LayerMode::Hold, .. });
    at.has(TriggerOn::Release)
        || at
            .binding()
            .triggers
            .iter()
            .filter(|t| t.on == TriggerOn::Press && t.with.is_none())
            .any(|t| t.repeat.is_some() || t.actions.iter().any(lasts))
}

/// Some control's binding in force has a combo held with this one
fn is_held_for_combo(at: &BindingAt, key: (u8, u8), resolve: &dyn Fn(u8, u8) -> Option<BindingAt>) -> bool {
    let me = ControlRef { addr: key.0, control: key.1 };
    let combo = |b: &Binding| b.triggers.iter().any(|t| t.with == Some(me));
    at.config
        .profiles
        .iter()
        .flat_map(|p| &p.bindings)
        .filter(|b| combo(b))
        .any(|b| resolve(b.addr, b.control).is_some_and(|found| combo(found.binding())))
}

impl KeyState {
    /// Runs a first tap that was waiting for a second one: the press became
    /// something else, so it was only a tap after all
    fn settle_tap(&mut self, fires: &mut Vec<Fire>) {
        self.tap_deadline = None;
        self.second = false;
        if let Some(at) = self.tap_at.take() {
            fire(fires, &at, &[TriggerOn::Press, TriggerOn::Tap], &let_go());
            fire(fires, &at, &[TriggerOn::Release], &let_go());
        }
    }

    /// A combo or a turn took this press
    fn consume(&mut self, fires: &mut Vec<Fire>) {
        if !self.consumed {
            self.settle_tap(fires);
            self.consumed = true;
            self.hold_deadline = None;
        }
    }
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
        let state = self.keys.entry(key).or_default();
        if state.down {
            return;
        }
        state.down = true;
        state.hold_fired = false;
        state.fired_down = false;
        state.consumed = false;
        state.deferred = true;
        state.held = Arc::new(AtomicBool::new(true));
        // The second tap of a double tap belongs to the first one's binding;
        // the wait stops while it is down, however long that is
        state.second = state.tap_deadline.take().is_some();
        state.at = if state.second {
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
                other.consume(fires);
            }
            self.keys.get_mut(&key).unwrap().consume(fires);
            fires.push(Fire::Trigger {
                at,
                trigger: index,
                times: 1,
                held,
            });
            return;
        }

        let deferred = waits(&at, key, resolve);
        let state = self.keys.get_mut(&key).unwrap();
        state.deferred = deferred;
        if !deferred {
            fire(fires, &at, &[TriggerOn::Press], &held);
            state.fired_down = at.has(TriggerOn::Press);
        }
        if at.has(TriggerOn::Hold) {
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
        let released = let_go();
        // Used up, or held into a hold: no tap, and the release only follows
        // something that ran, or a press that never waited
        if state.consumed || state.hold_fired {
            if state.fired_down || !state.deferred {
                fire(fires, &at, &[TriggerOn::Release], &released);
            }
            return;
        }
        if state.second {
            state.second = false;
            state.tap_at = None;
            fire(fires, &at, &[TriggerOn::DoubleTap], &released);
            fire(fires, &at, &[TriggerOn::Release], &released);
            return;
        }
        if at.has(TriggerOn::DoubleTap) {
            state.tap_deadline = Some(now + Duration::from_millis(at.binding().double_tap_ms.into()));
            state.tap_at = Some(at);
            return;
        }
        let tap: &[TriggerOn] = if state.deferred { &[TriggerOn::Press, TriggerOn::Tap] } else { &[TriggerOn::Tap] };
        fire(fires, &at, tap, &released);
        fire(fires, &at, &[TriggerOn::Release], &released);
    }

    fn turn(&mut self, key: (u8, u8), value: u8, now: Instant, at: BindingAt, fires: &mut Vec<Fire>) {
        let delta = i32::from(value) - ENC_CENTER;
        if delta == 0 {
            return;
        }
        // Turning while pushed is not a click: the push does nothing else
        let pushed = match self.keys.get_mut(&key) {
            Some(state) if state.down => {
                state.consume(fires);
                true
            }
            _ => false,
        };
        let (cw, ccw) = if pushed && (at.has(TriggerOn::PushTurnCw) || at.has(TriggerOn::PushTurnCcw)) {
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
        let held = let_go();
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
                    // Tap, then press and hold: the first tap was just a tap
                    state.settle_tap(&mut fires);
                    state.hold_fired = true;
                    state.fired_down = true;
                    fire(&mut fires, &at, &[TriggerOn::Hold], &state.held);
                }
            }
            if state.tap_deadline.is_some_and(|due| due <= now) {
                state.settle_tap(&mut fires);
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

    /// Clears held state and pending timers for controls matching `predicate`
    pub fn drop_keys(&mut self, mut predicate: impl FnMut((u8, u8), Option<&BindingAt>) -> bool) {
        self.keys.retain(|&key, state| {
            let at = state.at.as_ref().or(state.tap_at.as_ref());
            if predicate(key, at) {
                state.held.store(false, Ordering::Relaxed);
                false
            } else {
                true
            }
        });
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
        // With a hold and a double tap to rule out, the press waits too, and
        // its release waits with it
        assert!(engine.input(note(0, true), t0, &resolve).is_empty());
        assert!(engine.input(note(0, false), t0 + Duration::from_millis(50), &resolve).is_empty());
        assert!(engine.tick(t0 + Duration::from_millis(200)).is_empty());
        assert_eq!(names(&engine.tick(t0 + Duration::from_millis(400))), ["Pressx1", "Tapx1", "Releasex1"]);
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
        // One release for the whole double tap, after it
        assert_eq!(names(&fires), ["DoubleTapx1", "Releasex1"]);
        assert!(engine.tick(t0 + Duration::from_secs(2)).is_empty());
    }

    #[test]
    fn hold_fires_while_down_and_skips_the_tap() {
        let resolve = resolver(config(KEY));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        assert!(engine.input(note(0, true), t0, &resolve).is_empty());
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
    fn press_alone_fires_at_once_and_repeats_while_held() {
        let resolve = resolver(config(r#"[{ "addr": 1, "control": 0, "kind": "key", "triggers": [
            { "on": "press" }, { "on": "release" }
        ]}]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        let fires = engine.input(note(0, true), t0, &resolve);
        assert_eq!(names(&fires), ["Pressx1"]);
        let Fire::Trigger { held, .. } = &fires[0] else { unreachable!() };
        assert!(held.load(Ordering::Relaxed));
        assert_eq!(names(&engine.input(note(0, false), t0, &resolve)), ["Releasex1"]);
        assert!(!held.load(Ordering::Relaxed));
    }

    #[test]
    fn press_and_hold_keep_apart() {
        // An old setup with "press" next to a hold: the press is a short one
        let resolve = resolver(config(r#"[{ "addr": 1, "control": 12, "kind": "encoder", "triggers": [
            { "on": "press" }, { "on": "hold" }, { "on": "release" }
        ]}]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        assert!(engine.input(note(12, true), t0, &resolve).is_empty());
        assert_eq!(names(&engine.input(note(12, false), t0 + Duration::from_millis(100), &resolve)), ["Pressx1", "Releasex1"]);
        assert!(engine.input(note(12, true), t0 + Duration::from_secs(1), &resolve).is_empty());
        assert_eq!(names(&engine.tick(t0 + Duration::from_millis(1500))), ["Holdx1"]);
        assert_eq!(names(&engine.input(note(12, false), t0 + Duration::from_secs(2), &resolve)), ["Releasex1"]);
    }

    #[test]
    fn a_slow_second_tap_is_still_a_double_tap() {
        let resolve = resolver(config(KEY));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        engine.input(note(0, true), t0, &resolve);
        engine.input(note(0, false), t0 + Duration::from_millis(40), &resolve);
        engine.input(note(0, true), t0 + Duration::from_millis(200), &resolve);
        // The wait ran out while the second press was down: it does not count
        assert!(engine.tick(t0 + Duration::from_millis(300)).is_empty());
        let fires = engine.input(note(0, false), t0 + Duration::from_millis(350), &resolve);
        assert_eq!(names(&fires), ["DoubleTapx1", "Releasex1"]);
        assert!(engine.next_deadline().is_none());
    }

    #[test]
    fn tap_then_hold_is_a_tap_and_a_hold() {
        let resolve = resolver(config(KEY));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        engine.input(note(0, true), t0, &resolve);
        engine.input(note(0, false), t0 + Duration::from_millis(40), &resolve);
        engine.input(note(0, true), t0 + Duration::from_millis(120), &resolve);
        let fires = engine.tick(t0 + Duration::from_millis(520));
        assert_eq!(names(&fires), ["Pressx1", "Tapx1", "Releasex1", "Holdx1"]);
        assert_eq!(names(&engine.input(note(0, false), t0 + Duration::from_secs(1), &resolve)), ["Releasex1"]);
        assert!(engine.tick(t0 + Duration::from_secs(2)).is_empty());
    }

    #[test]
    fn the_held_key_of_a_combo_waits_for_its_release() {
        let resolve = resolver(config(r#"[
            { "addr": 1, "control": 0, "kind": "key", "triggers": [{ "on": "press" }] },
            { "addr": 1, "control": 1, "kind": "key", "triggers": [{ "on": "press", "with": { "addr": 1, "control": 0 } }] }
        ]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        // Held for the combo: its own press never runs
        assert!(engine.input(note(0, true), t0, &resolve).is_empty());
        assert_eq!(names(&engine.input(note(1, true), t0, &resolve)), ["Pressx1"]);
        engine.input(note(1, false), t0, &resolve);
        assert!(engine.input(note(0, false), t0, &resolve).is_empty());
        // Alone, it presses when let go
        assert!(engine.input(note(0, true), t0, &resolve).is_empty());
        assert_eq!(names(&engine.input(note(0, false), t0, &resolve)), ["Pressx1"]);
    }

    #[test]
    fn push_to_talk_works_through_a_combo_and_a_push_turn() {
        // Press and release are a pair: the press runs at once, the release always follows
        let resolve = resolver(config(r#"[
            { "addr": 1, "control": 0, "kind": "key", "triggers": [{ "on": "press" }, { "on": "release" }] },
            { "addr": 1, "control": 1, "kind": "key", "triggers": [{ "on": "press", "with": { "addr": 1, "control": 0 } }] },
            { "addr": 1, "control": 12, "kind": "encoder", "triggers": [
                { "on": "press" }, { "on": "release" }, { "on": "pushTurnCw" }
            ]}
        ]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        assert_eq!(names(&engine.input(note(0, true), t0, &resolve)), ["Pressx1"]);
        assert_eq!(names(&engine.input(note(1, true), t0, &resolve)), ["Pressx1"]);
        engine.input(note(1, false), t0, &resolve);
        assert_eq!(names(&engine.input(note(0, false), t0, &resolve)), ["Releasex1"]);

        assert_eq!(names(&engine.input(note(12, true), t0, &resolve)), ["Pressx1"]);
        assert_eq!(names(&engine.input(cc(12, 65), t0, &resolve)), ["PushTurnCwx1"]);
        assert_eq!(names(&engine.input(note(12, false), t0, &resolve)), ["Releasex1"]);
        assert_eq!(names(&engine.input(note(12, true), t0, &resolve)), ["Pressx1"]);
        assert_eq!(names(&engine.input(note(12, false), t0, &resolve)), ["Releasex1"]);
    }

    #[test]
    fn a_release_alone_follows_a_push_turn() {
        let resolve = resolver(config(r#"[{ "addr": 1, "control": 12, "kind": "encoder", "triggers": [
            { "on": "release" }, { "on": "pushTurnCw" }
        ]}]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        assert!(engine.input(note(12, true), t0, &resolve).is_empty());
        assert_eq!(names(&engine.input(cc(12, 65), t0, &resolve)), ["PushTurnCwx1"]);
        assert_eq!(names(&engine.input(note(12, false), t0, &resolve)), ["Releasex1"]);
    }

    #[test]
    fn holding_keys_on_the_push_starts_at_once() {
        let resolve = resolver(config(r#"[{ "addr": 1, "control": 12, "kind": "encoder", "triggers": [
            { "on": "press", "actions": [{ "type": "holdKeys", "modifiers": ["shift"], "key": "" }] }, { "on": "pushTurnCw" }
        ]}]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        assert_eq!(names(&engine.input(note(12, true), t0, &resolve)), ["Pressx1"]);
        assert_eq!(names(&engine.input(cc(12, 65), t0, &resolve)), ["PushTurnCwx1"]);
        assert!(engine.input(note(12, false), t0, &resolve).is_empty());
    }

    #[test]
    fn a_hold_before_the_combo_still_gets_its_release() {
        let resolve = resolver(config(r#"[
            { "addr": 1, "control": 0, "kind": "key", "triggers": [{ "on": "hold" }, { "on": "release" }] },
            { "addr": 1, "control": 1, "kind": "key", "triggers": [{ "on": "press", "with": { "addr": 1, "control": 0 } }] }
        ]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        engine.input(note(0, true), t0, &resolve);
        assert_eq!(names(&engine.tick(t0 + Duration::from_millis(500))), ["Holdx1"]);
        assert_eq!(names(&engine.input(note(1, true), t0 + Duration::from_millis(600), &resolve)), ["Pressx1"]);
        engine.input(note(1, false), t0 + Duration::from_millis(700), &resolve);
        assert_eq!(names(&engine.input(note(0, false), t0 + Duration::from_millis(800), &resolve)), ["Releasex1"]);
    }

    #[test]
    fn a_tap_before_a_push_and_turn_still_taps() {
        let resolve = resolver(config(r#"[{ "addr": 1, "control": 12, "kind": "encoder", "triggers": [
            { "on": "tap" }, { "on": "doubleTap" }, { "on": "pushTurnCw" }
        ]}]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        engine.input(note(12, true), t0, &resolve);
        engine.input(note(12, false), t0 + Duration::from_millis(40), &resolve);
        engine.input(note(12, true), t0 + Duration::from_millis(120), &resolve);
        assert_eq!(names(&engine.input(cc(12, 65), t0 + Duration::from_millis(150), &resolve)), ["Tapx1", "PushTurnCwx1"]);
        assert!(engine.input(note(12, false), t0 + Duration::from_millis(300), &resolve).is_empty());
        assert!(engine.tick(t0 + Duration::from_secs(2)).is_empty());
    }

    #[test]
    fn push_and_turn_holds_back_the_press() {
        let resolve = resolver(config(r#"[{ "addr": 1, "control": 12, "kind": "encoder", "triggers": [
            { "on": "press" }, { "on": "pushTurnCw" }
        ]}]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        assert!(engine.input(note(12, true), t0, &resolve).is_empty());
        assert_eq!(names(&engine.input(cc(12, 65), t0, &resolve)), ["PushTurnCwx1"]);
        assert!(engine.input(note(12, false), t0, &resolve).is_empty());
        assert!(engine.input(note(12, true), t0, &resolve).is_empty());
        assert_eq!(names(&engine.input(note(12, false), t0, &resolve)), ["Pressx1"]);
    }

    #[test]
    fn turning_while_pushed_is_not_a_click() {
        let resolve = resolver(config(r#"[{ "addr": 1, "control": 12, "kind": "encoder", "triggers": [
            { "on": "press" }, { "on": "release" }, { "on": "turnCw" }
        ]}]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        // The press ran at once, so its release still follows
        assert_eq!(names(&engine.input(note(12, true), t0, &resolve)), ["Pressx1"]);
        assert_eq!(names(&engine.input(cc(12, 65), t0, &resolve)), ["TurnCwx1"]);
        assert_eq!(names(&engine.input(note(12, false), t0, &resolve)), ["Releasex1"]);

        let resolve = resolver(config(r#"[{ "addr": 1, "control": 12, "kind": "encoder", "triggers": [
            { "on": "tap" }, { "on": "hold" }, { "on": "turnCw" }
        ]}]"#));
        let mut engine = Engine::default();
        engine.input(note(12, true), t0, &resolve);
        assert_eq!(names(&engine.input(cc(12, 65), t0, &resolve)), ["TurnCwx1"]);
        assert!(engine.tick(t0 + Duration::from_secs(1)).is_empty());
        assert!(engine.input(note(12, false), t0 + Duration::from_secs(1), &resolve).is_empty());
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

    #[test]
    fn dropping_encoder_keys_releases_hold_and_restores_plain_turns() {
        let resolve = resolver(config(r#"[
            { "addr": 1, "control": 0, "kind": "key", "triggers": [{ "on": "hold" }] },
            { "addr": 1, "control": 12, "kind": "encoder", "triggers": [
                { "on": "press", "actions": [{ "type": "holdKeys", "modifiers": ["shift"], "key": "" }] },
                { "on": "hold" },
                { "on": "turnCw" },
                { "on": "pushTurnCw" }
            ]}
        ]"#));
        let mut engine = Engine::default();
        let t0 = Instant::now();
        engine.input(note(0, true), t0, &resolve);
        engine.input(note(12, true), t0, &resolve);
        engine.drop_keys(|_, at| at.is_some_and(|a| a.binding().kind == ControlKind::Encoder));
        // Turning the encoder fires a normal turn, not push-turn
        assert_eq!(names(&engine.input(cc(12, 65), t0, &resolve)), ["TurnCwx1"]);
        // Only the key's hold fires, not the dropped encoder's hold
        let fires = engine.tick(t0 + Duration::from_secs(1));
        assert_eq!(names(&fires), ["Holdx1"]);
        assert!(matches!(&fires[0], Fire::Trigger { at, .. } if at.binding().control == 0));
    }
}
