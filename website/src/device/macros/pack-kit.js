// Building blocks for macros shaped as the app saves them (config.rs
// `Binding`, as catalog.js tidyTriggers keeps them): the demo macros
// (demo.js) and the Marketplace packs (scripts/packs/) are written with these.
// Pure, no imports, so Node can run it too.

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export const keys = (modifiers, key) => ({ type: 'keys', modifiers, key });

// "primary+shift+z" as a shortcut; the last part is the key
export function shortcut(text) {
  const parts = text.split('+');
  const key = parts.pop() || '+';
  return keys(parts, key);
}

// Held down for as long as the control is
export function holdKeys(text) {
  const { modifiers, key } = shortcut(text);
  return { type: 'holdKeys', modifiers, key };
}

export const media = (key) => ({ type: 'media', key });
export const level = (type, value) => ({ type, mode: 'change', value });
export const setLevel = (type, value) => ({ type, mode: 'set', value });
export const mute = (type) => ({ type, mode: 'toggleMute', value: 0 });
export const muteOn = (type) => ({ type, mode: 'mute', value: 0 });
export const muteOff = (type) => ({ type, mode: 'unmute', value: 0 });
export const window_ = (op) => ({ type: 'window', op, frame: null });
export const system = (op) => ({ type: 'system', op });
export const FRONT_APP = { name: '', mac: '', win: '', path: '' };
export const frontApp = (mode, value = 0) => ({ type: 'appVolume', app: FRONT_APP, mode, value });
export const appLevel = (app, mode, value = 0) => ({ type: 'appVolume', app: appRef(app), mode, value });
export const text = (value, paste = false) => ({ type: 'text', text: value, paste });
export const wait = (ms) => ({ type: 'delay', ms });
export const notify = (title, message = '') => ({ type: 'notify', title, message });
export const toggle = (a, b) => ({ type: 'toggle', a, b });
export const cycle = (...steps) => ({ type: 'cycle', steps });
export const scroll = (x, y) => ({ type: 'mouseScroll', x, y });
export const launch = (app, window = null) => ({ type: 'launchApp', app: appRef(app), window, frame: null });
export const midi = (kind, channel, number, value) => ({ type: 'midi', kind, channel, number, value });
export const layer = (mode, name) => ({ type: 'layer', mode, name });

export const appRef = (app) => ({ name: app.name || '', mac: app.mac || '', win: app.win || '', path: app.path || '' });

// ---------------------------------------------------------------------------
// Triggers and bindings
// ---------------------------------------------------------------------------

export const trigger = (on, actions, extra = {}) => ({ on, actions, overlap: 'queue', repeat: null, with: null, ...extra });

// What makes a short press wait for its release (catalog.js PRESS_WAITS_FOR)
const WAITS = ['hold', 'doubleTap'];

// The rest of a control's triggers: [on, actions] pairs, or a combo
function more(specs) {
  return specs.map((spec) => (spec.combo !== undefined ? spec.trigger : trigger(spec[0], spec[1])));
}

// Pressed while another control (on the same Macropad) is held
export const combo = (control, actions) => ({ combo: control, trigger: trigger('press', actions, { with: { addr: 0, control } }) });

// A key: a short press, plus a hold, double tap, release or combo. With a
// hold or double tap the press waits for the release (a tap).
export function key(control, name, press, ...rest) {
  const triggers = [];
  const waits = rest.some((spec) => WAITS.includes(spec[0]));
  if (press) triggers.push(trigger(waits ? 'tap' : 'press', press));
  triggers.push(...more(rest));
  return { control, kind: 'key', name, triggers, holdMs: 450, doubleTapMs: 250 };
}

// Runs again and again while held, like a held key on a keyboard
export function repeatKey(control, name, actions, { delayMs = 350, intervalMs = 60 } = {}) {
  return { control, kind: 'key', name, triggers: [trigger('press', actions, { repeat: { delayMs, intervalMs } })], holdMs: 450, doubleTapMs: 250 };
}

// One thing on the way down, another on the way up (push to talk)
export function downUp(control, name, down, up) {
  return { control, kind: 'key', name, triggers: [trigger('press', down), trigger('release', up)], holdMs: 450, doubleTapMs: 250 };
}

// Only a hold does it, so a stray press can't
export const holdOnly = (control, name, actions, holdMs = 600) => ({
  control, kind: 'key', name, triggers: [trigger('hold', actions)], holdMs, doubleTapMs: 250,
});

// An encoder: [right, left] (empty for a push button only), a push (with a
// hold or double tap if wanted), and turns while pushed in
export function dial(control, name, [cw, ccw], { push = null, pushTurn = null, hold = null, doubleTap = null, acceleration = false } = {}) {
  const triggers = cw.length ? [trigger('turnCw', cw), trigger('turnCcw', ccw)] : [];
  if (pushTurn) triggers.push(trigger('pushTurnCw', pushTurn[0]), trigger('pushTurnCcw', pushTurn[1]));
  if (push) triggers.push(trigger(hold || doubleTap ? 'tap' : 'press', push));
  if (hold) triggers.push(trigger('hold', hold));
  if (doubleTap) triggers.push(trigger('doubleTap', doubleTap));
  return { control, kind: 'encoder', name, triggers, acceleration, holdMs: 400, doubleTapMs: 250 };
}

export const analog = (control, kind, name, value, { takeover = 'pickup', invert = false } = {}) => ({
  control, kind, name, value, invert, takeover,
});

// What a pot or fader can drive
export const appVolumeTarget = (app = FRONT_APP) => ({ type: 'appVolume', app: appRef(app) });
export const midiCcTarget = (channel, cc) => ({ type: 'midiCc', channel, cc });

// A pot or fader's travel split evenly, each part running its actions as it
// is entered (positions 0–127, the first at the bottom)
export function zones(...parts) {
  const size = 128 / parts.length;
  return {
    type: 'zones',
    zones: parts.map((actions, i) => ({ from: Math.round(i * size), to: Math.round((i + 1) * size) - 1, actions })),
  };
}

// Every field a saved binding has (config.rs `Binding`). Marketplace packs
// get these from Rust when they are read; the demo macros never go through it,
// and the editor expects them (a pot without `triggers` breaks its Options).
export const BINDING_DEFAULTS = {
  layer: '', name: '', triggers: [], holdMs: 400, doubleTapMs: 250,
  acceleration: false, value: null, invert: false, takeover: 'pickup',
};

// A binding as saved on Macropad `macropad`: every field, combos pointing
// at its own Macropad
export function complete(binding, macropad) {
  const full = { ...BINDING_DEFAULTS, ...binding };
  full.triggers = full.triggers.map((t) => (t.with ? { ...t, with: { ...t.with, addr: macropad } } : t));
  return full;
}
