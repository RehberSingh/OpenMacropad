// The editor for one control. Every kind reads the same way: the control,
// its name, a row of one-click presets (dials for encoders, targets for pots
// and faders), then one card with a strip of what it reacts to (triggers, or
// zones along a fader's travel) over the steps for the one picked.
// A control with nothing set shows a blank binding that is saved on the first edit.
import { actionList, appChoice, setBindingSource } from './action-list.js';
import { openAppPicker } from './app-picker.js';
import {
  DIALS, OVERLAPS, TRIGGERS, TRIGGER_HELP, VALUE_TARGETS, describeBinding, detectDial, isFrontApp, makeDial,
} from './catalog.js';
import { addressForModelId, controlLabel, controlsForAddress, controlsForRecord, visibleRecords } from './controls.js';
import { cell, checkbox, field, fieldGrid, h, icon, iconButton, numberInput, popover, select, textInput, unitInput } from './dom.js';
import {
  DEFAULT_PROFILE, api, editBinding, effectiveBinding, emit, findBinding, mutate, newBinding,
  platform, profile, profileName, store,
} from './store.js';
import { templateBindings, templateForApp } from './templates.js';

let clipboard = null;
let moreOpen = false;
// The trigger or zone picked in each control's card ("profile|layer|addr:control" -> index)
const activeTab = new Map();
// Encoders whose level dial is opened up into one tab per turn
const dialSteps = new Set();

const TEST_DELAY_S = 3;
// Actions that land in whatever app is in front: testing them waits so the
// user can switch to that app first
const NEEDS_TARGET = new Set(['keys', 'holdKeys', 'keyDown', 'keyUp', 'text', 'mouseClick', 'mouseScroll', 'mouseMove']);

const KIND_ICONS = { key: 'key', encoder: 'dial', pot: 'pot', fader: 'fader' };

const TAB_LABELS = {
  press: 'Press',
  tap: 'Tap',
  release: 'Release',
  hold: 'Hold',
  doubleTap: 'Double tap',
  turnCw: '↻ Clockwise',
  turnCcw: '↺ Anticlockwise',
  pushTurnCw: 'Push ↻',
  pushTurnCcw: 'Push ↺',
};

// Triggers the + in the strip offers, per kind, in this order
const ADDABLE = {
  key: ['press', 'hold', 'doubleTap', 'release', 'combo'],
  encoder: ['turnCw', 'turnCcw', 'press', 'hold', 'doubleTap', 'release', 'pushTurnCw', 'pushTurnCcw'],
};

const ADD_LABELS = {
  press: 'Press', hold: 'Hold', doubleTap: 'Double tap', release: 'Release', combo: 'Combo',
  turnCw: 'Turn clockwise', turnCcw: 'Turn anticlockwise', pushTurnCw: 'Push and turn clockwise', pushTurnCcw: 'Push and turn anticlockwise',
};

const DIAL_TILES = {
  volume: ['Volume', 'sound'],
  appVolume: ['App volume', 'app'],
  brightness: ['Brightness', 'sun'],
  mic: ['Mic level', 'mic'],
  tracks: ['Tracks', 'next'],
  scroll: ['Scroll', 'mouse'],
  zoom: ['Zoom', 'search'],
  undo: ['Undo', 'undo'],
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

// Dials that raise and lower one level: the card shows them as one step
// size and what a push does, not a tab per direction
const LEVEL_DIALS = {
  volume: { title: 'System volume', mute: 'volume' },
  appVolume: { title: 'App volume', mute: 'appVolume' },
  mic: { title: 'Mic level', mute: 'mic' },
  brightness: { title: 'Display brightness', mute: null },
};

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

function removeBinding() {
  const sel = store.selection;
  mutate(() => {
    const p = profile();
    p.bindings = p.bindings.filter((b) => !(b.addr === sel.addr && b.control === sel.control && (b.layer || '') === store.layer));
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
function presetGrid(label, tiles, focusPrefix) {
  return h('div', { class: 'macro-presets' },
    h('span', { class: 'macro-field-label' }, label),
    h('div', { class: 'macro-preset-grid', role: 'group', 'aria-label': label },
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

// tabs: [{ index, label, count, title }]
function tabStrip(tabs, active, onSelect, label, extra = null) {
  return h('div', { class: 'macro-card-tabs', role: 'tablist', 'aria-label': label },
    tabs.map((tab) => h('button', {
      class: `macro-card-tab${tab.index === active ? ' selected' : ''}`, type: 'button', role: 'tab',
      'aria-selected': String(tab.index === active), 'data-focus-key': `tab:${tab.index}`, title: tab.title || '',
      onclick: () => onSelect(tab.index),
    },
    h('span', {}, tab.label),
    tab.count ? h('span', { class: 'macro-card-badge' }, String(tab.count)) : null)),
    extra);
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

function addableTriggers(binding, sel) {
  const used = new Set(binding.triggers.filter((t) => !t.with).map((t) => t.on));
  const tapLike = used.has('press') || used.has('tap');
  const hasOthers = Object.keys(comboOptions(sel)).length > 0;
  return (ADDABLE[binding.kind] || ADDABLE.key).filter((on) => {
    if (on === 'combo') return hasOthers;
    if (on === 'press') return !tapLike;
    return !used.has(on);
  });
}

function addTrigger(on, sel) {
  const key = controlKey(sel);
  editBinding((b) => {
    if (on === 'combo') {
      const [addr, control] = Object.keys(comboOptions(sel))[0].split(':').map(Number);
      b.triggers.push({ on: 'press', actions: [], overlap: 'queue', repeat: null, with: { addr, control } });
    } else {
      // A hold or double tap needs the short press to wait and see
      if (on === 'hold' || on === 'doubleTap') b.triggers.forEach((t) => { if (t.on === 'press' && !t.with) t.on = 'tap'; });
      const pressLike = on === 'press' && b.triggers.some((t) => t.on === 'hold' || t.on === 'doubleTap');
      b.triggers.push({ on: pressLike ? 'tap' : on, actions: [], overlap: 'queue', repeat: null, with: null });
    }
    activeTab.set(key, b.triggers.length - 1);
  });
}

function addTriggerButton(binding, sel) {
  const choices = addableTriggers(binding, sel);
  if (!choices.length) return null;
  const button = h('button', {
    class: 'macro-card-tab add', type: 'button', title: 'Also react to…', 'aria-label': 'Add a trigger',
    'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-focus-key': 'tab:add',
    onclick: () => popover(button, (menu, close) => {
      menu.append(h('div', { class: 'macro-add-group' }, 'Also react to'));
      choices.forEach((on) => menu.append(h('button', {
        class: 'macro-add-item', type: 'button', role: 'menuitem',
        onclick: () => { close(); addTrigger(on, sel); },
      }, h('div', { class: 'macro-add-item-text' },
        h('span', { class: 'macro-add-item-label' }, ADD_LABELS[on]),
        h('span', { class: 'macro-add-hint' }, on === 'combo' ? 'Pressed while another control is held' : TRIGGER_HELP[on])))));
      menu.querySelector('.macro-add-item')?.focus();
    }, { className: 'macro-trigger-menu' }),
  }, icon('plus'));
  return button;
}

function triggerOrder(trigger) {
  if (trigger.with) return 100;
  const order = TRIGGERS.encoder.indexOf(trigger.on);
  return order < 0 ? 50 : order;
}

function triggerBody(binding, trigger, index, sel) {
  const key = controlKey(sel);
  const editTrigger = (fn) => editBinding((b) => fn(b.triggers[index]));
  const label = trigger.with ? 'combo' : (ADD_LABELS[trigger.on] || trigger.on).toLowerCase();
  const removable = binding.triggers.length > 1 || trigger.actions.length;
  const options = trigger.with ? comboOptions(sel) : null;
  const held = trigger.with ? `${trigger.with.addr}:${trigger.with.control}` : '';
  if (options && !(held in options)) options[held] = controlLabel(trigger.with.addr, trigger.with.control).label;
  return [
    h('div', { class: 'macro-card-head' },
      h('span', { class: 'macro-card-hint' }, trigger.with ? 'Pressed while another control is held' : (TRIGGER_HELP[trigger.on] || '')),
      testButton(trigger.actions),
      removable ? iconButton('trash', `Remove ${label}`, () => {
        activeTab.set(key, Math.max(0, index - 1));
        editBinding((b) => {
          b.triggers.splice(index, 1);
          // With no hold or double tap left, a tap may as well fire on press
          if (!b.triggers.some((t) => t.on === 'hold' || t.on === 'doubleTap')) {
            b.triggers.forEach((t) => { if (t.on === 'tap') t.on = 'press'; });
          }
        });
      }, { class: 'macro-icon-btn macro-card-remove' }) : null),
    trigger.with ? fieldGrid([cell('Held control', select(options, held, (value) => editTrigger((t) => {
      const [addr, control] = value.split(':').map(Number);
      t.with = { addr, control };
    }), { 'data-focus-key': `t${index}:with` }))]) : null,
    actionList((b) => b.triggers[index].actions, `${key}|t${index}`),
  ];
}

function triggerCard(binding, sel, foot = null) {
  const key = controlKey(sel);
  let active = activeTab.get(key) ?? 0;
  if (active >= binding.triggers.length || active < 0) active = 0;
  const tabs = binding.triggers
    .map((t, index) => ({
      index,
      label: t.with ? 'Combo' : (TAB_LABELS[t.on] || t.on),
      count: t.actions?.length || 0,
      title: t.with ? 'Pressed while holding another control' : TRIGGER_HELP[t.on],
      order: triggerOrder(t),
    }))
    .sort((a, b) => a.order - b.order || a.index - b.index);
  const strip = tabStrip(tabs, active, (index) => { activeTab.set(key, index); emit('ui'); }, 'Triggers', addTriggerButton(binding, sel));
  const trigger = binding.triggers[active];
  const body = trigger
    ? triggerBody(binding, trigger, active, sel)
    : h('p', { class: 'macro-card-empty' }, 'It does nothing yet. Add a trigger with +.');
  return card(strip, body, foot);
}

// The level dial the simple card can show: one change each way, the same
// size, and at most a mute on push. Anything more needs a tab per trigger.
function levelDial(binding) {
  const matched = detectDial(binding);
  if (!matched || !LEVEL_DIALS[matched.kind]) return null;
  const turns = (on) => binding.triggers.filter((t) => t.on === on && !t.with);
  if (turns('turnCw').length !== 1 || turns('turnCcw').length !== 1) return null;
  const [cwTrigger] = turns('turnCw');
  const [ccwTrigger] = turns('turnCcw');
  if (cwTrigger.actions.length !== 1 || ccwTrigger.actions.length !== 1) return null;
  const [cw] = cwTrigger.actions;
  const [ccw] = ccwTrigger.actions;
  if (cw.mode !== 'change' || ccw.mode !== 'change' || !cw.value || cw.value !== -ccw.value) return null;
  if (matched.kind === 'appVolume' && JSON.stringify(cw.app) !== JSON.stringify(ccw.app)) return null;
  const pushTrigger = binding.triggers.find((t) => (t.on === 'press' || t.on === 'tap') && !t.with);
  const extra = binding.triggers.some((t) => t !== cwTrigger && t !== ccwTrigger && t !== pushTrigger && t.actions.length);
  if (extra) return null;
  const pushActions = pushTrigger?.actions || [];
  const { mute } = LEVEL_DIALS[matched.kind];
  const mutes = pushActions.length === 1 && pushActions[0].type === mute && pushActions[0].mode === 'toggleMute';
  if (pushActions.length && !mutes) return null;
  return { ...matched, step: Math.abs(cw.value), reversed: cw.value < 0, mutes, app: cw.app };
}

// Under every simple dial: reverse it, or open a tab per trigger
function dialFoot(key, reversed, onReverse) {
  return [
    checkbox(reversed, onReverse, 'Reverse direction'),
    h('button', {
      class: 'macro-btn subtle small', type: 'button',
      onclick: () => { dialSteps.add(key); emit('ui'); },
    }, 'Edit each turn'),
  ];
}

// Presets whose turns are two fixed steps: reversing swaps them, and the
// push is the preset's or nothing
const SWAP_DIALS = {
  tracks: { title: 'Tracks', push: 'Play / pause' },
  zoom: { title: 'Zoom', push: 'Reset zoom' },
  undo: { title: 'Undo history', push: null },
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function swapDial(binding) {
  const matched = detectDial(binding);
  if (!matched || !SWAP_DIALS[matched.kind]) return null;
  const [presetCw, presetCcw, presetPush] = DIALS[matched.kind][1]();
  const turns = ['turnCw', 'turnCcw'].map((on) => binding.triggers.filter((t) => t.on === on && !t.with));
  if (turns.some((list) => list.length !== 1)) return null;
  const [cw, ccw] = turns.map(([t]) => t.actions);
  const reversed = same(cw, presetCcw) && same(ccw, presetCw);
  if (!reversed && !(same(cw, presetCw) && same(ccw, presetCcw))) return null;
  const pushTrigger = binding.triggers.find((t) => (t.on === 'press' || t.on === 'tap') && !t.with);
  const pushes = Boolean(pushTrigger?.actions.length);
  if (pushes && !(presetPush && same(pushTrigger.actions, presetPush))) return null;
  if (binding.triggers.some((t) => t !== turns[0][0] && t !== turns[1][0] && t !== pushTrigger && t.actions.length)) return null;
  return { kind: matched.kind, reversed, pushes };
}

function swapDialCard(binding, sel, dial) {
  const key = controlKey(sel);
  const { title, push } = SWAP_DIALS[dial.kind];
  const [presetCw, presetCcw, presetPush] = DIALS[dial.kind][1]();
  const setReversed = (reversed) => editBinding((b) => {
    b.triggers.find((t) => t.on === 'turnCw' && !t.with).actions = clone(reversed ? presetCcw : presetCw);
    b.triggers.find((t) => t.on === 'turnCcw' && !t.with).actions = clone(reversed ? presetCw : presetCcw);
  });
  const setPush = (on) => editBinding((b) => {
    const index = b.triggers.findIndex((t) => (t.on === 'press' || t.on === 'tap') && !t.with);
    if (!on) {
      if (index >= 0) b.triggers.splice(index, 1);
    } else if (index >= 0) {
      b.triggers[index].actions = clone(presetPush);
    } else {
      const waits = b.triggers.some((t) => t.on === 'hold' || t.on === 'doubleTap');
      b.triggers.push({ on: waits ? 'tap' : 'press', actions: clone(presetPush), overlap: 'queue', repeat: null, with: null });
    }
  });
  return card(null, [
    cardHead(DIAL_TILES[dial.kind][1], title),
    push ? fieldGrid([cell('Push', select({ preset: push, none: 'Nothing' }, dial.pushes ? 'preset' : 'none', (value) => setPush(value === 'preset'),
      { 'data-focus-key': 'dialPush' }))]) : null,
  ], dialFoot(key, dial.reversed, setReversed));
}

// The scroll dial the simple card can show: one axis, the same lines each
// way, and no other steps
function scrollDial(binding) {
  if (detectDial(binding)?.kind !== 'scroll') return null;
  const turns = ['turnCw', 'turnCcw'].map((on) => binding.triggers.filter((t) => t.on === on && !t.with));
  if (turns.some((list) => list.length !== 1 || list[0].actions.length !== 1)) return null;
  const [cw, ccw] = turns.map(([t]) => t.actions[0]);
  const axis = cw.y ? 'y' : 'x';
  const other = axis === 'y' ? 'x' : 'y';
  if (!cw[axis] || cw[other] || ccw[other] || ccw[axis] !== -cw[axis]) return null;
  if (binding.triggers.some((t) => !turns.some(([turn]) => turn === t) && t.actions.length)) return null;
  return { kind: 'scroll', axis, step: Math.abs(cw[axis]), reversed: cw[axis] < 0 };
}

function scrollDialCard(binding, sel, dial) {
  const key = controlKey(sel);
  // Turning right scrolls down, or right; reversed, the other way
  const setTurns = (axis, step, reversed, coalesce) => editBinding((b) => {
    const value = reversed ? -step : step;
    ['turnCw', 'turnCcw'].forEach((on, i) => {
      const action = b.triggers.find((t) => t.on === on && !t.with).actions[0];
      action.x = 0;
      action.y = 0;
      action[axis] = i === 0 ? value : -value;
    });
  }, coalesce ? { coalesce } : undefined);
  return card(null, [
    cardHead('mouse', 'Scroll'),
    fieldGrid([
      cell('Direction', select({ y: 'Vertical', x: 'Horizontal' }, dial.axis, (axis) => setTurns(axis, dial.step, dial.reversed),
        { 'data-focus-key': 'dialAxis' })),
      cell('Lines per click', numberInput(dial.step, (v) => setTurns(dial.axis, Math.max(1, Math.min(50, Math.round(Math.abs(v)))), dial.reversed, 'dialStep'),
        { min: 1, max: 50, 'data-focus-key': 'dialStep' })),
    ]),
  ], dialFoot(key, dial.reversed, (on) => setTurns(dial.axis, dial.step, on)));
}

function levelDialCard(binding, sel, dial) {
  const key = controlKey(sel);
  const { title, mute } = LEVEL_DIALS[dial.kind];
  const turnActions = (b) => ['turnCw', 'turnCcw'].map((on) => b.triggers.find((t) => t.on === on && !t.with).actions[0]);
  const setTurns = (step, reversed, coalesce) => editBinding((b) => {
    const [cw, ccw] = turnActions(b);
    cw.value = reversed ? -step : step;
    ccw.value = -cw.value;
  }, coalesce ? { coalesce } : undefined);
  const setPush = (mutes) => editBinding((b) => {
    const index = b.triggers.findIndex((t) => (t.on === 'press' || t.on === 'tap') && !t.with);
    if (!mutes) {
      if (index >= 0) b.triggers.splice(index, 1);
      return;
    }
    const action = { type: mute, mode: 'toggleMute', value: 0, ...(mute === 'appVolume' ? { app: turnActions(b)[0].app } : {}) };
    if (index >= 0) b.triggers[index].actions = [action];
    else {
      const waits = b.triggers.some((t) => t.on === 'hold' || t.on === 'doubleTap');
      b.triggers.push({ on: waits ? 'tap' : 'press', actions: [action], overlap: 'queue', repeat: null, with: null });
    }
  });
  return card(null, [
    cardHead(DIAL_TILES[dial.kind][1], title),
    dial.kind === 'appVolume' ? appChoice(dial.app, (picked) => editBinding((b) => {
      turnActions(b).forEach((a) => { a.app = picked; });
      b.triggers.forEach((t) => t.actions.forEach((a) => { if (a.type === 'appVolume') a.app = picked; }));
    })) : null,
    fieldGrid([
      cell('Step per click', unitInput(dial.step, (v) => setTurns(Math.max(1, Math.min(100, Math.round(Math.abs(v)))), dial.reversed, 'dialStep'), '%',
        { min: 1, max: 100, 'data-focus-key': 'dialStep' })),
      mute ? cell('Push', select({ mute: 'Mute / unmute', none: 'Nothing' }, dial.mutes ? 'mute' : 'none', (value) => setPush(value === 'mute'),
        { 'data-focus-key': 'dialPush' })) : null,
    ]),
  ], dialFoot(key, dial.reversed, (on) => setTurns(dial.step, on)));
}

function dialGrid(binding, sel) {
  const matched = detectDial(binding);
  return presetGrid('Dial', Object.entries(DIALS).map(([kind]) => {
    const [label, glyph] = DIAL_TILES[kind];
    const selected = matched?.kind === kind;
    const app = selected && kind === 'appVolume' ? matched.app : null;
    return {
      id: kind, label, icon: glyph, selected,
      sub: app ? (isFrontApp(app) ? 'App in front' : app.name || app.mac || app.win) : null,
      onclick: () => {
        dialSteps.delete(controlKey(sel));
        if (kind === 'appVolume') {
          openAppPicker({
            title: 'Which app’s volume?',
            frontOption: true,
            onPick: (picked) => editBinding((b) => makeDial(b, kind, picked)),
          });
        } else if (!selected) {
          editBinding((b) => makeDial(b, kind));
        }
      },
    };
  }), 'dial');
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
    h('span', { class: 'macro-action-badge', 'data-tone': 'pink' }, icon(glyph)),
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
      testButton(zone.actions),
      zones.length > 1 ? iconButton('trash', `Remove zone ${active + 1}`, () => {
        activeTab.set(key, Math.max(0, active - 1));
        editBinding((b) => { b.value.zones.splice(active, 1); });
      }, { class: 'macro-icon-btn macro-card-remove' }) : null),
    fieldGrid([
      cell('From', unitInput(percent(zone.from), (v) => edit((z) => { z.from = raw(v); }, `z${active}f`), '%', { min: 0, max: 100, 'data-focus-key': `z${active}f` })),
      cell('To', unitInput(percent(zone.to), (v) => edit((z) => { z.to = raw(v); }, `z${active}t`), '%', { min: 0, max: 100, 'data-focus-key': `z${active}t` })),
    ]),
    actionList((b) => b.value.zones[active].actions, `${key}|z${active}`),
  ];
}

function valueCard(binding, sel) {
  const key = controlKey(sel);
  const target = binding.value?.type || 'none';
  const invert = checkbox(binding.invert, (on) => editBinding((b) => { b.invert = on; }), 'Reverse direction');
  if (target === 'none') {
    return card(null, h('p', { class: 'macro-card-empty' },
      `Pick what the ${sel.kind} drives. Zones run steps at points along its travel.`));
  }
  if (target === 'zones') {
    const zones = binding.value.zones;
    let active = activeTab.get(key) ?? 0;
    if (active >= zones.length || active < 0) active = 0;
    return card(
      zoneStrip(zones, active, (index) => { activeTab.set(key, index); emit('ui'); }),
      zoneBody(binding, sel, active),
      [
        invert,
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
  if (target === 'midiCc') {
    return card(null, [
      cardHead('midi', 'MIDI CC', 'Sends 0–127 as it moves'),
      fieldGrid([
        cell('Controller', numberInput(binding.value.cc, (v) => editBinding((b) => { b.value.cc = Math.max(0, Math.min(127, Math.round(v))); }, { coalesce: 'cc' }),
          { min: 0, max: 127, 'data-focus-key': 'cc' })),
        cell('Channel', numberInput(binding.value.channel, (v) => editBinding((b) => { b.value.channel = Math.max(1, Math.min(16, Math.round(v))); }, { coalesce: 'ch' }),
          { min: 1, max: 16, 'data-focus-key': 'ch' })),
      ]),
      travelBar(binding.invert, '0', '127'),
    ], invert);
  }
  const front = target === 'appVolume' && isFrontApp(binding.value.app);
  const hint = target === 'brightness' ? 'Follows its position'
    : front ? 'Sets whichever app is in front; up also unmutes'
      : 'Follows its position; up also unmutes';
  return card(null, [
    cardHead(LEVEL_ICONS[target], VALUE_TARGETS[target], hint),
    target === 'appVolume' ? appChoice(binding.value.app, (picked) => editBinding((b) => { b.value.app = picked; })) : null,
    travelBar(binding.invert, '0%', '100%'),
  ], invert);
}

function valueGrid(binding, sel) {
  const target = binding.value?.type || 'none';
  const setTarget = (type) => editBinding((b) => {
    if (type === 'none') b.value = null;
    else if (type === 'midiCc') b.value = { type, channel: sel.addr, cc: sel.control };
    else if (type === 'appVolume') b.value = { type, app: FRONT() };
    else if (type === 'zones') b.value = { type, zones: evenZones(3) };
    else b.value = { type };
  });
  return presetGrid('Drives', Object.entries(VALUE_TILES).map(([type, [label, glyph]]) => ({
    id: type, label, icon: glyph, selected: target === type,
    // Picking the one it has already would throw away its zones or app
    onclick: () => { if (target !== type) setTarget(type); },
  })), 'valueTarget');
}

// ---------------------------------------------------------------------------
// Options, paste, inherited
// ---------------------------------------------------------------------------

function moreOptions(binding, sel, own) {
  const plat = platform();
  const ons = new Set(binding.triggers.map((t) => t.on));
  const press = binding.triggers.find((t) => t.on === 'press' && !t.with);
  const overlap = binding.triggers[0]?.overlap || 'queue';
  const analog = sel.kind === 'pot' || sel.kind === 'fader';
  return h('details', {
    class: 'macro-more macro-more-options', open: moreOpen,
    ontoggle: (event) => { moreOpen = event.target.open; },
  },
  h('summary', {}, analog ? 'Options' : 'Behavior & options'),
  h('div', { class: 'macro-more-body' },
    analog ? null : field('If triggered again while running', select(OVERLAPS, overlap,
      (value) => editBinding((b) => b.triggers.forEach((t) => { t.overlap = value; })), { 'data-focus-key': 'overlap' })),
    press ? checkbox(Boolean(press.repeat), (on) => editBinding((b) => {
      const t = b.triggers.find((x) => x.on === 'press' && !x.with);
      t.repeat = on ? { delayMs: 400, intervalMs: 80 } : null;
    }), 'Auto-repeat while held down') : null,
    h('div', { class: 'macro-row' },
      ons.has('hold') ? field('Hold threshold (ms)', numberInput(binding.holdMs, (v) => editBinding((b) => { b.holdMs = Math.max(100, Math.round(v)); }, { coalesce: 'holdMs' }), { min: 100, step: 50, 'data-focus-key': 'holdMs' })) : null,
      ons.has('doubleTap') ? field('Double-tap window (ms)', numberInput(binding.doubleTapMs, (v) => editBinding((b) => { b.doubleTapMs = Math.max(80, Math.round(v)); }, { coalesce: 'doubleTapMs' }), { min: 80, step: 10, 'data-focus-key': 'doubleTapMs' })) : null),
    binding.kind === 'encoder' ? checkbox(binding.acceleration, (on) => editBinding((b) => { b.acceleration = on; }), 'Accelerate when turned quickly') : null,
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
    iconButton('back', 'Back to all controls', () => { store.selection = null; emit('ui'); }, { class: 'macro-icon-btn macro-back-btn' }),
    h('span', { class: 'macro-kind-badge', 'aria-hidden': 'true' }, icon(KIND_ICONS[sel.kind] || 'macro')),
    h('div', { class: 'macro-binding-title' },
      h('div', { class: 'macro-binding-title-row' },
        h('h3', {}, label),
        store.layer ? h('span', { class: 'macro-chip small' }, store.layer) : null),
      h('span', { class: 'macro-binding-module' }, `${moduleName} · ${profileName(profile())}`)),
    own ? h('button', {
      class: 'macro-btn subtle small danger macro-remove-macro', type: 'button', title: 'Remove this control’s macro',
      onclick: removeBinding,
    }, icon('trash'), 'Remove') : null,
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

  const dial = binding.kind === 'encoder' ? levelDial(binding) || scrollDial(binding) || swapDial(binding) : null;
  const stepsOpen = dialSteps.has(controlKey(sel));
  const backToDial = dial && stepsOpen ? h('button', {
    class: 'macro-btn subtle small', type: 'button',
    onclick: () => { dialSteps.delete(controlKey(sel)); emit('ui'); },
  }, 'Back to simple dial') : null;
  let body;
  if (analog) body = [valueGrid(binding, sel), valueCard(binding, sel)];
  else if (binding.kind !== 'encoder') body = triggerCard(binding, sel);
  else if (!dial || stepsOpen) body = [dialGrid(binding, sel), triggerCard(binding, sel, backToDial)];
  else {
    const dialCard = dial.kind === 'scroll' ? scrollDialCard : SWAP_DIALS[dial.kind] ? swapDialCard : levelDialCard;
    body = [dialGrid(binding, sel), dialCard(binding, sel, dial)];
  }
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
      h('span', { class: 'macro-action-badge small', 'data-tone': 'purple' }, icon('sparkles')),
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
