// The editor for one control: Apple Shortcuts-style trigger tabs, unified
// encoder Dial cards, visual analog target cards, and Mad-Libs action flows.
// A control with nothing set shows a blank binding that is saved on the first edit.
import { actionList, appChoice, setBindingSource } from './action-list.js';
import { openAppPicker } from './app-picker.js';
import { DIALS, OVERLAPS, VALUE_TARGETS, describeAction, describeBinding, detectDial, isFrontApp, makeDial } from './catalog.js';
import { addressForModelId, controlLabel, controlsForAddress, controlsForRecord, visibleRecords } from './controls.js';
import { checkbox, field, h, icon, iconButton, numberInput, select, textInput } from './dom.js';
import {
  DEFAULT_PROFILE, api, editBinding, effectiveBinding, emit, findBinding, mutate, newBinding,
  platform, profile, profileName, store,
} from './store.js';
import { templateBindings, templateForApp } from './templates.js';

let clipboard = null;
let moreOpen = false;
// Which trigger index is focused per control ("profile|layer|addr:control" -> index)
const activeTriggerByControl = new Map();
// Whether an encoder with a Dial preset is in "Customize steps" mode
const customDialExpanded = new Set();

const TEST_DELAY_S = 3;
// Actions that land in whatever app is in front: testing them waits so the
// user can switch to that app first
const NEEDS_TARGET = new Set(['keys', 'holdKeys', 'keyDown', 'keyUp', 'text', 'mouseClick', 'mouseScroll', 'mouseMove']);

const TITLES = {
  press: 'When pressed',
  tap: 'When tapped',
  release: 'When released',
  hold: 'When held',
  doubleTap: 'When double-tapped',
  turnCw: 'Turn right',
  turnCcw: 'Turn left',
  pushTurnCw: 'Push and turn right',
  pushTurnCcw: 'Push and turn left',
};

const TAB_LABELS = {
  press: 'Press',
  tap: 'Tap',
  release: 'Release',
  hold: 'Hold',
  doubleTap: 'Double tap',
  turnCw: '↻ Turn right',
  turnCcw: '↺ Turn left',
  pushTurnCw: 'Push + ↻',
  pushTurnCcw: 'Push + ↺',
};

// What can be added to a control, as chips in the trigger bar
const EXTRA = {
  key: [['hold', 'Hold'], ['doubleTap', 'Double tap'], ['release', 'Release'], ['combo', 'Combo']],
  encoder: [['press', 'Press'], ['hold', 'Hold'], ['doubleTap', 'Double tap'], ['pushTurnCw', 'Push + turn right'], ['pushTurnCcw', 'Push + turn left']],
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function shown() {
  const sel = store.selection;
  if (!sel) return null;
  return findBinding(store.profileId, sel.addr, sel.control) || null;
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

function applyDial(kind, app) {
  editBinding((b) => makeDial(b, kind, app));
}

function dialPresets(binding, controlKey) {
  const plat = platform();
  const turns = binding.triggers.filter((t) => (t.on === 'turnCw' || t.on === 'turnCcw') && !t.with);
  const empty = turns.every((t) => !t.actions.length);
  const matched = detectDial(binding);
  const isCustomOpen = customDialExpanded.has(controlKey);

  const chips = h('div', { class: `macro-dials${empty ? '' : ' compact'}` },
    h('span', { class: 'macro-field-label' }, empty ? 'Make it a dial for' : 'Dial preset'),
    h('div', { class: 'macro-chip-row' },
      Object.entries(DIALS).map(([kind, [label]]) => {
        const active = matched?.kind === kind;
        return h('button', {
          class: `macro-chip${active ? ' selected' : ''}`, type: 'button',
          'aria-pressed': String(active),
          onclick: () => {
            if (kind !== 'appVolume') { applyDial(kind); return; }
            openAppPicker({
              title: 'Which app’s volume?',
              frontOption: true,
              onPick: (app) => applyDial(kind, app),
            });
          },
        }, icon('dial'), label);
      })));

  if (!matched) return { chips, summaryCard: null, hideTriggers: false };

  const cw = binding.triggers.find((t) => t.on === 'turnCw' && !t.with)?.actions?.[0];
  const ccw = binding.triggers.find((t) => t.on === 'turnCcw' && !t.with)?.actions?.[0];
  const push = binding.triggers.find((t) => (t.on === 'press' || t.on === 'tap') && !t.with)?.actions?.[0];

  const summaryCard = h('div', { class: 'macro-dial-card' },
    h('div', { class: 'macro-dial-card-head' },
      h('span', { class: 'macro-action-badge', 'data-tone': 'pink' }, icon('dial')),
      h('div', { class: 'macro-dial-card-title' },
        h('strong', {}, `${matched.label} Dial`),
        h('span', { class: 'macro-note' }, [
          cw ? `↻ ${describeAction(cw, plat)}` : null,
          ccw ? `↺ ${describeAction(ccw, plat)}` : null,
          push ? `Push: ${describeAction(push, plat)}` : null,
        ].filter(Boolean).join('  ·  '))),
      h('button', {
        class: 'macro-btn subtle small', type: 'button',
        onclick: () => {
          if (isCustomOpen) customDialExpanded.delete(controlKey);
          else customDialExpanded.add(controlKey);
          emit('ui');
        },
      }, isCustomOpen ? 'Done customizing' : 'Customize steps…')));

  return { chips, summaryCard, hideTriggers: !isCustomOpen };
}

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
  const options = { '': 'another control…' };
  visibleRecords().forEach((record) => {
    controlsForRecord(record).forEach((c) => {
      if (c.kind !== 'key' && c.kind !== 'encoder') return;
      if (c.addr === sel.addr && c.control === sel.control) return;
      options[`${c.addr}:${c.control}`] = `${c.modelName} · ${c.label}`;
    });
  });
  return options;
}

function section(binding, trigger, index, sel) {
  const editTrigger = (fn) => editBinding((b) => fn(b.triggers[index]));
  const title = trigger.with
    ? h('div', { class: 'macro-section-title' }, 'When pressed with ',
      select(comboOptions(sel), `${trigger.with.addr}:${trigger.with.control}`, (value) => editTrigger((t) => {
        const [addr, control] = value.split(':').map(Number);
        t.with = value ? { addr, control } : { addr: 0, control: 0 };
      }), { class: 'macro-select macro-inline-select', 'aria-label': 'Held control', 'data-focus-key': `t${index}:with` }))
    : h('h4', { class: 'macro-section-title' }, TITLES[trigger.on] || trigger.on);
  return h('section', { class: 'macro-trigger' },
    h('header', { class: 'macro-trigger-head' },
      title,
      testButton(trigger.actions),
      binding.triggers.length > 1 || trigger.actions.length ? iconButton('close', `Remove “${TITLES[trigger.on]}”`, () => editBinding((b) => {
        b.triggers.splice(index, 1);
        // With no hold or double tap left, a tap may as well fire on press
        if (!b.triggers.some((t) => t.on === 'hold' || t.on === 'doubleTap')) {
          b.triggers.forEach((t) => { if (t.on === 'tap') t.on = 'press'; });
        }
      })) : null),
    actionList((b) => b.triggers[index].actions, `${store.profileId}|${store.layer}|${sel.addr}:${sel.control}|t${index}`));
}

function triggerTabsBar(binding, activeIndex, onSelectTrigger, controlKey) {
  const tabs = binding.triggers.map((t, i) => {
    const label = t.with ? 'Combo' : (TAB_LABELS[t.on] || t.on);
    const count = t.actions?.length || 0;
    const isSelected = i === activeIndex;
    return h('button', {
      class: `macro-trigger-tab${isSelected ? ' selected' : ''}${count ? ' has-actions' : ''}`,
      type: 'button',
      role: 'tab',
      'aria-selected': String(isSelected),
      onclick: () => onSelectTrigger(i),
    },
    h('span', {}, label),
    count ? h('span', { class: 'macro-trigger-badge' }, String(count)) : null);
  });

  // Also-on chips to add more triggers in one click
  const used = new Set(binding.triggers.filter((t) => !t.with).map((t) => t.on));
  const tapLike = used.has('press') || used.has('tap');
  const choices = (EXTRA[binding.kind] || []).filter(([on]) => on === 'combo' || !used.has(on) && !(on === 'press' && tapLike));
  if (binding.kind === 'key' && !tapLike) choices.unshift(['press', 'Press']);

  const addChips = choices.length ? h('div', { class: 'macro-add-triggers' },
    h('span', { class: 'macro-field-label' }, 'Also on'),
    choices.map(([on, label]) => h('button', {
      class: 'macro-chip', type: 'button',
      onclick: () => {
        editBinding((b) => {
          if (on === 'combo') {
            const other = Object.keys(comboOptions(store.selection)).find(Boolean);
            const [addr, control] = (other || '0:0').split(':').map(Number);
            b.triggers.push({ on: 'press', actions: [], overlap: 'queue', repeat: null, with: { addr, control } });
            return;
          }
          // A hold or double tap needs the short press to wait and see
          if (on === 'hold' || on === 'doubleTap') b.triggers.forEach((t) => { if (t.on === 'press' && !t.with) t.on = 'tap'; });
          const pressLike = on === 'press' && b.triggers.some((t) => t.on === 'hold' || t.on === 'doubleTap');
          b.triggers.push({ on: pressLike ? 'tap' : on, actions: [], overlap: 'queue', repeat: null, with: null });
        });
      },
    }, icon('plus'), label))) : null;

  return h('div', { class: 'macro-trigger-bar-wrap' },
    binding.triggers.length > 1 ? h('div', { class: 'macro-trigger-tabs', role: 'tablist', 'aria-label': 'Triggers' }, ...tabs) : null,
    addChips);
}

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
  h('summary', {}, 'Behavior & options'),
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
      h('button', { class: 'macro-btn subtle small', type: 'button', disabled: !own, onclick: () => { clipboard = clone(binding); emit('ui'); } }, icon('copy'), 'Copy macro'),
      h('button', {
        class: 'macro-btn subtle small', type: 'button', disabled: !pasteFits(sel),
        title: clipboard ? describeBinding(clipboard, plat) : '',
        onclick: () => mutate(() => {
          const p = profile();
          p.bindings = p.bindings.filter((b) => !(b.addr === sel.addr && b.control === sel.control && (b.layer || '') === store.layer));
          p.bindings.push({ ...clone(clipboard), addr: sel.addr, control: sel.control, layer: store.layer, kind: sel.kind });
        }),
      }, icon('paste'), 'Paste'),
      h('button', { class: 'macro-btn subtle small danger', type: 'button', disabled: !own, onclick: removeBinding }, icon('trash'), 'Clear control'))));
}

function keyEditor(binding, sel) {
  const controlKey = `${store.profileId}|${store.layer}|${sel.addr}:${sel.control}`;
  let dialInfo = null;
  if (binding.kind === 'encoder') {
    dialInfo = dialPresets(binding, controlKey);
  }

  const count = binding.triggers.length;
  let activeIdx = activeTriggerByControl.get(controlKey) ?? 0;
  if (activeIdx >= count || activeIdx < 0) activeIdx = 0;

  const setTrigger = (idx) => {
    activeTriggerByControl.set(controlKey, idx);
    emit('ui');
  };

  if (dialInfo?.hideTriggers) {
    return [
      dialInfo.chips,
      dialInfo.summaryCard,
      triggerTabsBar(binding, activeIdx, (idx) => {
        customDialExpanded.add(controlKey);
        setTrigger(idx);
      }, controlKey),
    ];
  }

  return [
    dialInfo?.chips,
    dialInfo?.summaryCard,
    triggerTabsBar(binding, activeIdx, setTrigger, controlKey),
    binding.triggers[activeIdx] ? section(binding, binding.triggers[activeIdx], activeIdx, sel) : null,
  ];
}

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

function valueEditor(binding, sel) {
  const target = binding.value?.type || 'none';
  const setTarget = (type) => editBinding((b) => {
    if (type === 'none') b.value = null;
    else if (type === 'midiCc') b.value = { type, channel: sel.addr, cc: sel.control };
    else if (type === 'appVolume') b.value = { type, app: FRONT() };
    else if (type === 'zones') b.value = { type, zones: evenZones(3) };
    else b.value = { type };
  });
  const parts = [
    h('div', { class: 'macro-field' },
      h('span', { class: 'macro-field-label' }, 'What this control drives'),
      h('div', { class: 'macro-chip-row', role: 'group', 'aria-label': 'Controls' },
        Object.entries(VALUE_TARGETS).map(([type, label]) => h('button', {
          class: `macro-chip${target === type ? ' selected' : ''}`, type: 'button', 'aria-pressed': String(target === type),
          'data-focus-key': `valueTarget:${type}`,
          onclick: () => setTarget(type),
        }, label)))),
  ];
  if (target === 'appVolume') {
    parts.push(appChoice(binding.value.app, (picked) => editBinding((b) => { b.value.app = picked; })));
  }
  if (target === 'midiCc') {
    parts.push(h('div', { class: 'macro-row' },
      field('Channel', numberInput(binding.value.channel, (v) => editBinding((b) => { b.value.channel = Math.max(1, Math.min(16, Math.round(v))); }, { coalesce: 'ch' }), { min: 1, max: 16, 'data-focus-key': 'ch' })),
      field('Controller', numberInput(binding.value.cc, (v) => editBinding((b) => { b.value.cc = Math.max(0, Math.min(127, Math.round(v))); }, { coalesce: 'cc' }), { min: 0, max: 127, 'data-focus-key': 'cc' }))));
  }
  if (target === 'zones') {
    const zones = binding.value.zones;
    parts.push(h('p', { class: 'macro-note' }, 'Moving into a zone runs its shortcut flow once.'));
    zones.forEach((zone, i) => {
      parts.push(h('section', { class: 'macro-trigger' },
        h('header', { class: 'macro-trigger-head' },
          h('span', { class: 'macro-zone-title' }, `Zone ${i + 1}`),
          numberInput(percent(zone.from), (v) => editBinding((b) => { b.value.zones[i].from = raw(v); }, { coalesce: `z${i}f` }), { min: 0, max: 100, 'aria-label': 'From percent', 'data-focus-key': `z${i}f` }),
          h('span', {}, '–'),
          numberInput(percent(zone.to), (v) => editBinding((b) => { b.value.zones[i].to = raw(v); }, { coalesce: `z${i}t` }), { min: 0, max: 100, 'aria-label': 'To percent', 'data-focus-key': `z${i}t` }),
          h('span', {}, '%'),
          testButton(zone.actions),
          zones.length > 1 ? iconButton('trash', 'Remove zone', () => editBinding((b) => { b.value.zones.splice(i, 1); })) : null),
        actionList((b) => b.value.zones[i].actions, `${store.profileId}|${store.layer}|${sel.addr}:${sel.control}|z${i}`)));
    });
    parts.push(h('div', { class: 'macro-row' },
      h('button', { class: 'macro-btn subtle', type: 'button', onclick: () => editBinding((b) => { b.value.zones.push({ from: 120, to: 127, actions: [] }); }) }, icon('plus'), 'Add zone'),
      h('button', { class: 'macro-btn subtle', type: 'button', onclick: () => editBinding((b) => { b.value.zones = evenZones(b.value.zones.length); }) }, 'Space evenly')));
  }
  if (target !== 'none') parts.push(checkbox(binding.invert, (on) => editBinding((b) => { b.invert = on; }), 'Reverse direction'));
  if (target === 'volume' || target === 'micVolume' || target === 'appVolume') {
    parts.push(h('p', { class: 'macro-note' }, target === 'appVolume' && isFrontApp(binding.value.app)
      ? 'Sets whichever app is in front; turning it up also unmutes.'
      : 'Follows the control’s position; turning it up also unmutes.'));
  }
  return parts;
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
  const plat = platform();
  const { binding: effective, inherited } = effectiveBinding(sel.addr, sel.control);
  const own = shown();
  const binding = own || newBinding(sel.addr, sel.control, sel.kind);
  setBindingSource(() => shown() || binding);
  const { label, moduleName } = controlLabel(sel.addr, sel.control);

  const header = h('div', { class: 'macro-binding-head' },
    iconButton('back', 'Back to all controls', () => { store.selection = null; emit('ui'); }, { class: 'macro-icon-btn macro-back-btn' }),
    h('div', { class: 'macro-binding-title' },
      h('div', { class: 'macro-binding-title-row' },
        h('h3', {}, label),
        store.layer ? h('span', { class: 'macro-chip small' }, store.layer) : null),
      h('span', { class: 'macro-binding-module' }, `${moduleName} · ${profileName(profile())}`)),
    iconButton('close', 'Done', () => { store.selection = null; emit('ui'); }));

  if (inherited && !own) return h('div', { class: 'macro-binding' }, header, inheritedView(effective));

  // Apple Shortcuts-style inline custom title right under the header
  const nameBar = h('div', { class: 'macro-shortcut-name-bar' },
    icon('sparkles'),
    textInput(binding.name, (value) => editBinding((b) => { b.name = value; }, { coalesce: 'name' }), {
      class: 'macro-input macro-shortcut-name-input',
      placeholder: `Shortcut name (${describeBinding(binding, plat) || 'optional'})…`,
      'aria-label': 'Shortcut name',
      'data-focus-key': 'name',
      maxlength: 40,
    }));

  const body = sel.kind === 'pot' || sel.kind === 'fader' ? valueEditor(binding, sel) : keyEditor(binding, sel);
  return h('div', { class: 'macro-binding' }, header, nameBar, body, moreOptions(binding, sel, own));
}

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
        h('p', {}, `Fill empty keys with ${ Math.min(freeCount, template.keys.length) } common ${template.app.name} shortcuts.`))),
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
        h('strong', {}, 'Click a control on the 3D model — or press one on your Macropad'),
        h('p', {}, 'Keys, encoders, pots and faders all open their shortcut flow immediately.'))),
    rows.length ? list : null);
}

export function keyControlsOf(addr) {
  return controlsForAddress(addr).filter((c) => c.kind === 'key');
}
