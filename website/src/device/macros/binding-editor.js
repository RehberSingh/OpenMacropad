// The editor for one control: its name, its triggers and their actions for a
// key or encoder, or what a pot or fader drives. A control with nothing set
// shows a blank binding that is saved on the first edit.
import { actionList, setBindingSource } from './action-list.js';
import { openAppPicker } from './app-picker.js';
import {
  OVERLAPS, TRIGGERS, TRIGGER_HELP, TRIGGER_LABELS, VALUE_TARGETS, describeBinding,
} from './catalog.js';
import { controlLabel, controlsForAddress, visibleRecords, controlsForRecord } from './controls.js';
import { checkbox, field, h, icon, iconButton, numberInput, select, textInput } from './dom.js';
import {
  DEFAULT_PROFILE, api, editBinding, effectiveBinding, emit, findBinding, mutate, newBinding,
  platform, profile, store,
} from './store.js';

let clipboard = null;
const TEST_DELAY_MS = 3000;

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

function testButtons(actions) {
  return h('div', { class: 'macro-test' },
    h('button', {
      class: 'macro-btn subtle', type: 'button', title: 'Run these actions now', disabled: !actions.length,
      onclick: () => api.test(actions, 0),
    }, icon('play'), 'Test'),
    h('button', {
      class: 'macro-btn subtle', type: 'button', disabled: !actions.length,
      title: 'Three seconds to switch to the app it is meant for',
      onclick: (event) => {
        const button = event.currentTarget;
        api.test(actions, TEST_DELAY_MS);
        let left = TEST_DELAY_MS / 1000;
        button.disabled = true;
        button.lastChild.textContent = `${left}…`;
        const timer = setInterval(() => {
          left -= 1;
          if (left <= 0 || !button.isConnected) {
            clearInterval(timer);
            button.disabled = false;
            button.lastChild.textContent = 'Test in 3 s';
          } else {
            button.lastChild.textContent = `${left}…`;
          }
        }, 1000);
      },
    }, icon('play'), h('span', {}, 'Test in 3 s')));
}

// Controls that can be held for a combo: the others on the modules on screen
function comboOptions(sel) {
  const options = { '': 'Choose a control…' };
  visibleRecords().forEach((record) => {
    controlsForRecord(record).forEach((c) => {
      if (c.kind !== 'key' && c.kind !== 'encoder') return;
      if (c.addr === sel.addr && c.control === sel.control) return;
      options[`${c.addr}:${c.control}`] = `${c.modelName} · ${c.label}${c.kind === 'encoder' ? ' push' : ''}`;
    });
  });
  return options;
}

function triggerCard(binding, trigger, index, sel) {
  const path = `t${index}`;
  const editTrigger = (fn, coalesce) => editBinding((b) => fn(b.triggers[index]), coalesce ? { coalesce } : undefined);
  const isPress = trigger.on === 'press';
  const options = Object.fromEntries((TRIGGERS[binding.kind] || []).map((on) => [on, TRIGGER_LABELS[on]]));
  const combo = isPress && trigger.with;
  const detailsOpen = store.openTriggerOptions?.has(path);
  return h('section', { class: 'macro-trigger' },
    h('header', { class: 'macro-trigger-head' },
      select(options, trigger.on, (on) => editTrigger((t) => { t.on = on; if (on !== 'press') { t.with = null; t.repeat = null; } }), {
        class: 'macro-select macro-trigger-select', 'aria-label': 'When', 'data-focus-key': `${path}:on`,
      }),
      h('span', { class: 'macro-trigger-help' }, combo ? 'While another control is held' : TRIGGER_HELP[trigger.on]),
      iconButton('gear', 'Trigger options', () => {
        store.openTriggerOptions ||= new Set();
        if (detailsOpen) store.openTriggerOptions.delete(path); else store.openTriggerOptions.add(path);
        emit('ui');
      }, { 'aria-expanded': String(Boolean(detailsOpen)), class: `macro-icon-btn${detailsOpen ? ' on' : ''}` }),
      iconButton('trash', 'Remove trigger', () => editBinding((b) => { b.triggers.splice(index, 1); }))),
    detailsOpen ? h('div', { class: 'macro-trigger-options' },
      field('If it fires again while running', select(OVERLAPS, trigger.overlap || 'queue', (overlap) => editTrigger((t) => { t.overlap = overlap; }), { 'data-focus-key': `${path}:overlap` })),
      isPress ? h('div', { class: 'macro-option-group' },
        checkbox(Boolean(trigger.repeat), (on) => editTrigger((t) => { t.repeat = on ? { delayMs: 400, intervalMs: 80 } : null; }), 'Repeat while held'),
        trigger.repeat ? h('div', { class: 'macro-row' },
          field('First repeat after (ms)', numberInput(trigger.repeat.delayMs, (v) => editTrigger((t) => { t.repeat.delayMs = Math.max(0, Math.round(v)); }, `${path}:rd`), { min: 0, step: 10, 'data-focus-key': `${path}:rd` })),
          field('Then every (ms)', numberInput(trigger.repeat.intervalMs, (v) => editTrigger((t) => { t.repeat.intervalMs = Math.max(10, Math.round(v)); }, `${path}:ri`), { min: 10, step: 10, 'data-focus-key': `${path}:ri` }))) : null) : null,
      isPress ? field('Combo: only while this is held', select(comboOptions(sel), trigger.with ? `${trigger.with.addr}:${trigger.with.control}` : '', (value) => editTrigger((t) => {
        if (!value) { t.with = null; return; }
        const [addr, control] = value.split(':').map(Number);
        t.with = { addr, control };
      }), { 'data-focus-key': `${path}:with` }), 'The held control then skips its own tap and release.') : null) : null,
    actionList((b) => b.triggers[index].actions, `${store.profileId}|${store.layer}|${sel.addr}:${sel.control}|${path}`),
    testButtons(trigger.actions));
}

function addTrigger(binding) {
  const used = new Set(binding.triggers.filter((t) => !t.with).map((t) => t.on));
  const available = (TRIGGERS[binding.kind] || []).filter((on) => !used.has(on));
  const options = { '': 'Add a trigger…', ...Object.fromEntries(available.map((on) => [on, TRIGGER_LABELS[on]])) };
  if (binding.kind === 'key' || binding.kind === 'encoder') options.combo = 'Combo with another control';
  return select(options, '', (on) => {
    if (!on) return;
    editBinding((b) => {
      const combo = on === 'combo';
      b.triggers.push({ on: combo ? 'press' : on, actions: [], overlap: 'queue', repeat: null, with: null });
      if (combo) {
        store.openTriggerOptions ||= new Set();
        store.openTriggerOptions.add(`t${b.triggers.length - 1}`);
      }
    });
  }, { class: 'macro-select macro-add-trigger', 'aria-label': 'Add a trigger' });
}

function keyEditor(binding, sel) {
  const ons = new Set(binding.triggers.map((t) => t.on));
  const pressClash = ons.has('press') && (ons.has('hold') || ons.has('doubleTap')) && binding.triggers.some((t) => t.on === 'press' && !t.with);
  return [
    pressClash ? h('div', { class: 'macro-hint' }, icon('warn'),
      h('span', {}, 'Press runs on every press, even the start of a hold or double tap. Use Tap for the short press.'),
      h('button', {
        class: 'macro-btn subtle', type: 'button',
        onclick: () => editBinding((b) => b.triggers.forEach((t) => { if (t.on === 'press' && !t.with) t.on = 'tap'; })),
      }, 'Switch to Tap')) : null,
    ...binding.triggers.map((trigger, i) => triggerCard(binding, trigger, i, sel)),
    h('div', { class: 'macro-row macro-binding-tools' }, addTrigger(binding)),
    h('div', { class: 'macro-timing' },
      ons.has('hold') ? field('Hold after (ms)', numberInput(binding.holdMs, (v) => editBinding((b) => { b.holdMs = Math.max(100, Math.round(v)); }, { coalesce: 'holdMs' }), { min: 100, step: 50, 'data-focus-key': 'holdMs' })) : null,
      ons.has('doubleTap') ? field('Double tap within (ms)', numberInput(binding.doubleTapMs, (v) => editBinding((b) => { b.doubleTapMs = Math.max(80, Math.round(v)); }, { coalesce: 'doubleTapMs' }), { min: 80, step: 10, 'data-focus-key': 'doubleTapMs' })) : null,
      binding.kind === 'encoder' ? checkbox(binding.acceleration, (on) => editBinding((b) => { b.acceleration = on; }), 'Speed up when turned fast') : null),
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
  const plat = platform();
  const target = binding.value?.type || 'none';
  const targets = { ...VALUE_TARGETS };
  if (plat !== 'windows') delete targets.appVolume;
  const setTarget = (type) => editBinding((b) => {
    if (type === 'none') b.value = null;
    else if (type === 'midiCc') b.value = { type, channel: sel.addr, cc: sel.control };
    else if (type === 'appVolume') b.value = { type, app: { name: '', mac: '', win: '', path: '' } };
    else if (type === 'zones') b.value = { type, zones: evenZones(3) };
    else b.value = { type };
  });
  const parts = [
    field('Moves', select(targets, target, setTarget, { 'data-focus-key': 'valueTarget' })),
  ];
  if (target === 'appVolume') {
    const app = binding.value.app;
    parts.push(field('App', h('button', {
      class: 'macro-app-btn', type: 'button',
      onclick: () => openAppPicker({ onPick: (picked) => editBinding((b) => { b.value.app = picked; }) }),
    }, icon('app'), app?.name || 'Choose an app…')));
  }
  if (target === 'midiCc') {
    parts.push(h('div', { class: 'macro-row' },
      field('Channel', numberInput(binding.value.channel, (v) => editBinding((b) => { b.value.channel = Math.max(1, Math.min(16, Math.round(v))); }, { coalesce: 'ch' }), { min: 1, max: 16, 'data-focus-key': 'ch' })),
      field('Controller', numberInput(binding.value.cc, (v) => editBinding((b) => { b.value.cc = Math.max(0, Math.min(127, Math.round(v))); }, { coalesce: 'cc' }), { min: 0, max: 127, 'data-focus-key': 'cc' }))));
  }
  if (target === 'zones') {
    const zones = binding.value.zones;
    parts.push(h('p', { class: 'macro-note' }, 'Moving into a zone runs its actions once.'));
    zones.forEach((zone, i) => {
      parts.push(h('section', { class: 'macro-trigger' },
        h('header', { class: 'macro-trigger-head' },
          h('span', { class: 'macro-zone-title' }, `Zone ${i + 1}`),
          numberInput(percent(zone.from), (v) => editBinding((b) => { b.value.zones[i].from = raw(v); }, { coalesce: `z${i}f` }), { min: 0, max: 100, 'aria-label': 'From percent', 'data-focus-key': `z${i}f` }),
          h('span', {}, '–'),
          numberInput(percent(zone.to), (v) => editBinding((b) => { b.value.zones[i].to = raw(v); }, { coalesce: `z${i}t` }), { min: 0, max: 100, 'aria-label': 'To percent', 'data-focus-key': `z${i}t` }),
          h('span', {}, '%'),
          zones.length > 1 ? iconButton('trash', 'Remove zone', () => editBinding((b) => { b.value.zones.splice(i, 1); })) : null),
        actionList((b) => b.value.zones[i].actions, `${store.profileId}|${store.layer}|${sel.addr}:${sel.control}|z${i}`),
        testButtons(zone.actions)));
    });
    parts.push(h('div', { class: 'macro-row' },
      h('button', { class: 'macro-btn subtle', type: 'button', onclick: () => editBinding((b) => { b.value.zones.push({ from: 120, to: 127, actions: [] }); }) }, icon('plus'), 'Add zone'),
      h('button', { class: 'macro-btn subtle', type: 'button', onclick: () => editBinding((b) => { b.value.zones = evenZones(b.value.zones.length); }) }, 'Space evenly')));
  }
  if (target !== 'none') parts.push(checkbox(binding.invert, (on) => editBinding((b) => { b.invert = on; }), 'Reverse direction'));
  if (target === 'volume' || target === 'micVolume') {
    parts.push(h('p', { class: 'macro-note' }, 'Follows the control’s position; turning it up also unmutes.'));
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
  const defaultName = profile(DEFAULT_PROFILE)?.name || 'Default';
  return h('div', { class: 'macro-inherited' },
    h('p', {}, `Uses the ${defaultName} profile here: `, h('strong', {}, describeBinding(binding, plat))),
    h('div', { class: 'macro-row' },
      h('button', {
        class: 'macro-btn primary', type: 'button',
        onclick: () => mutate(() => {
          const copy = clone(binding);
          copy.layer = store.layer;
          profile().bindings.push(copy);
        }),
      }, `Change it for ${profile().name}`),
      h('button', {
        class: 'macro-btn subtle', type: 'button',
        onclick: () => { store.profileId = DEFAULT_PROFILE; emit('ui'); },
      }, `Edit in ${defaultName}`)),
    h('p', { class: 'macro-note' }, `Other apps keep the ${defaultName} macro.`));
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
    h('div', { class: 'macro-binding-title' },
      h('span', { class: 'macro-binding-module' }, `${moduleName} · address ${sel.addr}`),
      h('h3', {}, label, store.layer ? h('span', { class: 'macro-chip small' }, store.layer) : null)),
    h('div', { class: 'macro-binding-actions' },
      iconButton('copy', 'Copy this control’s macro', () => { clipboard = clone(binding); emit('ui'); }, { disabled: !own }),
      iconButton('paste', clipboard ? `Paste (${describeBinding(clipboard, plat)})` : 'Paste', () => mutate(() => {
        const p = profile();
        p.bindings = p.bindings.filter((b) => !(b.addr === sel.addr && b.control === sel.control && (b.layer || '') === store.layer));
        p.bindings.push({ ...clone(clipboard), addr: sel.addr, control: sel.control, layer: store.layer, kind: sel.kind });
      }), { disabled: !pasteFits(sel) }),
      iconButton('trash', 'Clear this control', removeBinding, { disabled: !own }),
      iconButton('close', 'Done', () => { store.selection = null; emit('ui'); })));

  if (inherited && !own) return h('div', { class: 'macro-binding' }, header, inheritedView(effective));

  const name = field('Name', textInput(binding.name, (value) => editBinding((b) => { b.name = value; }, { coalesce: 'name' }), {
    placeholder: describeBinding(binding, plat) === 'Nothing yet' ? 'e.g. Mute mic' : describeBinding(binding, plat), 'data-focus-key': 'name', maxlength: 40,
  }));
  const body = sel.kind === 'pot' || sel.kind === 'fader' ? valueEditor(binding, sel) : keyEditor(binding, sel);
  return h('div', { class: 'macro-binding' }, header, name, body);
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
      list.append(h('button', {
        class: `macro-overview-row${inherited ? ' inherited' : ''}`, type: 'button',
        onclick: () => onSelect({ addr: b.addr, control: b.control, kind: kind || b.kind }),
      }, h('span', { class: 'macro-overview-control' }, label),
      h('span', { class: 'macro-overview-summary' }, describeBinding(b, plat)),
      inherited ? h('span', { class: 'macro-chip small' }, 'Default') : null));
    });
  });
  return h('div', { class: 'macro-overview-wrap' },
    h('div', { class: 'macro-start' },
      icon('macro'),
      h('div', {},
        h('strong', {}, 'Click a key, encoder, pot or fader on a module'),
        h('p', {}, 'Or right-click one any time. Each control can do something different in every app.'))),
    rows.length ? list : h('p', { class: 'macro-empty' }, store.layer ? `Nothing on the ${store.layer} layer yet.` : 'No macros in this profile yet.'));
}

export function keyControlsOf(addr) {
  return controlsForAddress(addr).filter((c) => c.kind === 'key');
}
