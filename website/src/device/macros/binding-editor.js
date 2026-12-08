// The editor for one control. Every kind reads the same way: the control,
// its name, a row of one-click presets (dials for encoders, targets for pots
// and faders), then one card with a strip of what it reacts to (every
// trigger, or zones along a fader's travel) over the steps for the one picked.
// A control with nothing set shows a blank binding that is saved on the first edit.
import { actionList, openActionPicker, openSetup, setBindingSource } from './action-list.js';
import {
  DIALS, OVERLAPS, PUSH_TURNS, TRIGGER_HELP, TURNS, VALUE_TARGETS, describeAction, describeBinding, detectDial, isFrontApp, makeDial,
} from './catalog.js';
import { addressForModelId, controlLabel, controlsForAddress, controlsForRecord, visibleRecords } from './controls.js';
import {
  cell, checkbox, deleteButton, field, fieldGrid, h, icon, iconButton, numberInput, removeWithUndo, select, textInput, unitInput,
} from './dom.js';
import {
  DEFAULT_PROFILE, api, editBinding, effectiveBinding, emit, findBinding, mutate, newBinding,
  platform, profile, profileName, store, undo,
} from './store.js';
import { templateBindings, templateForApp } from './templates.js';

let clipboard = null;
let moreOpen = false;
// The trigger tab or zone picked in each control's card ("profile|layer|addr:control" -> id or index)
const activeTab = new Map();
// Turn tabs set to Custom though they match a preset ("…|turn" / "…|pushTurn")
const customDials = new Set();

const TEST_DELAY_S = 3;
// Actions that land in whatever app is in front: testing them waits so the
// user can switch to that app first
const NEEDS_TARGET = new Set(['keys', 'holdKeys', 'keyDown', 'keyUp', 'text', 'mouseClick', 'mouseScroll', 'mouseMove']);

const KIND_ICONS = { key: 'key', encoder: 'dial', pot: 'pot', fader: 'fader' };

// Every trigger a control has, always shown as a tab. `ons` are the trigger
// names one tab stands for: a short press is saved as a tap while a hold or
// double tap could still follow. An encoder's turns are one tab per pair.
const PUSH_TABS = [
  { id: 'press', label: 'Press', icon: 'press', ons: ['press', 'tap'] },
  { id: 'hold', label: 'Hold', icon: 'clock' },
  { id: 'doubleTap', label: 'Double tap', icon: 'doubleTap' },
  { id: 'release', label: 'Release', icon: 'release' },
];
const TRIGGER_TABS = {
  key: [...PUSH_TABS, { id: 'combo', label: 'Combo', icon: 'combo' }],
  encoder: [
    { id: 'turn', label: 'Turn', icon: 'cw', ons: TURNS, pair: TURNS },
    { id: 'pushTurn', label: 'Push & turn', icon: 'pushCw', ons: PUSH_TURNS, pair: PUSH_TURNS },
    ...PUSH_TABS,
  ],
};

const DIRECTIONS = [
  { label: 'Clockwise', icon: 'cw' },
  { label: 'Anticlockwise', icon: 'ccw' },
];

const DIAL_TILES = {
  none: ['Nothing', 'off'],
  volume: ['Volume', 'sound'],
  appVolume: ['App volume', 'app'],
  brightness: ['Brightness', 'sun'],
  mic: ['Mic level', 'mic'],
  tracks: ['Tracks', 'next'],
  scroll: ['Scroll', 'mouse'],
  zoom: ['Zoom', 'search'],
  undo: ['Undo', 'undo'],
  custom: ['Custom', 'gear'],
};

const VALUE_TILES = {
  none: ['Nothing', 'off'],
  volume: ['Volume', 'sound'],
  appVolume: ['App volume', 'app'],
  micVolume: ['Mic level', 'mic'],
  brightness: ['Brightness', 'sun'],
  midiCc: ['MIDI CC', 'midi'],
  zones: ['Zones', 'zones'],
};

const LEVEL_ICONS = { volume: 'sound', appVolume: 'app', micVolume: 'mic', brightness: 'sun' };

// Dials that raise and lower one level: one step size, not a list per direction
const LEVEL_DIALS = new Set(['volume', 'appVolume', 'mic', 'brightness']);
// Dials whose turns are two fixed steps: reversing swaps them
const SWAP_DIALS = new Set(['tracks', 'zoom', 'undo']);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function shown() {
  const sel = store.selection;
  if (!sel) return null;
  return findBinding(store.profileId, sel.addr, sel.control) || null;
}

function controlKey(sel) {
  return `${store.profileId}|${store.layer}|${sel.addr}:${sel.control}`;
}

// The whole macro on this control goes; its card folds away first
function removeBinding(event) {
  const sel = store.selection;
  const { label, moduleName } = controlLabel(sel.addr, sel.control);
  removeWithUndo({
    node: event.currentTarget.closest('.macro-binding')?.querySelector(':scope > .macro-card'),
    message: `Removed the macro on ${moduleName} · ${label}`,
    run: () => mutate(() => {
      const p = profile();
      p.bindings = p.bindings.filter((b) => !(b.addr === sel.addr && b.control === sel.control && (b.layer || '') === store.layer));
    }),
    onUndo: undo,
  });
}

function needsTarget(actions) {
  return actions.some((a) => NEEDS_TARGET.has(a.type)
    || a.type === 'window'
    || (a.type === 'app' || a.type === 'appVolume') && isFrontApp(a.app)
    || a.type === 'repeat' && needsTarget(a.actions || []));
}

const FRONT = () => ({ name: '', mac: '', win: '', path: '' });

// Runs the actions; keys and clicks wait a moment so they land in the app
// the user switches to, not in this one
function testButton(actions) {
  const wait = needsTarget(actions);
  return h('button', {
    class: 'macro-btn subtle small macro-test-btn', type: 'button', disabled: !actions.length,
    title: wait ? `Runs in ${TEST_DELAY_S} seconds: switch to the app it is for` : 'Run it now',
    onclick: (event) => {
      const button = event.currentTarget;
      api.test(actions, wait ? TEST_DELAY_S * 1000 : 0);
      if (!wait) return;
      let left = TEST_DELAY_S;
      const text = button.lastChild;
      button.disabled = true;
      text.textContent = `Switch app… ${left}`;
      const timer = setInterval(() => {
        left -= 1;
        if (left > 0 && button.isConnected) {
          text.textContent = `Switch app… ${left}`;
          return;
        }
        clearInterval(timer);
        button.disabled = false;
        text.textContent = 'Test';
      }, 1000);
    },
  }, icon('play'), h('span', {}, 'Test'));
}

// Controls that can be held for a combo: the others on the modules on screen
function comboOptions(sel) {
  const options = {};
  visibleRecords().forEach((record) => {
    controlsForRecord(record).forEach((c) => {
      if (c.kind !== 'key' && c.kind !== 'encoder') return;
      if (c.addr === sel.addr && c.control === sel.control) return;
      options[`${c.addr}:${c.control}`] = `${c.modelName} · ${c.label}`;
    });
  });
  return options;
}

// ---------------------------------------------------------------------------
// The shared pieces: preset tiles and the card
// ---------------------------------------------------------------------------

// tiles: [{ id, label, sub, icon, selected, onclick }]
function presetGrid(label, tiles, focusPrefix, cols = 4) {
  return h('div', { class: 'macro-presets' },
    h('div', { class: 'macro-preset-grid', role: 'group', 'aria-label': label, style: `--cols:${cols}` },
      tiles.map((tile) => h('button', {
        class: `macro-preset${tile.selected ? ' selected' : ''}`, type: 'button',
        'aria-pressed': String(tile.selected), 'data-focus-key': `${focusPrefix}:${tile.id}`,
        title: tile.sub ? `${tile.label} · ${tile.sub}` : tile.label,
        onclick: tile.onclick,
      },
      icon(tile.icon),
      h('span', { class: 'macro-preset-label' }, tile.label),
      tile.sub ? h('span', { class: 'macro-preset-sub' }, tile.sub) : null))));
}

function card(strip, body, foot = null) {
  return h('section', { class: 'macro-card' },
    strip,
    h('div', { class: 'macro-card-body' }, body),
    foot ? h('div', { class: 'macro-card-foot' }, foot) : null);
}

// ---------------------------------------------------------------------------
// Keys and encoders: triggers
// ---------------------------------------------------------------------------

// The other control held for a key's combo: the one picked in the card, else
// the first combo it has, else the first control there is
const comboHeld = new Map();

function heldFor(binding, sel, options) {
  const picked = comboHeld.get(controlKey(sel));
  if (picked && picked in options) return picked;
  const first = binding.triggers.find((t) => t.with);
  return first ? `${first.with.addr}:${first.with.control}` : Object.keys(options)[0];
}

function findTrigger(b, tab, held) {
  if (tab.id === 'combo') {
    const [addr, control] = held.split(':').map(Number);
    return b.triggers.find((t) => t.with && t.with.addr === addr && t.with.control === control);
  }
  return b.triggers.find((t) => !t.with && (tab.ons || [tab.id]).includes(t.on));
}

// Run before the first step goes in; the edit tidies press and tap after
function ensureTrigger(b, tab, held) {
  const found = findTrigger(b, tab, held);
  if (found) return found;
  const [addr, control] = tab.id === 'combo' ? held.split(':').map(Number) : [];
  const trigger = {
    on: tab.id === 'combo' ? 'press' : tab.id, actions: [], overlap: b.triggers[0]?.overlap || 'queue', repeat: null,
    with: tab.id === 'combo' ? { addr, control } : null,
  };
  b.triggers.push(trigger);
  return trigger;
}

function tabsFor(binding, sel) {
  const combos = Object.keys(comboOptions(sel)).length > 0;
  return (TRIGGER_TABS[binding.kind] || TRIGGER_TABS.key).filter((tab) => tab.id !== 'combo' || combos);
}

function stepCount(binding, tab) {
  const triggers = tab.id === 'combo'
    ? binding.triggers.filter((t) => t.with)
    : binding.triggers.filter((t) => !t.with && (tab.ons || [tab.id]).includes(t.on));
  return triggers.reduce((sum, t) => sum + (t.actions?.length || 0), 0);
}

function triggerStrip(binding, tabs, active, onSelect) {
  return h('div', { class: 'macro-card-tabs macro-trigger-tabs', role: 'tablist', 'aria-label': 'Triggers', style: `--cols:${tabs.length}` },
    tabs.map((tab) => {
      const count = stepCount(binding, tab);
      const selected = tab.id === active;
      return h('button', {
        class: `macro-trigger-tab${selected ? ' selected' : ''}${count ? '' : ' empty'}`, type: 'button', role: 'tab',
        'aria-selected': String(selected), 'data-trigger': tab.id, 'data-focus-key': `tab:${tab.id}`,
        title: tab.id === 'combo' ? 'Pressed while another control is held' : TAB_HELP[tab.id] || TRIGGER_HELP[tab.id],
        onclick: () => onSelect(tab.id),
      },
      icon(tab.icon),
      h('span', { class: 'macro-trigger-label' }, tab.label),
      count ? h('span', { class: 'macro-card-badge' }, String(count)) : null);
    }));
}

const TAB_HELP = { turn: 'Each click of the dial', pushTurn: 'Each click while it is pushed in' };

// ---------------------------------------------------------------------------
// Triggers that share a control: a press waits for the release while it could
// still become something else (engine.rs), and the tabs say what that changes
// ---------------------------------------------------------------------------

const has = (binding, ...ons) => Boolean(binding?.triggers.some((t) => !t.with && t.actions?.length && ons.includes(t.on)));

function orList(items) {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`;
}

// Controls whose combo holds this one, in the profile and layer shown
function heldBy(sel) {
  const names = [];
  new Set([store.profileId, DEFAULT_PROFILE]).forEach((id) => (profile(id)?.bindings || []).forEach((b) => {
    if ((b.layer || '') !== store.layer) return;
    if (!b.triggers?.some((t) => t.with?.addr === sel.addr && t.with?.control === sel.control && t.actions?.length)) return;
    const { label } = controlLabel(b.addr, b.control);
    if (!names.includes(label)) names.push(label);
  }));
  return names;
}

// The press lasts while the control is down: a release pairs with it (push
// to talk), it repeats, or it holds keys or a layer (engine.rs `down_and_up`)
const lasts = (a) => a.type === 'holdKeys' || (a.type === 'layer' && a.mode === 'hold');
function downAndUp(binding) {
  return has(binding, 'release')
    || binding.triggers.some((t) => !t.with && t.on === 'press' && (t.repeat || t.actions?.some(lasts)));
}

// What a press of this control could still turn into, so it waits for the
// release (engine.rs `waits`): a hold or double tap always, a turn while
// pushed or a combo only when the press doesn't last while held
function pressWaitsFor(binding, sel) {
  const reasons = [];
  if (has(binding, 'hold')) reasons.push('a hold');
  if (has(binding, 'doubleTap')) reasons.push('a double tap');
  if (downAndUp(binding)) return reasons;
  if (has(binding, 'pushTurnCw', 'pushTurnCcw')) reasons.push('a turn while pushed');
  const combos = heldBy(sel);
  if (combos.length) reasons.push(`the combo with ${orList(combos)}`);
  return reasons;
}

// Things it can be used for while held, which don't stop a lasting press
function whileHeld(binding, sel) {
  const uses = [];
  if (has(binding, 'pushTurnCw', 'pushTurnCcw')) uses.push('turned');
  const combos = heldBy(sel);
  if (combos.length) uses.push(`held for ${orList(combos)}`);
  return uses;
}

// What another trigger on the control changes about this one
function clashNotes(binding, sel, tab, held, reasons) {
  const notes = [];
  const rulesOut = has(binding, 'hold', 'doubleTap');
  if (tab.id === 'press' && reasons.length && binding.kind === 'key') {
    notes.push('No repeat while held: holding it could be something else');
  }
  if ((tab.id === 'press' || tab.id === 'release') && rulesOut && has(binding, 'press', 'tap') && has(binding, 'release')) {
    notes.push(`With ${orList(reasons.filter((r) => r === 'a hold' || r === 'a double tap'))} set, Press waits for the release, so Press and Release run together. For push to talk, leave Hold and Double tap empty`);
  }
  if (tab.id === 'hold') {
    const press = binding.triggers.find((t) => !t.with && t.on === 'press');
    if (press?.repeat && !has(binding, 'hold')) notes.push('Holding it repeats the press for now. A step here turns that off');
    const combos = heldBy(sel);
    if (combos.length) notes.push(`Runs too when it is held past ${binding.holdMs} ms before pressing ${orList(combos)} for the combo`);
  }
  if (tab.id === 'release' && rulesOut) {
    const uses = whileHeld(binding, sel);
    if (uses.length) notes.push(`Not after it is ${orList(uses)}${has(binding, 'hold') ? ', unless the hold ran first' : ''}`);
  }
  if (tab.id === 'combo' && held) {
    const [addr, control] = held.split(':').map(Number);
    const other = effectiveBinding(addr, control).binding;
    const { label } = controlLabel(addr, control);
    if (has(other, 'press', 'tap')) {
      notes.push(other && downAndUp(other) && !has(other, 'hold', 'doubleTap')
        ? `${label}'s own press runs as it goes down, before this combo, and its release when let go`
        : `${label}'s own press now waits for its release, and is skipped when used for this combo`);
    }
    if (has(other, 'hold')) notes.push(`${label} has a hold: holding it past ${other.holdMs} ms before pressing this runs that too`);
  }
  return notes.length ? h('div', { class: 'macro-clash-notes' },
    notes.map((note) => h('p', { class: 'macro-clash-note' }, icon('warn'), h('span', {}, note)))) : null;
}

const TAB_HINTS = {
  release: (reasons) => {
    const ends = ['tap', ...['hold', 'double tap'].filter((name) => reasons.includes(`a ${name}`))];
    return ends.length > 1 ? `When it comes back up, once, after the ${orList(ends)}` : null;
  },
  hold: (reasons, binding) => (has(binding, 'pushTurnCw', 'pushTurnCcw') ? 'Held past the hold time without turning' : null),
};

// A setting that belongs to one trigger, shown on its tab
function triggerSettings(binding, tab, trigger, waits, held) {
  if (tab.id === 'press' && binding.kind === 'key' && !waits) {
    return checkbox(Boolean(trigger?.repeat), (on) => editBinding((b) => {
      ensureTrigger(b, tab, held).repeat = on ? { delayMs: 400, intervalMs: 80 } : null;
    }), 'Repeat while held down');
  }
  if (tab.id === 'hold') {
    return fieldGrid([cell('Hold for', unitInput(binding.holdMs, (v) => editBinding((b) => { b.holdMs = Math.max(100, Math.round(v)); }, { coalesce: 'holdMs' }), 'ms',
      { min: 100, step: 50, 'data-focus-key': 'holdMs' }))]);
  }
  if (tab.id === 'doubleTap') {
    return fieldGrid([cell('Second tap within', unitInput(binding.doubleTapMs, (v) => editBinding((b) => { b.doubleTapMs = Math.max(80, Math.round(v)); }, { coalesce: 'doubleTapMs' }), 'ms',
      { min: 80, step: 10, 'data-focus-key': 'doubleTapMs' }))]);
  }
  return null;
}

// One trigger's steps: what sets it off, Test and clear, its own setting,
// then the list. `extra` goes above the list (the held control of a combo).
function stepsBody(binding, sel, tab, held, extra = null) {
  const key = controlKey(sel);
  const trigger = findTrigger(binding, tab, held);
  const reasons = pressWaitsFor(binding, sel);
  const waits = reasons.length > 0;
  // Only what the tab's name doesn't already say: how the others change it
  const hint = tab.id === 'press' && waits ? `A short press: it runs when let go, as it could still be ${orList(reasons)}`
    : tab.id === 'press' && whileHeld(binding, sel).length ? `The moment it goes down, even if it is then ${orList(whileHeld(binding, sel))}`
      : tab.id === 'release' && !waits && whileHeld(binding, sel).length ? `When it comes back up, even after it was ${orList(whileHeld(binding, sel))}`
        : TAB_HINTS[tab.id]?.(reasons, binding);
  const actions = trigger?.actions || [];
  const path = `${key}|${tab.id === 'combo' ? `combo:${held}` : tab.id}`;
  const clickIgnored = binding.kind === 'encoder' && store.config?.settings?.ignoreEncoderClick !== false;
  return [
    clickIgnored ? h('p', { class: 'macro-note' }, 'Encoder clicks are ignored in Settings.') : null,
    hint ? h('p', { class: 'macro-card-hint' }, hint) : null,
    extra,
    clashNotes(binding, sel, tab, held, reasons),
    triggerSettings(binding, tab, trigger, waits, held),
    actionList((b) => findTrigger(b, tab, held)?.actions, path,
      { ensure: (b) => ensureTrigger(b, tab, held), tools: actions.length ? testButton(actions) : null }),
  ];
}

function triggerCard(binding, sel) {
  const key = controlKey(sel);
  const tabs = tabsFor(binding, sel);
  let tab = tabs.find((t) => t.id === activeTab.get(key));
  if (!tab) tab = tabs.find((t) => stepCount(binding, t)) || tabs[0];
  const strip = triggerStrip(binding, tabs, tab.id, (id) => { activeTab.set(key, id); emit('ui'); });
  if (tab.pair) return dialCard(binding, sel, tab, strip);
  if (tab.id !== 'combo') return card(strip, stepsBody(binding, sel, tab, null));
  const options = comboOptions(sel);
  const held = heldFor(binding, sel, options);
  // Name each control that already has a combo with its steps
  binding.triggers.filter((t) => t.with).forEach((t) => {
    const id = `${t.with.addr}:${t.with.control}`;
    const name = options[id] || controlLabel(t.with.addr, t.with.control).label;
    options[id] = `${name} · ${t.actions.length} step${t.actions.length === 1 ? '' : 's'}`;
  });
  const heldField = fieldGrid([cell('While holding', select(options, held, (value) => { comboHeld.set(key, value); emit('ui'); },
    { 'data-focus-key': 'comboHeld' }))]);
  return card(strip, stepsBody(binding, sel, tab, held, heldField));
}

// ---------------------------------------------------------------------------
// Encoders: the turns as a dial
// ---------------------------------------------------------------------------

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The two turn triggers, when each is there once with one step
function turnPair(binding, pair) {
  const lists = pair.map((on) => binding.triggers.filter((t) => t.on === on && !t.with));
  if (lists.some((list) => list.length !== 1 || list[0].actions.length !== 1)) return null;
  return lists.map(([t]) => t.actions[0]);
}

// The preset the turns are, in a shape its settings can show: a level up
// and down by one step, a scroll along one axis, or two fixed steps
function simpleDial(binding, pair) {
  const matched = detectDial(binding, pair);
  if (!matched) return null;
  if (SWAP_DIALS.has(matched.kind)) {
    const [presetCw, presetCcw] = DIALS[matched.kind][1]();
    const lists = pair.map((on) => binding.triggers.filter((t) => t.on === on && !t.with));
    if (lists.some((list) => list.length !== 1)) return null;
    const [cw, ccw] = lists.map(([t]) => t.actions);
    const reversed = same(cw, presetCcw) && same(ccw, presetCw);
    if (!reversed && !(same(cw, presetCw) && same(ccw, presetCcw))) return null;
    return { kind: matched.kind, reversed, cw: cw[0], ccw: ccw[0] };
  }
  const turns = turnPair(binding, pair);
  if (!turns) return null;
  const [cw, ccw] = turns;
  if (matched.kind === 'scroll') {
    const axis = cw.y ? 'y' : 'x';
    const other = axis === 'y' ? 'x' : 'y';
    if (!cw[axis] || cw[other] || ccw[other] || ccw[axis] !== -cw[axis]) return null;
    return { kind: 'scroll', axis, step: Math.abs(cw[axis]), reversed: cw[axis] < 0 };
  }
  if (!LEVEL_DIALS.has(matched.kind)) return null;
  if (cw.mode !== 'change' || ccw.mode !== 'change' || !cw.value || cw.value !== -ccw.value) return null;
  if (matched.kind === 'appVolume' && !same(cw.app, ccw.app)) return null;
  return { kind: matched.kind, step: Math.abs(cw.value), reversed: cw.value < 0, app: cw.app };
}

// What each way does now, under the presets
// The preset's two ways side by side; clicking them opens its setup, the
// way clicking a step changes it
function dialWays(binding, pair, onclick) {
  const plat = platform();
  return h('button', { class: 'macro-dial-ways macro-dial-edit', type: 'button', title: 'Change it', onclick },
    pair.map((on, i) => {
      const action = binding.triggers.find((t) => t.on === on && !t.with)?.actions[0];
      return h('span', { class: 'macro-dial-way' }, icon(DIRECTIONS[i].icon), h('span', {}, action ? describeAction(action, plat) : 'Nothing'));
    }),
    h('span', { class: 'macro-library-more' }, icon('chevron')));
}

// What a preset's push does, and which way its two steps go
const PUSH_LABELS = { volume: 'Mute / unmute', appVolume: 'Mute / unmute the app', mic: 'Mute / unmute the mic', tracks: 'Play / pause', zoom: 'Reset zoom' };
const FRONT_APP_STEP = { title: 'Whose volume?', app: { front: true } };

// Which way does what: each answer names both directions, so neither is left
// out. The first answer is the preset as it comes; the second sets `key`.
function wayStep(title, first, second, key = 'reversed', when = null) {
  const option = ([label, hint, glyph], on) => ({
    label, hint, icon: glyph, active: (d) => Boolean(d[key]) === on, set: (d) => { d[key] = on; },
  });
  return { title, when, options: () => [option(first, false), option(second, true)] };
}

// Turning one way does it, the other way undoes it
function turnWay(title, does, undoes, key = 'reversed', when = null) {
  return wayStep(title, [`Clockwise ${does}`, `Anticlockwise ${undoes}`, 'cw'], [`Anticlockwise ${does}`, `Clockwise ${undoes}`, 'ccw'], key, when);
}

const LEVEL_WAYS = {
  volume: ['Which way turns it up?', 'turns it up', 'turns it down'],
  appVolume: ['Which way turns it up?', 'turns it up', 'turns it down'],
  mic: ['Which way turns it up?', 'turns it up', 'turns it down'],
  brightness: ['Which way makes it brighter?', 'makes it brighter', 'makes it dimmer'],
};

// The questions a dial preset asks in the library's sheet, about a draft
// { kind, app, step, reversed, accel, push, axis }
function dialSteps(kind, pair) {
  const push = pair === TURNS && DIALS[kind][1]()[2] ? {
    title: 'And when it is pushed?',
    options: () => [
      { label: PUSH_LABELS[kind], icon: 'press', active: (d) => d.push, set: (d) => { d.push = true; } },
      { label: 'Leave the push as it is', hint: 'Set it on the Press tab', icon: 'off', active: (d) => !d.push, set: (d) => { d.push = false; } },
    ],
  } : null;
  const speed = (d) => checkbox(d.accel, (on) => { d.accel = on; }, 'Speed up when turned fast');
  if (LEVEL_DIALS.has(kind)) {
    return [
      kind === 'appVolume' ? FRONT_APP_STEP : null,
      turnWay(...LEVEL_WAYS[kind]),
      { title: 'How much each click?', form: (d) => [
        fieldGrid([cell('Step per click', unitInput(d.step, (v) => { d.step = Math.max(1, Math.min(100, Math.round(Math.abs(v)))); }, '%', { min: 1, max: 100 }))]),
        speed(d),
      ] },
      push,
    ].filter(Boolean);
  }
  if (kind === 'scroll') {
    return [
      { title: 'Scroll up and down, or sideways?', options: () => [['Up and down', 'y'], ['Sideways', 'x']].map(([label, axis]) => ({
        label, icon: 'mouse', active: (d) => d.axis === axis, set: (d) => { d.axis = axis; },
      })) },
      turnWay('Which way scrolls down?', 'scrolls down', 'scrolls up', 'reversed', (d) => d.axis === 'y'),
      turnWay('Which way scrolls right?', 'scrolls right', 'scrolls left', 'reversed', (d) => d.axis === 'x'),
      { title: 'How far each click?', form: (d) => [
        fieldGrid([cell('Lines per click', numberInput(d.step, (v) => { d.step = Math.max(1, Math.min(50, Math.round(Math.abs(v)))); }, { min: 1, max: 50 }))]),
        speed(d),
      ] },
    ];
  }
  // As they come, Tracks and Zoom go forward clockwise; Undo undoes anticlockwise
  const ways = {
    tracks: turnWay('Which way goes to the next track?', 'goes to the next track', 'goes back a track'),
    zoom: turnWay('Which way zooms in?', 'zooms in', 'zooms out'),
    undo: wayStep('Which way undoes?', ['Anticlockwise undoes', 'Clockwise redoes', 'ccw'], ['Clockwise undoes', 'Anticlockwise redoes', 'cw']),
  };
  return [ways[kind], push].filter(Boolean);
}

// Sets the turns (or push turns) from a dial setup's answers
function applyDial(b, pair, d) {
  const turns = pair === TURNS;
  const pressOf = () => b.triggers.find((t) => (t.on === 'press' || t.on === 'tap') && !t.with);
  const pushBefore = turns ? clone(pressOf()?.actions || []) : null;
  makeDial(b, d.kind, d.app, pair);
  const [cw, ccw] = pair.map((on) => b.triggers.find((t) => t.on === on && !t.with));
  if (LEVEL_DIALS.has(d.kind)) {
    cw.actions[0].value = d.reversed ? -d.step : d.step;
    ccw.actions[0].value = -cw.actions[0].value;
  } else if (d.kind === 'scroll') {
    [cw, ccw].forEach((t, i) => {
      const value = (d.reversed ? -d.step : d.step) * (i ? -1 : 1);
      Object.assign(t.actions[0], { x: 0, y: 0, [d.axis]: value });
    });
  } else if (d.reversed) {
    [cw.actions, ccw.actions] = [ccw.actions, cw.actions];
  }
  if (LEVEL_DIALS.has(d.kind) || d.kind === 'scroll') b.acceleration = d.accel;
  // Leave the push as it is: put back what it did before the preset
  if (turns && DIALS[d.kind][1]()[2] && !d.push) {
    const press = pressOf();
    if (press && pushBefore.length) press.actions = pushBefore;
    else if (press) b.triggers.splice(b.triggers.indexOf(press), 1);
  }
}

// Picking a preset asks its questions, starting from how it is set now
// when it is that preset already
function openDialSetup(binding, tab, kind, fits) {
  const [presetCw] = DIALS[kind][1]();
  const first = presetCw[0];
  const step = kind === 'scroll' ? Math.abs(first.y) : Math.abs(first.value || 0);
  const draft = {
    kind, app: FRONT(), step, reversed: false, accel: LEVEL_DIALS.has(kind) || binding.acceleration, push: true, axis: 'y',
    ...(fits?.kind === kind ? { app: fits.app || FRONT(), step: fits.step || step, reversed: fits.reversed, axis: fits.axis || 'y', accel: binding.acceleration } : {}),
  };
  openSetup({
    title: `${tab.id === 'turn' ? 'Turn' : 'Push & turn'}: ${DIAL_TILES[kind][0]}`,
    steps: dialSteps(kind, tab.pair),
    draft,
    onDone: (answers) => editBinding((b) => applyDial(b, tab.pair, answers)),
  });
}

// Custom asks what each way does in the action library, one way after the
// other; closing it keeps what is there
function pickTurns(tab, from = 0) {
  const on = tab.pair[from];
  if (!on) { emit('ui'); return; }
  const where = tab.id === 'turn' ? 'Turning' : 'Pushed and turning';
  openActionPicker({
    title: `${where} ${DIRECTIONS[from].label.toLowerCase()}`,
    onAdd: (action) => {
      editBinding((b) => {
        const trigger = ensureTrigger(b, { id: on }, null);
        trigger.actions = [action];
      });
      pickTurns(tab, from + 1);
    },
  });
  emit('ui');
}

// `fits` is the preset the turns are now, even while Custom shows them
function dialGrid(binding, sel, tab, mode, dial, fits) {
  const key = `${controlKey(sel)}|${tab.id}`;
  const { pair } = tab;
  const app = mode === 'appVolume' ? dial.app : null;
  return presetGrid(tab.id === 'turn' ? 'Turning it' : 'Turning it while pushed in', Object.entries(DIAL_TILES).map(([kind, [label, glyph]]) => ({
    id: kind, label, icon: glyph, selected: mode === kind,
    sub: app && kind === 'appVolume' ? (isFrontApp(app) ? 'App in front' : app.name || app.mac || app.win) : null,
    onclick: () => {
      if (kind === 'custom') {
        customDials.add(key);
        pickTurns(tab);
        return;
      }
      customDials.delete(key);
      if (kind === 'none') {
        if (mode === 'none') emit('ui');
        else editBinding((b) => makeDial(b, null, undefined, pair));
        return;
      }
      // Custom turns that still fit the preset go back to it as they are
      if (mode === 'custom' && kind === fits?.kind) {
        emit('ui');
        return;
      }
      openDialSetup(binding, tab, kind, fits);
    },
  })), tab.id === 'turn' ? 'dial' : 'pushDial', 5);
}

// A turn tab: the presets, then the picked one's settings, or with Custom
// each direction's own steps
function dialCard(binding, sel, tab, strip) {
  const key = `${controlKey(sel)}|${tab.id}`;
  const custom = customDials.has(key);
  const fits = simpleDial(binding, tab.pair);
  const dial = custom ? null : fits;
  const mode = dial ? dial.kind : custom || stepCount(binding, tab) ? 'custom' : 'none';
  const clickIgnored = tab.id === 'pushTurn' && store.config?.settings?.ignoreEncoderClick !== false;
  const body = [
    clickIgnored ? h('p', { class: 'macro-note' }, 'Encoder clicks are ignored in Settings.') : null,
    dialGrid(binding, sel, tab, mode, dial, fits),
  ].filter(Boolean);
  let foot = null;
  if (dial) {
    // Its settings are changed in the library's sheet, like an action's
    body.push(dialWays(binding, tab.pair, () => openDialSetup(binding, tab, dial.kind, fits)));
  } else if (mode === 'custom') {
    // Each direction's steps side by side, like a preset's two ways;
    // changing or adding one opens the library
    body.push(h('div', { class: 'macro-dir-grid' }, tab.pair.map((on, i) => {
      const direction = { ...DIRECTIONS[i], id: on };
      const actions = findTrigger(binding, direction, null)?.actions || [];
      return h('div', { class: 'macro-dir-steps', 'data-direction': on },
        h('div', { class: 'macro-dir-head' }, icon(direction.icon), h('strong', { class: 'macro-dir-label' }, direction.label)),
        actionList((b) => findTrigger(b, direction, null)?.actions, `${controlKey(sel)}|${on}`,
          { compact: true, ensure: (b) => ensureTrigger(b, direction, null), tools: actions.length ? testButton(actions) : null }));
    })));
    // Custom turns are steps like any trigger's; their speed-up stays here
    foot = checkbox(binding.acceleration, (on) => editBinding((b) => { b.acceleration = on; }), 'Speed up when turned fast');
  }
  return card(strip, body, foot);
}

// ---------------------------------------------------------------------------
// Pots and faders: what they drive
// ---------------------------------------------------------------------------

function percent(raw) {
  return Math.round((raw * 100) / 127);
}

function raw(pct) {
  return Math.max(0, Math.min(127, Math.round((pct * 127) / 100)));
}

function evenZones(count) {
  return Array.from({ length: count }, (_, i) => ({
    from: Math.round((i * 128) / count),
    to: Math.round(((i + 1) * 128) / count) - 1,
    actions: [],
  }));
}

// The range it sweeps, from one end of the travel to the other
function travelBar(invert, low, high) {
  const [start, end] = invert ? [high, low] : [low, high];
  return h('div', { class: `macro-travel${invert ? ' inverted' : ''}` },
    h('div', { class: 'macro-travel-track', 'aria-hidden': 'true' }, h('span', { class: 'macro-travel-fill' })),
    h('div', { class: 'macro-travel-ends' }, h('span', {}, start), h('span', {}, end)));
}

function cardHead(glyph, title, hint, ...tools) {
  return h('div', { class: 'macro-card-head' },
    h('span', { class: 'macro-action-badge' }, icon(glyph)),
    h('div', { class: 'macro-card-title' },
      h('strong', {}, title),
      hint ? h('span', { class: 'macro-card-hint' }, hint) : null),
    ...tools);
}

function zoneStrip(zones, active, onSelect) {
  return h('div', { class: 'macro-card-tabs macro-zone-strip', role: 'tablist', 'aria-label': 'Zones' },
    h('div', { class: 'macro-zone-track' },
      zones.map((zone, index) => {
        const left = (zone.from / 128) * 100;
        const width = ((zone.to - zone.from + 1) / 128) * 100;
        return h('button', {
          class: `macro-zone-seg${index === active ? ' selected' : ''}${zone.actions.length ? ' has-actions' : ''}`,
          type: 'button', role: 'tab', 'aria-selected': String(index === active), 'data-focus-key': `tab:${index}`,
          title: `Zone ${index + 1}: ${percent(zone.from)}–${percent(zone.to)}%`,
          style: `left:${left.toFixed(2)}%;width:${Math.max(width, 0).toFixed(2)}%`,
          onclick: () => onSelect(index),
        }, String(index + 1));
      })));
}

function zoneBody(binding, sel, active) {
  const key = controlKey(sel);
  const zones = binding.value.zones;
  const zone = zones[active];
  const edit = (fn, coalesce) => editBinding((b) => fn(b.value.zones[active]), { coalesce });
  return [
    h('div', { class: 'macro-card-head' },
      h('span', { class: 'macro-card-title' }, h('strong', {}, `Zone ${active + 1}`)),
      zones.length > 1 ? deleteButton(`Remove zone ${active + 1}`, (event) => removeWithUndo({
        node: event.currentTarget.closest('.macro-card-body'),
        message: `Removed zone ${active + 1}`,
        run: () => {
          activeTab.set(key, Math.max(0, active - 1));
          editBinding((b) => { b.value.zones.splice(active, 1); });
        },
        onUndo: undo,
      })) : null),
    fieldGrid([
      cell('From', unitInput(percent(zone.from), (v) => edit((z) => { z.from = raw(v); }, `z${active}f`), '%', { min: 0, max: 100, 'data-focus-key': `z${active}f` })),
      cell('To', unitInput(percent(zone.to), (v) => edit((z) => { z.to = raw(v); }, `z${active}t`), '%', { min: 0, max: 100, 'data-focus-key': `z${active}t` })),
    ]),
    actionList((b) => b.value.zones[active].actions, `${key}|z${active}`, { tools: zone.actions.length ? testButton(zone.actions) : null }),
  ];
}

// A pot or fader's one card: what it drives, then that target's settings
function valueCard(binding, sel) {
  const key = controlKey(sel);
  const target = binding.value?.type || 'none';
  const grid = valueGrid(binding, sel);
  if (target === 'none') return card(null, grid);
  if (target === 'zones') {
    const zones = binding.value.zones;
    let active = activeTab.get(key) ?? 0;
    if (active >= zones.length || active < 0) active = 0;
    return card(null, [
      grid,
      zoneStrip(zones, active, (index) => { activeTab.set(key, index); emit('ui'); }),
      ...zoneBody(binding, sel, active),
    ], [
      checkbox(binding.invert, (on) => editBinding((b) => { b.invert = on; }), 'Reverse direction'),
      h('div', { class: 'macro-row macro-card-tools' },
        h('button', {
          class: 'macro-btn subtle small', type: 'button',
          onclick: () => editBinding((b) => {
            b.value.zones.push({ from: 120, to: 127, actions: [] });
            activeTab.set(key, b.value.zones.length - 1);
          }),
        }, icon('plus'), 'Zone'),
        h('button', {
          class: 'macro-btn subtle small', type: 'button',
          // Keeps each zone's steps, only the ranges move
          onclick: () => editBinding((b) => {
            const even = evenZones(b.value.zones.length);
            b.value.zones.forEach((z, i) => { z.from = even[i].from; z.to = even[i].to; });
          }),
        }, 'Space evenly')),
    ]);
  }
  // The target in a line and its travel; clicking it opens its setup, the
  // way clicking a step changes it
  const midi = target === 'midiCc';
  // How it takes over, when not the usual pick up
  const takeover = { scale: 'Catches up', jump: 'Jumps to its position' }[midi ? '' : binding.takeover];
  const reversed = [binding.invert ? 'Reversed' : null, takeover].filter(Boolean).join(' · ') || null;
  const app = binding.value.app;
  const title = midi ? `MIDI CC ${binding.value.cc}`
    : target === 'appVolume' ? (isFrontApp(app) ? 'Volume of the app in front' : `${app.name || app.mac || app.win} volume`) : VALUE_TARGETS[target];
  const hint = midi ? [`Channel ${binding.value.channel}`, reversed].filter(Boolean).join(' · ') : reversed;
  return card(null, [
    grid,
    h('button', { class: 'macro-value-summary macro-value-edit', type: 'button', title: 'Change it', onclick: () => openValueSetup(binding, sel, target) },
      cardHead(midi ? 'midi' : LEVEL_ICONS[target], title, hint, h('span', { class: 'macro-library-more' }, icon('chevron'))),
      travelBar(binding.invert, midi ? '0' : '0%', midi ? '127' : '100%')),
  ]);
}

// The questions a pot or fader target asks, about a draft
// { type, app, cc, channel, invert, count }
function valueSteps(type, sel) {
  // Which way it goes, naming both ends of the travel
  const [title, does, undoes] = type === 'midiCc' ? ['Which way sends higher values?', 'sends higher values', 'sends lower values']
    : type === 'brightness' ? ['Which way makes it brighter?', 'makes it brighter', 'makes it dimmer']
      : ['Which way turns it up?', 'turns it up', 'turns it down'];
  const way = sel.kind === 'fader'
    ? wayStep(title, [`Sliding up ${does}`, `Sliding down ${undoes}`, 'up'], [`Sliding down ${does}`, `Sliding up ${undoes}`, 'down'], 'invert')
    : turnWay(title, does, undoes, 'invert');
  if (type === 'appVolume') return [FRONT_APP_STEP, way, TAKEOVER_STEP];
  if (type === 'midiCc') {
    return [{ title: 'Which controller?', form: (d) => [fieldGrid([
      cell('Controller', numberInput(d.cc, (v) => { d.cc = Math.max(0, Math.min(127, Math.round(v))); }, { min: 0, max: 127 })),
      cell('Channel', numberInput(d.channel, (v) => { d.channel = Math.max(1, Math.min(16, Math.round(v))); }, { min: 1, max: 16 })),
    ]), h('p', { class: 'macro-note' }, 'It sends 0–127 as it moves.')] }, way];
  }
  if (type === 'zones') {
    return [{ title: 'How many zones?', options: () => [2, 3, 4, 5, 6, 8].map((count) => ({
      label: `${count} zones`, hint: `Each ${Math.round(100 / count)}% of the travel`, icon: 'zones', set: (d) => { d.count = count; },
    })) }];
  }
  if (type === 'none') return [];
  return [way, TAKEOVER_STEP];
}

// A level can change elsewhere (the keyboard, the menu bar) while the control
// stays put; this is what it does then (engine: takeover.rs)
const TAKEOVERS = {
  pickup: ['Wait until it reaches the level', 'Then it follows, with no jump. The pop-up shows where it picks up', 'check'],
  scale: ['Catch up as it moves', 'Moves the level part of the way until the two meet', 'zones'],
  jump: ['Jump to where it is', 'The level goes straight to its position', 'next'],
};
const TAKEOVER_STEP = {
  title: 'When the level was changed elsewhere',
  options: () => Object.entries(TAKEOVERS).map(([id, [label, hint, glyph]]) => ({
    label, hint, icon: glyph, active: (d) => d.takeover === id, set: (d) => { d.takeover = id; },
  })),
};

// Asks a target's questions, starting from how it is set now when it is
// that target already
function openValueSetup(binding, sel, type) {
  const target = binding.value?.type || 'none';
  const now = type === target ? binding.value : {};
  openSetup({
    title: `${sel.kind === 'fader' ? 'Fader' : 'Pot'}: ${VALUE_TILES[type][0]}`,
    steps: valueSteps(type, sel),
    draft: {
      type, app: now.app || FRONT(), cc: now.cc ?? sel.control, channel: now.channel ?? sel.addr,
      invert: type === target ? binding.invert : false, count: 3, takeover: binding.takeover || 'pickup',
    },
    onDone: (d) => editBinding((b) => {
      if (d.type === 'none') b.value = null;
      else if (d.type === 'midiCc') b.value = { type: 'midiCc', channel: d.channel, cc: d.cc };
      else if (d.type === 'appVolume') b.value = { type: 'appVolume', app: d.app };
      else if (d.type === 'zones') b.value = { type: 'zones', zones: evenZones(d.count) };
      else b.value = { type: d.type };
      if (d.type !== 'zones' && d.type !== 'none') b.invert = d.invert;
      if (d.type !== 'zones' && d.type !== 'none' && d.type !== 'midiCc') b.takeover = d.takeover;
    }),
  });
}

// What it drives, two rows of three; Remove macro is how it drives nothing
function valueGrid(binding, sel) {
  const target = binding.value?.type || 'none';
  return presetGrid('Drives', Object.entries(VALUE_TILES).filter(([type]) => type !== 'none').map(([type, [label, glyph]]) => ({
    id: type, label, icon: glyph, selected: target === type,
    onclick: () => {
      // Zones again would throw away each zone's steps
      if (type === target && type === 'zones') return;
      openValueSetup(binding, sel, type);
    },
  })), 'valueTarget', 3);
}

// ---------------------------------------------------------------------------
// Options, paste, inherited
// ---------------------------------------------------------------------------

function moreOptions(binding, sel, own) {
  const plat = platform();
  const overlap = binding.triggers[0]?.overlap || 'queue';
  const analog = sel.kind === 'pot' || sel.kind === 'fader';
  return h('details', {
    class: 'macro-section macro-more-options', open: moreOpen,
    ontoggle: (event) => { moreOpen = event.target.open; },
  },
  h('summary', {}, 'Options'),
  h('div', { class: 'macro-more-body' },
    analog ? null : field('If triggered again while running', select(OVERLAPS, overlap,
      (value) => editBinding((b) => b.triggers.forEach((t) => { t.overlap = value; })), { 'data-focus-key': 'overlap' })),
    h('div', { class: 'macro-row' },
      h('button', { class: 'macro-btn subtle small', type: 'button', disabled: !own, onclick: () => { clipboard = clone(binding); emit('ui'); } }, icon('copy'), 'Copy'),
      h('button', {
        class: 'macro-btn subtle small', type: 'button', disabled: !pasteFits(sel),
        title: clipboard ? describeBinding(clipboard, plat) : '',
        onclick: () => mutate(() => {
          const p = profile();
          p.bindings = p.bindings.filter((b) => !(b.addr === sel.addr && b.control === sel.control && (b.layer || '') === store.layer));
          p.bindings.push({ ...clone(clipboard), addr: sel.addr, control: sel.control, layer: store.layer, kind: sel.kind });
        }),
      }, icon('paste'), 'Paste'))));
}

// A key's triggers make no sense on a fader, and the other way round
function pasteFits(sel) {
  if (!clipboard) return false;
  const analog = (kind) => kind === 'pot' || kind === 'fader';
  return analog(clipboard.kind) === analog(sel.kind);
}

function inheritedView(binding) {
  const plat = platform();
  return h('div', { class: 'macro-inherited' },
    h('p', {}, 'Does the same as in every app: ', h('strong', {}, describeBinding(binding, plat))),
    h('div', { class: 'macro-row' },
      h('button', {
        class: 'macro-btn primary', type: 'button',
        onclick: () => mutate(() => {
          const copy = clone(binding);
          copy.layer = store.layer;
          profile().bindings.push(copy);
        }),
      }, `Change it in ${profileName(profile())}`)));
}

export function bindingEditor() {
  const sel = store.selection;
  const { binding: effective, inherited } = effectiveBinding(sel.addr, sel.control);
  const own = shown();
  const analog = sel.kind === 'pot' || sel.kind === 'fader';
  // Unsaved, a pot or fader drives nothing: it shows that, not the target a
  // first edit would start from
  const binding = own || { ...newBinding(sel.addr, sel.control, sel.kind), ...(analog ? { value: null } : {}) };
  setBindingSource(() => shown() || binding);
  const { label, moduleName } = controlLabel(sel.addr, sel.control);

  const header = h('div', { class: 'macro-binding-head' },
    h('span', { class: 'macro-kind-badge', 'aria-hidden': 'true' }, icon(KIND_ICONS[sel.kind] || 'macro')),
    h('div', { class: 'macro-binding-title' },
      h('div', { class: 'macro-binding-title-row' },
        h('h3', {}, label),
        store.layer ? h('span', { class: 'macro-chip small' }, store.layer) : null),
      h('span', { class: 'macro-binding-module' }, `${moduleName} · ${profileName(profile())}`)),
    own ? h('button', {
      class: 'macro-btn subtle small danger macro-remove-macro', type: 'button', title: 'Remove everything this control does here',
      onclick: removeBinding,
    }, icon('trash'), 'Remove macro') : null,
    iconButton('close', 'Done', () => { store.selection = null; emit('ui'); }));

  if (inherited && !own) return h('div', { class: 'macro-binding' }, header, inheritedView(effective));

  const nameBar = h('div', { class: 'macro-shortcut-name-bar' },
    icon('sparkles'),
    textInput(binding.name, (value) => editBinding((b) => { b.name = value; }, { coalesce: 'name' }), {
      class: 'macro-input macro-shortcut-name-input',
      placeholder: 'Name (optional)',
      'aria-label': 'Name',
      'data-focus-key': 'name',
      maxlength: 40,
    }));

  const body = analog ? valueCard(binding, sel) : triggerCard(binding, sel);
  return h('div', { class: 'macro-binding', 'data-kind': sel.kind }, header, nameBar, body, moreOptions(binding, sel, own));
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

// Starter template card surfaced right on the overview when an app has a template
function starterBanner(p, plat) {
  if (!p || p.id === DEFAULT_PROFILE) return null;
  const template = p.apps.map((app) => templateForApp(app, plat)).find(Boolean);
  if (!template) return null;
  const modules = [...new Set(visibleRecords().map((r) => addressForModelId(r.id)).filter((a) => a !== null))];
  if (!modules.length) return null;
  let templateAddr = modules[0];
  const freeCount = keyControlsOf(templateAddr).filter((c) => !p.bindings.some((b) => b.addr === c.addr && b.control === c.control && !b.layer)).length;
  if (!freeCount) return null;

  return h('div', { class: 'macro-template' },
    h('div', { class: 'macro-template-head' },
      h('span', { class: 'macro-action-badge small' }, icon('sparkles')),
      h('div', {},
        h('strong', {}, `Starter ${template.app.name} shortcuts`),
        h('p', {}, `Fill empty keys with ${Math.min(freeCount, template.keys.length)} common ${template.app.name} shortcuts.`))),
    h('div', { class: 'macro-row' },
      modules.length > 1 ? select(Object.fromEntries(modules.map((a) => [a, controlLabel(a, 0).moduleName])), String(templateAddr), (v) => { templateAddr = Number(v); }) : null,
      h('button', {
        class: 'macro-btn primary small', type: 'button',
        onclick: () => mutate(() => {
          const target = profile();
          target.bindings.push(...templateBindings(template, keyControlsOf(templateAddr), target.bindings));
        }),
      }, 'Fill keys')));
}

export function overview(onSelect) {
  const plat = platform();
  const p = profile();
  const bindings = p.bindings.filter((b) => (b.layer || '') === store.layer);
  const inheritedOnes = store.profileId === DEFAULT_PROFILE ? [] : profile(DEFAULT_PROFILE).bindings
    .filter((b) => (b.layer || '') === store.layer && !bindings.some((o) => o.addr === b.addr && o.control === b.control));
  const rows = [...bindings.map((b) => ({ b, inherited: false })), ...inheritedOnes.map((b) => ({ b, inherited: true }))]
    .sort((x, y) => x.b.addr - y.b.addr || x.b.control - y.b.control);
  const groups = new Map();
  rows.forEach((entry) => {
    if (!groups.has(entry.b.addr)) groups.set(entry.b.addr, []);
    groups.get(entry.b.addr).push(entry);
  });
  const list = h('div', { class: 'macro-overview' });
  groups.forEach((entries, addr) => {
    list.append(h('div', { class: 'macro-add-group' }, controlLabel(addr, 0).moduleName));
    entries.forEach(({ b, inherited }) => {
      const { label, kind } = controlLabel(b.addr, b.control);
      const count = (b.triggers || []).reduce((sum, t) => sum + (t.actions?.length || 0), 0);
      list.append(h('button', {
        class: `macro-overview-row${inherited ? ' inherited' : ''}`, type: 'button',
        onclick: () => onSelect({ addr: b.addr, control: b.control, kind: kind || b.kind }),
      },
      h('span', { class: 'macro-kind-badge small', 'aria-hidden': 'true' }, icon(KIND_ICONS[kind || b.kind] || 'macro')),
      h('span', { class: 'macro-overview-control' }, label),
      h('span', { class: 'macro-overview-summary' }, describeBinding(b, plat)),
      count > 1 ? h('span', { class: 'macro-chip small' }, `${count} steps`) : null,
      inherited ? h('span', { class: 'macro-chip small' }, 'All apps') : null));
    });
  });
  return h('div', { class: 'macro-overview-wrap' },
    starterBanner(p, plat),
    h('div', { class: 'macro-start' },
      icon('macro'),
      h('div', {},
        h('strong', {}, 'Pick a control'),
        h('p', {}, 'Click one on the model, or press, turn or slide it on your Macropad.'))),
    rows.length ? list : null);
}

export function keyControlsOf(addr) {
  return controlsForAddress(addr).filter((c) => c.kind === 'key');
}
