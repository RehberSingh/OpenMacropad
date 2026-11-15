// An editable list of actions: one line per action saying what it does
// (clicking it changes it in the library), flow containers (Repeat, Toggle,
// Cycle), the action library that sets each action up (actions by category,
// apps and Apple Shortcuts, with search), and the key recorders. Each list is
// reached through `locate(binding)`, so an edit always lands on the saved binding.
import { fillIcons, iconFor, loadApps, openAppPicker } from './app-picker.js';
import {
  ACTIONS, APP_OPS, GROUPS, GROUP_META, LAYER_MODES, LEVEL_MODES, MEDIA_KEYS, OPEN_POSITIONS, PROFILE_MODES, SHELLS,
  WINDOW_LAYOUTS, WINDOW_OTHERS, actionAvailable, appRef, describeAction, isFrontApp, systemOps,
} from './catalog.js';
import {
  cell, checkbox, deleteButton, field, fieldGrid, h, icon, iconButton, numberInput, removeWithUndo, textInput, unitInput,
} from './dom.js';
import {
  KEY_GROUPS, chordLabel, isModifierEvent, keyAvailable, keyFromEvent, keyLabel,
  modifierLabel, modifierName, modifiersFromEvent, sequenceToActions, sortModifiers,
} from './keys.js';
import { api, editBinding, emit, platform, store, undo } from './store.js';

// The library's special keys drawers left open
const specialOpen = new Set();
// The common actions, as tiles in an empty list
const QUICK = ['keys', 'text', 'launchApp', 'window', 'media', 'volume', 'open'];
// Lists the editor asks the system for once, then keeps
const lists = { shortcuts: null, devices: null, apps: null };
let dragging = null; // { listKey, index }
let recorder = null; // { stop() }

const FLOW_TYPES = new Set(['repeat', 'toggle', 'cycle']);

const clone = (value) => JSON.parse(JSON.stringify(value));

export function isRecording() {
  return Boolean(recorder);
}

// ---------------------------------------------------------------------------
// Key recording
// ---------------------------------------------------------------------------

function stopRecording() {
  recorder?.stop();
  recorder = null;
}

// Records one shortcut: modifiers show as they go down, the first other key
// ends it. Escape on its own cancels (Escape is in the key list).
function recordChord(button, onDone) {
  stopRecording();
  const plat = platform();
  button.classList.add('recording');
  button.textContent = 'Press keys…';
  const onKey = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const mods = modifiersFromEvent(event, plat);
    if (event.type === 'keyup') return;
    if (isModifierEvent(event)) {
      button.textContent = `${chordLabel(mods, '', plat) || ''} …`;
      return;
    }
    const key = keyFromEvent(event);
    if (event.key === 'Escape' && !mods.length) {
      stopRecording();
      onDone(null);
      return;
    }
    if (!key) return;
    stopRecording();
    onDone({ modifiers: mods, key });
  };
  const onPointer = (event) => {
    if (event.target === button) return;
    stopRecording();
    onDone(null);
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  window.addEventListener('pointerdown', onPointer, true);
  recorder = {
    stop() {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
      button.classList.remove('recording');
    },
  };
}

// Records keys until stopped: plain typing becomes text, the rest shortcuts
function recordSequence(button, onDone) {
  stopRecording();
  const plat = platform();
  const events = [];
  button.classList.add('recording');
  const label = button.querySelector('.macro-btn-text') || button;
  label.textContent = 'Stop recording';
  const onKey = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (isModifierEvent(event)) return;
    const key = keyFromEvent(event);
    if (!key) return;
    const mods = modifiersFromEvent(event, plat);
    const char = event.key && [...event.key].length === 1 ? event.key : null;
    events.push({ time: performance.now(), key, mods, char });
    label.textContent = `Stop recording (${events.length})`;
  };
  window.addEventListener('keydown', onKey, true);
  recorder = {
    stop() {
      window.removeEventListener('keydown', onKey, true);
      button.classList.remove('recording');
      onDone(sequenceToActions(events));
    },
  };
}

// ---------------------------------------------------------------------------
// Key pickers the library uses
// ---------------------------------------------------------------------------

function keyOptions(current) {
  const plat = platform();
  const node = h('select', { class: 'macro-select macro-key-select', 'aria-label': 'Pick a key' });
  node.append(h('option', { value: '' }, 'Pick a key…'));
  KEY_GROUPS.forEach(([group, keys]) => {
    const available = keys.filter((key) => keyAvailable(key, plat));
    if (!available.length) return;
    const optgroup = h('optgroup', { label: group });
    available.forEach((key) => optgroup.append(h('option', { value: key }, keyLabel(key))));
    node.append(optgroup);
  });
  node.value = KEY_GROUPS.some(([, keys]) => keys.includes(current)) ? current : '';
  return node;
}

// Special keys drawer for keys a keyboard lacks
function specialKeysDrawer(action, update, path) {
  const plat = platform();
  const mods = plat === 'macos' ? ['primary', 'alt', 'shift', 'ctrl'] : ['primary', 'alt', 'shift', 'meta'];
  const toggles = h('div', { class: 'macro-mods', role: 'group', 'aria-label': 'Modifiers' },
    mods.map((mod) => h('button', {
      class: `macro-mod${(action.modifiers || []).includes(mod) ? ' on' : ''}`,
      type: 'button',
      title: modifierName(mod, plat),
      'aria-pressed': String((action.modifiers || []).includes(mod)),
      onclick: () => update((a) => {
        const cur = a.modifiers || [];
        a.modifiers = cur.includes(mod) ? cur.filter((m) => m !== mod) : sortModifiers([...cur, mod]);
      }),
    }, modifierLabel(mod, plat))));
  const picker = keyOptions(action.key);
  picker.addEventListener('change', () => update((a) => { a.key = picker.value; }));
  return h('details', {
    class: 'macro-more macro-special-keys', open: specialOpen.has(path),
    ontoggle: (e) => { if (e.target.open) specialOpen.add(path); else specialOpen.delete(path); },
  },
  h('summary', {}, 'Special keys'),
  h('div', { class: 'macro-row' }, toggles, picker));
}

const NO_APP_REF = () => ({ name: '', mac: '', win: '', path: '' });

// ---------------------------------------------------------------------------
// Flow blocks (Repeat, Toggle, Cycle): a head, then each branch's steps
// ---------------------------------------------------------------------------

function flowHead(grip, title, removeBtn, ...tools) {
  return h('div', { class: 'macro-action-head' },
    grip,
    h('span', { class: 'macro-action-badge' }, icon('flow')),
    typeof title === 'string' ? h('span', { class: 'macro-action-name' }, title) : title,
    ...tools,
    removeBtn);
}

function buildFlowContainer(action, index, count, locate, path, listKey, grip, removeBtn, summary) {
  const key = `${path}/${index}`;
  const update = (fn, coalesce) => editBinding((b) => fn(locate(b)[index]), coalesce ? { coalesce } : undefined);
  const branch = (label, list, listPath, tool = null) => h('div', { class: 'macro-flow-branch' },
    h('div', { class: 'macro-flow-label' }, h('span', {}, label), tool),
    actionList(list, listPath, { compact: true }));

  if (action.type === 'repeat') {
    return h('div', { class: 'macro-action macro-flow-card', 'data-flow': 'repeat' },
      flowHead(grip, summary(`Repeat ${action.count} time${action.count === 1 ? '' : 's'}`), removeBtn),
      branch('Steps', (b) => locate(b)[index].actions, `${key}/actions`));
  }

  if (action.type === 'toggle') {
    return h('div', { class: 'macro-action macro-flow-card', 'data-flow': 'toggle' },
      flowHead(grip, 'Toggle', removeBtn),
      branch('First press', (b) => locate(b)[index].a, `${key}/a`),
      branch('Second press', (b) => locate(b)[index].b, `${key}/b`));
  }

  if (action.type === 'cycle') {
    return h('div', { class: 'macro-action macro-flow-card', 'data-flow': 'cycle' },
      flowHead(grip, 'Cycle', removeBtn,
        h('button', {
          class: 'macro-btn subtle small', type: 'button',
          onclick: () => update((a) => { a.steps.push([]); }),
        }, icon('plus'), 'Step')),
      ...action.steps.map((_, i) => branch(`Press ${i + 1}`, (b) => locate(b)[index].steps[i], `${key}/s${i}`,
        action.steps.length > 1 ? deleteButton(`Remove press ${i + 1}`, (event) => removeWithUndo({
          node: event.currentTarget.closest('.macro-flow-branch'),
          message: `Removed press ${i + 1} of the cycle`,
          run: () => update((a) => { a.steps.splice(i, 1); }),
          onUndo: undo,
        })) : null)));
  }

  return null;
}

// ---------------------------------------------------------------------------
// The action library: every action by category, your apps and Apple
// Shortcuts, over the editor with room to read, and one search across it all
// ---------------------------------------------------------------------------

// The category last browsed, kept between openings
let libraryGroup = GROUPS[0];
const SEARCH_LIMIT = 8;
const SHORT_LIST = 6;
const APP_ICON_BATCH = 60;

// One row: an icon (an app's own, once it loads), the label and a hint; a
// chevron when picking it asks one more thing
function libraryItem(item, icons) {
  let lead;
  if (item.app) {
    const src = item.app.icon || iconFor(item.app.path);
    const img = h('img', { class: 'macro-app-icon', alt: '', src: src || '', hidden: !src });
    icons.push({ app: item.app, img });
    lead = h('span', { class: 'macro-library-lead' }, img, h('span', { class: 'macro-action-badge small' }, icon('app')));
  } else {
    lead = item.visual || h('span', { class: 'macro-action-badge small' }, icon(item.icon || 'macro'));
  }
  return h('button', { class: `macro-add-item macro-library-item${item.selected ? ' selected' : ''}`, type: 'button', onclick: item.run },
    lead,
    h('div', { class: 'macro-add-item-text' },
      h('span', { class: 'macro-add-item-label' }, item.label),
      item.hint ? h('span', { class: 'macro-add-hint' }, item.hint) : null),
    item.selected ? h('span', { class: 'macro-library-check', title: 'What it is now' }, icon('check')) : null,
    item.more ? h('span', { class: 'macro-library-more' }, icon('chevron')) : null);
}

// A layout as a little screen with the window's part filled in
function layoutVisual([x, y, w, hgt]) {
  return h('span', { class: 'macro-window-screen macro-library-screen' },
    h('span', { class: 'macro-window-area', style: `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${hgt * 100}%` }));
}

// ---------------------------------------------------------------------------
// What the library asks before it adds each action, so every setting can be
// chosen there. A step is one of:
//   { title, options: (d) => [{ label, hint, icon | visual, set(d) } | { heading }] | null while loading }
//   { title, app: { front } }   which app (sets d.app)
//   { title, form: (d, refresh) => nodes }   fields typed in, then Next
//   { title, record: true, note }   press the keys (sets d.modifiers, d.key)
// `when(d)` skips a step that does not apply; a title can be (d) => text.
// Keys starting with "_" are the library's own and are dropped at the end.
// ---------------------------------------------------------------------------

const MEDIA_ICONS = { playPause: 'play', next: 'next', stop: 'stop' };
const CUSTOM_FRAME = () => ({ x: 0, y: 0, w: 50, h: 100 });
const FRAME_LABELS = { x: 'Left', y: 'Top', w: 'Width', h: 'Height' };
const METHODS = { GET: 'GET', POST: 'POST', PUT: 'PUT', PATCH: 'PATCH', DELETE: 'DELETE' };
const DELAYS = [[100, '100 ms'], [250, '250 ms'], [500, 'Half a second'], [1000, '1 second'], [2000, '2 seconds'], [5000, '5 seconds']];

const pickFrom = (map, key, icons = {}, fallback = 'macro') => () => Object.entries(map)
  .map(([value, label]) => ({ label, icon: icons[value] || fallback, active: (d) => d[key] === value, set: (d) => { d[key] = value; } }));
const area = (d, key, label, attrs = {}) => field(label, h('textarea', {
  class: 'macro-input macro-textarea', rows: 4, spellcheck: false, ...attrs,
  oninput: (e) => { d[key] = e.target.value; },
}, d[key] || ''));
const text = (d, key, label, attrs = {}) => cell(label, textInput(d[key], (v) => { d[key] = v; }, attrs), true);

function actionFlows(plat) {
  const mods = plat === 'macos'
    ? { Shift: 'Shift', Ctrl: 'Control', Alt: 'Option', Meta: 'Command' }
    : { Shift: 'Shift', Ctrl: 'Ctrl', Alt: 'Alt', Meta: 'Windows key' };
  const singleKey = (verb) => [
    { title: `Which key ${verb}?`, options: () => [
      ...Object.entries(mods).map(([key, label]) => ({ label, icon: 'keyboard', active: (d) => d.key === key, set: (d) => { d.key = key; } })),
      { label: 'Another key…', icon: 'keyboard', active: (d) => !(d.key in mods), set: (d) => { d._other = true; } },
    ] },
    { title: 'Which key?', when: (d) => d._other, form: (d) => {
      const special = keyOptions(d.key);
      special.addEventListener('change', () => { d.key = special.value; });
      return [fieldGrid([cell('Key', textInput(d.key, (v) => { d.key = v; }, { placeholder: 'a, F13…' }))]), field('Or a special key', special)];
    } },
  ];
  // Where a window goes: the layouts as pictures, then the rest
  const layouts = (key, others, first = []) => () => [
    ...first,
    ...Object.entries(WINDOW_LAYOUTS).map(([op, [label, rect]]) => ({ label, visual: layoutVisual(rect), active: (d) => d[key] === op, set: (d) => { d[key] = op; d.frame = null; } })),
    ...Object.entries(others).map(([op, label]) => ({ label, icon: 'window', active: (d) => d[key] === op,
      set: (d) => { d[key] = op; d.frame = op === 'custom' ? d.frame || CUSTOM_FRAME() : null; } })),
  ];
  const frame = (key) => ({
    title: 'Where exactly?', when: (d) => d[key] === 'custom',
    form: (d) => [fieldGrid(Object.entries(FRAME_LABELS).map(([prop, label]) => cell(label,
      unitInput(d.frame[prop], (v) => { d.frame[prop] = Math.max(0, Math.min(100, Math.round(v))); }, '%', { min: 0, max: 100 })))),
    h('p', { class: 'macro-note' }, 'Of the screen the window is on.')],
  });
  const levels = (glyph, modes = LEVEL_MODES) => ({
    title: 'Change it how?',
    options: () => Object.entries(modes).map(([mode, label]) => ({
      label, icon: glyph, active: (d) => d.mode === mode,
      // A new mode starts from a sensible amount; the same one keeps it
      set: (d) => {
        if (d.mode !== mode) d.value = mode === 'set' ? 50 : mode === 'change' ? (d.type === 'brightness' ? 10 : 5) : 0;
        d.mode = mode;
      },
    })),
  });
  const amount = {
    title: (d) => (d.mode === 'set' ? 'Set it to' : 'Change it by'), when: (d) => d.mode === 'set' || d.mode === 'change',
    form: (d) => [fieldGrid([cell(d.mode === 'set' ? 'Level' : 'Amount', unitInput(d.value, (v) => { d.value = Math.round(v); }, '%',
      { min: d.mode === 'set' ? 0 : -100, max: 100 }))]),
    d.mode === 'change' ? h('p', { class: 'macro-note' }, 'Below zero turns it down.') : null],
  };
  const record = (title, note) => ({ title, record: true, note });
  const devices = () => {
    if (!lists.devices || lists.devices === 'loading') return null;
    const all = lists.devices.devices || [];
    return [false, true].flatMap((input) => [
      { heading: input ? 'Input' : 'Output' },
      { icon: input ? 'mic' : 'sound', label: `Next ${input ? 'input' : 'output'}`, hint: 'Each press moves on one',
        active: (d) => d.input === input && !d.name, set: (d) => { d.input = input; d.name = ''; } },
      ...all.filter((dev) => dev.input === input).map((dev) => ({ icon: input ? 'mic' : 'sound', label: dev.name,
        active: (d) => d.input === input && d.name === dev.name, set: (d) => { d.input = input; d.name = dev.name; } })),
    ]);
  };
  const scrollWays = [['Down', 'y', 1], ['Up', 'y', -1], ['Right', 'x', 1], ['Left', 'x', -1]];
  const scrollAxis = (d) => (d.x ? 'x' : 'y');

  return {
    keys: [record('Press the shortcut')],
    holdKeys: [record('Press the keys to hold', 'They stay down until you let go of the control.')],
    keyDown: singleKey('goes down'),
    keyUp: singleKey('comes up'),
    text: [{ title: 'What should it type?', form: (d) => [
      area(d, 'text', 'Text', { placeholder: 'Hello, world' }),
      checkbox(d.paste, (on) => { d.paste = on; }, 'Paste it instead of typing (quicker for long text)'),
    ] }],
    clipboard: [{ title: 'What goes on the clipboard?', form: (d) => [area(d, 'text', 'Text', { placeholder: 'Hello, world' })] }],
    media: [{ title: 'Which media key?', options: pickFrom(MEDIA_KEYS, 'key', MEDIA_ICONS, 'sound') }],
    volume: [levels('sound'), amount],
    mic: [levels('mic'), amount],
    appVolume: [{ title: 'Whose volume?', app: { front: true } }, levels('sound'), amount],
    brightness: [levels('sun', { change: 'Change by', set: 'Set to' }), amount],
    audioDevice: [{ title: 'Switch to which device?', options: devices }],
    window: [{ title: 'Move it where?', options: layouts('op', WINDOW_OTHERS) }, frame('op')],
    launchApp: [
      { title: 'Open which app?', app: { front: false } },
      { title: (d) => `Where should ${d.app.name || 'its'} window go?`, options: layouts('window', OPEN_POSITIONS,
        [{ label: 'Where it was', hint: 'Leave the window as it is', icon: 'app', active: (d) => !d.window, set: (d) => { d.window = null; d.frame = null; } }]) },
      frame('window'),
    ],
    app: [
      { title: 'Do what to the app?', options: pickFrom(APP_OPS, 'op', {}, 'app') },
      { title: (d) => `${APP_OPS[d.op]}: which app?`, app: { front: true } },
    ],
    open: [{ title: 'Open what?', form: (d) => [fieldGrid([text(d, 'target', 'Website, file or folder', { placeholder: 'https://… or /Users/…' })])] }],
    http: [
      { title: 'Which kind of request?', options: pickFrom(METHODS, 'method', {}, 'globe') },
      { title: (d) => `${d.method} to where?`, form: (d) => [
        fieldGrid([text(d, 'url', 'URL', { placeholder: 'http://homeassistant.local:8123/api/…' })]),
        field('Headers (one per line)', h('textarea', {
          class: 'macro-input macro-textarea', rows: 2, spellcheck: false, placeholder: 'Authorization: Bearer …',
          oninput: (e) => {
            d.headers = e.target.value.split('\n').map((line) => line.split(/:(.*)/s)).filter(([name]) => name?.trim())
              .map(([name, value]) => ({ name: name.trim(), value: (value || '').trim() }));
          },
        }, (d.headers || []).map((hd) => `${hd.name}: ${hd.value}`).join('\n'))),
        ['POST', 'PUT', 'PATCH'].includes(d.method) ? area(d, 'body', 'Body', { class: 'macro-input macro-textarea macro-code', rows: 3, placeholder: '{"entity_id": "light.desk"}' }) : null,
      ] },
    ],
    system: [{ title: 'Which system action?', options: () => Object.entries(systemOps(plat))
      .map(([op, label]) => ({ label, icon: op === 'lockScreen' ? 'lock' : 'system', active: (d) => d.op === op, set: (d) => { d.op = op; } })) }],
    notify: [{ title: 'What should it say?', form: (d) => [fieldGrid([
      text(d, 'title', 'Title', { placeholder: 'Title' }),
      text(d, 'message', 'Message', { placeholder: 'Optional' }),
    ])] }],
    mouseClick: [{ title: 'Which click?', options: () => [
      ['Left click', 'left', 1], ['Double click', 'left', 2], ['Triple click', 'left', 3], ['Right click', 'right', 1], ['Middle click', 'middle', 1],
    ].map(([label, button, count]) => ({ label, icon: 'mouse', active: (d) => d.button === button && d.count === count, set: (d) => { d.button = button; d.count = count; } })) }],
    mouseScroll: [
      { title: 'Scroll which way?', options: () => scrollWays.map(([label, axis, sign]) => ({
        label, icon: 'mouse', active: (d) => Math.sign(d[axis]) === sign,
        set: (d) => { const lines = Math.abs(d.x || d.y) || 3; d.x = 0; d.y = 0; d[axis] = sign * lines; },
      })) },
      { title: 'How far?', form: (d) => {
        const axis = scrollAxis(d);
        const sign = Math.sign(d[axis]) || 1;
        return [fieldGrid([cell('Lines', numberInput(Math.abs(d[axis]), (v) => { d[axis] = sign * Math.max(1, Math.round(Math.abs(v))); }, { min: 1, max: 50 }))])];
      } },
    ],
    mouseMove: [
      { title: 'Move the pointer how?', options: () => [
        { label: 'Move by', hint: 'From where it is', icon: 'mouse', active: (d) => d.relative, set: (d) => { d.relative = true; } },
        { label: 'Move to', hint: 'A point on the screen', icon: 'mouse', active: (d) => !d.relative, set: (d) => { d.relative = false; } },
      ] },
      { title: (d) => (d.relative ? 'Move it by' : 'Move it to'), form: (d) => [fieldGrid([
        cell('X', unitInput(d.x, (v) => { d.x = Math.round(v); }, 'px')),
        cell('Y', unitInput(d.y, (v) => { d.y = Math.round(v); }, 'px')),
      ])] },
    ],
    appleShortcut: [
      { title: 'Run which Shortcut?', options: () => Array.isArray(lists.shortcuts) && [
        ...lists.shortcuts.map((name) => ({ icon: 'bolt', label: name, active: (d) => d.name === name, set: (d) => { d.name = name; } })),
        { icon: 'text', label: 'Type the name in instead', always: true, set: (d) => { d.name = ''; } },
      ] },
      { title: (d) => (d.name ? `Anything to pass “${d.name}”?` : 'Which Shortcut?'), form: (d) => [fieldGrid([
        d.name && lists.shortcuts?.includes?.(d.name) ? null : text(d, 'name', 'Shortcut name', { placeholder: 'Shortcut name' }),
        text(d, 'input', 'Input', { placeholder: 'Optional' }),
      ])] },
    ],
    appleScript: [{ title: 'What script?', form: (d) => [area(d, 'script', 'AppleScript', { class: 'macro-input macro-textarea macro-code', rows: 5 })] }],
    shell: [
      { title: 'In which shell?', options: pickFrom(SHELLS[plat] || SHELLS.macos, 'shell', {}, 'system') },
      { title: 'What command?', form: (d) => [area(d, 'command', 'Command',
        { class: 'macro-input macro-textarea macro-code', rows: 3, placeholder: plat === 'windows' ? 'Start-Process notepad' : 'open -a Calculator' })] },
    ],
    midi: [
      { title: 'Which MIDI message?', options: pickFrom({ note: 'Note', cc: 'Control change (CC)', program: 'Program change' }, 'kind', {}, 'midi') },
      { title: 'Which one?', form: (d) => [fieldGrid([
        cell('Number', numberInput(d.number, (v) => { d.number = Math.max(0, Math.min(127, Math.round(v))); }, { min: 0, max: 127 })),
        d.kind === 'program' ? null : cell('Value', numberInput(d.value, (v) => { d.value = Math.max(0, Math.min(127, Math.round(v))); }, { min: 0, max: 127 })),
        cell('Channel', numberInput(d.channel, (v) => { d.channel = Math.max(1, Math.min(16, Math.round(v))); }, { min: 1, max: 16 })),
      ])] },
    ],
    delay: [
      { title: 'Wait how long?', options: () => [
        ...DELAYS.map(([ms, label]) => ({ label, icon: 'clock', active: (d) => d.ms === ms, set: (d) => { d.ms = ms; } })),
        { label: 'Another time…', icon: 'clock', active: (d) => !DELAYS.some(([ms]) => ms === d.ms), set: (d) => { d._other = true; } },
      ] },
      { title: 'Wait how long?', when: (d) => d._other, form: (d) => [fieldGrid([cell('Time',
        unitInput(d.ms, (v) => { d.ms = Math.max(0, Math.min(600000, Math.round(v))); }, 'ms', { min: 0, max: 600000, step: 50 }))])] },
    ],
    repeat: [{ title: 'Repeat how many times?', form: (d) => [fieldGrid([cell('Times',
      numberInput(d.count, (v) => { d.count = Math.max(1, Math.round(v)); }, { min: 1, max: 10000 }))]),
    h('p', { class: 'macro-note' }, 'Then add the steps it repeats inside it.')] }],
    layer: [
      { title: 'What should the layer do?', options: pickFrom(LAYER_MODES, 'mode', {}, 'layers') },
      { title: 'Which layer?', when: (d) => d.mode !== 'clear', options: () => [
        ...store.config.layers.map((name) => ({ label: name, icon: 'layers', active: (d) => d.name === name, set: (d) => { d.name = name; } })),
        { label: 'A new layer…', icon: 'plus', always: true, set: (d) => { d._other = true; } },
      ] },
      { title: 'Name the layer', when: (d) => d._other, form: (d) => [fieldGrid([text(d, 'name', 'Layer', { placeholder: 'Layer name' })])] },
    ],
    profile: [
      { title: 'What should it do?', options: pickFrom(PROFILE_MODES, 'mode', {}, 'app') },
      { title: 'Which profile?', when: (d) => d.mode !== 'follow', options: () => store.config.profiles
        .map((p) => ({ label: p.name, icon: 'app', active: (d) => d.id === p.id, set: (d) => { d.id = p.id; } })) },
    ],
  };
}

// Opens the library. With `start` (an action type), it opens on that action's
// first question.
//
// With `setup` ({ title, steps, draft, doneLabel }) it only asks those
// questions about `draft` and hands the answers to onAdd: the dial presets
// and what a pot or fader drives are set up this way too.
function openLibrary(onAdd, onRecord, start = null, setup = null, title = null) {
  const plat = platform();
  const flows = actionFlows(plat);
  const overlay = h('div', { class: 'macro-picker-backdrop' });
  const onKey = (event) => {
    if (event.key !== 'Escape') return;
    // The app picker opened over the library closes itself
    if (overlay.nextElementSibling?.classList.contains('macro-picker-backdrop')) return;
    event.stopPropagation();
    event.preventDefault();
    // Escape steps back out of a question first
    if (pages.length) back(); else close();
  };
  function close() {
    if (recorder) stopRecording();
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
  }
  const pick = (action) => { close(); onAdd(action); };
  const search = h('input', { class: 'macro-input', type: 'search', 'aria-label': 'Search' });
  const searchBar = h('div', { class: 'macro-search' }, icon('search'), search);
  const rail = h('div', { class: 'macro-library-rail', role: 'tablist', 'aria-label': 'Categories' });
  const list = h('div', { class: 'macro-library-list' });
  const body = h('div', { class: 'macro-library-body' }, rail, list);
  // The questions asked so far, the last one showing: a list
  // { title, placeholder, items() } or a form { title, form(refresh), next }
  const pages = [];
  const focusPage = () => {
    const page = pages.at(-1);
    const first = page?.form ? list.querySelector('textarea, input:not([type="checkbox"])')
      : searchBar.hidden ? list.querySelector('.macro-library-item') : search;
    first?.focus();
  };
  const open = (page) => { if (recorder) stopRecording(); pages.push(page); search.value = ''; draw(); focusPage(); };
  const back = () => {
    if (recorder) stopRecording();
    // A setup has nothing behind its first question
    if (setup && pages.length === 1) { close(); return; }
    pages.pop();
    search.value = '';
    draw();
    focusPage();
  };

  const apps = () => (Array.isArray(lists.apps) ? lists.apps : null);
  // Which app: the one in front first where that makes sense, then each app,
  // then the app picker, over the library, for one not on the list
  const appPage = (title, front, onApp, current = null) => ({
    title,
    placeholder: 'Search apps',
    items: () => apps() && [
      front ? { icon: 'app', label: 'The app in front', hint: 'Whichever it is when it runs', words: 'front current',
        selected: Boolean(current) && isFrontApp(current), run: () => onApp(NO_APP_REF()) } : null,
      ...apps().map((entry) => ({
        app: entry, label: entry.name, hint: entry.running ? 'Open now' : 'Installed', words: `${entry.name} ${entry.id}`,
        selected: Boolean(current) && !isFrontApp(current) && (current[plat === 'macos' ? 'mac' : 'win'] || '').toLowerCase() === entry.id.toLowerCase(),
        run: () => onApp(appRef(entry, plat)),
      })),
      { icon: 'search', label: 'Not listed? Enter it yourself', always: true, run: () => openAppPicker({ title, frontOption: front, onPick: onApp }) },
    ].filter(Boolean),
  });

  // Runs an action's questions from `from` on, then adds it
  const finish = (d) => {
    Object.keys(d).filter((key) => key.startsWith('_')).forEach((key) => delete d[key]);
    pick(d);
  };
  const applies = (step, d) => !step.when || step.when(d);
  const advance = (steps, d, from) => {
    const i = steps.findIndex((step, index) => index >= from && applies(step, d));
    if (i < 0) finish(d);
    else open(stepPage(steps, i, d));
  };
  const startFlow = (type, preset = {}, from = 0) => advance(flows[type] || [], { ...ACTIONS[type].make(), ...preset }, from);

  const recordForm = (d, step, next, refresh) => {
    const label = chordLabel(d.modifiers, d.key, plat);
    const record = (button) => recordChord(button, (chord) => {
      if (!chord) { refresh(); return; }
      d.modifiers = sortModifiers(chord.modifiers);
      d.key = chord.key;
      next();
    });
    const button = h('button', {
      class: `macro-input macro-chord-field macro-library-chord${d.key ? '' : ' empty'}`, type: 'button',
      onclick: (event) => record(event.currentTarget),
    }, label || 'Click, then press keys');
    // Listens straight away until it has a key (Hold keys starts with Shift alone)
    if (!d.key) setTimeout(() => { if (button.isConnected) record(button); });
    return [
      button,
      h('p', { class: 'macro-note' }, step.note || (plat === 'macos' ? '⌘ works as Ctrl on Windows.' : 'Ctrl works as ⌘ on a Mac.')),
      specialKeysDrawer(d, (fn) => { fn(d); refresh(); }, 'library'),
    ];
  };

  const stepPage = (steps, i, d) => {
    const step = steps[i];
    const title = typeof step.title === 'function' ? step.title(d) : step.title;
    // Each answer goes on a copy, so going back finds the earlier one as it was
    const go = (fn) => {
      const copy = clone(d);
      fn(copy);
      advance(steps, copy, i + 1);
    };
    if (step.app) return appPage(title, step.app.front, (app) => go((copy) => { copy.app = app; }), setup ? d.app : null);
    if (step.options) {
      return {
        title,
        placeholder: 'Search',
        // A handful of answers needs no search
        short: () => (step.options(d)?.length ?? Infinity) <= SHORT_LIST,
        items: () => {
          const options = step.options(d);
          // Changing something marks what it is now
          return options && options.map((option) => (option.heading ? option
            : { ...option, selected: Boolean(setup) && Boolean(option.active?.(d)), words: `${option.label} ${option.hint || ''}`, run: () => go(option.set) }));
        },
      };
    }
    const draft = clone(d);
    const later = () => steps.some((other, index) => index > i && applies(other, draft));
    const next = () => advance(steps, draft, i + 1);
    return {
      title,
      form: (refresh) => (step.record ? recordForm(draft, step, next, refresh) : step.form(draft, refresh)),
      next: { label: () => (later() ? 'Next' : setup?.doneLabel || 'Add step'), run: next, disabled: () => step.record && !draft.key },
    };
  };

  const sections = () => {
    const out = GROUPS.map((group) => {
      const glyph = GROUP_META[group]?.icon || 'macro';
      const items = Object.entries(ACTIONS)
        .filter(([type, def]) => def.group === group && actionAvailable(type, plat))
        .map(([type, def]) => ({
          icon: glyph, label: def.label, hint: def.hint, more: Boolean(flows[type]?.length),
          words: `${def.label} ${def.hint || ''} ${group}`, run: () => startFlow(type),
        }));
      if (group === 'Keyboard' && onRecord) {
        items.push({ icon: 'record', label: 'Record typing', hint: 'Types and shortcuts with live timing', words: 'record typing keystroke sequence', run: () => { close(); onRecord(); } });
      }
      return { id: group, label: group, icon: glyph, items };
    }).filter((section) => section.items.length);
    // An app or a Shortcut picked here skips the question that would ask for it
    if (apps()?.length) {
      out.push({ id: 'apps', label: 'Your apps', icon: 'app', items: apps().map((entry) => ({
        app: entry, label: `Open ${entry.name}`, hint: entry.running ? 'Open now' : 'Installed', words: `open ${entry.name}`, more: true,
        run: () => startFlow('launchApp', { app: appRef(entry, plat) }, 1),
      })) });
    }
    if (plat === 'macos' && Array.isArray(lists.shortcuts) && lists.shortcuts.length) {
      out.push({ id: 'shortcuts', label: 'Apple Shortcuts', icon: 'bolt', items: lists.shortcuts.map((name) => ({
        icon: 'bolt', label: `Run “${name}”`, hint: 'Apple Shortcut', words: `${name} shortcut`, more: true,
        run: () => startFlow('appleShortcut', { name }, 1),
      })) });
    }
    return out;
  };

  // Headings and the way out of a list (typing it in) always show
  const matches = (item, query) => !query || item.heading || item.always || item.words.toLowerCase().includes(query);
  const pageHead = (title) => h('div', { class: 'macro-library-page-head' },
    iconButton('back', 'Back', back, { class: 'macro-icon-btn macro-library-back' }),
    h('strong', {}, title));

  const drawForm = (page) => {
    const disabled = page.next.disabled();
    list.replaceChildren(pageHead(page.title),
      h('div', { class: 'macro-library-form' }, page.form(() => { draw(); })),
      h('div', { class: 'macro-library-actions' },
        h('button', { class: 'macro-btn primary macro-library-next', type: 'button', disabled, onclick: page.next.run }, page.next.label())));
  };

  const drawList = (page, query) => {
    const items = page.items();
    const icons = [];
    list.replaceChildren(pageHead(page.title));
    if (!items) {
      list.append(h('p', { class: 'macro-empty' }, 'Loading…'));
      return;
    }
    // A heading shows only with something under it
    const shown = items.filter((item) => matches(item, query))
      .filter((item, i, all) => !item.heading || (all[i + 1] && !all[i + 1].heading));
    if (!shown.some((item) => !item.heading && !item.always)) list.append(h('p', { class: 'macro-empty' }, 'Nothing matches.'));
    shown.forEach((item) => list.append(item.heading ? h('div', { class: 'macro-add-group' }, item.heading) : libraryItem(item, icons)));
    fillIcons(icons.slice(0, APP_ICON_BATCH));
    list.querySelector('.macro-library-item.selected')?.scrollIntoView({ block: 'nearest' });
  };

  const draw = () => {
    const query = search.value.trim().toLowerCase();
    const page = pages.at(-1);
    body.classList.toggle('paged', Boolean(page));
    searchBar.hidden = Boolean(page?.form || page?.short?.());
    search.placeholder = page ? page.placeholder || 'Search' : 'Search actions, apps and Shortcuts';
    list.scrollTop = 0;
    if (page?.form) { drawForm(page); return; }
    if (page) { drawList(page, query); return; }
    const all = sections();
    if (!all.some((section) => section.id === libraryGroup)) libraryGroup = all[0]?.id;
    rail.replaceChildren(...all.map((section) => {
      const selected = !query && section.id === libraryGroup;
      return h('button', {
        class: `macro-library-cat${selected ? ' selected' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(selected),
        onclick: () => { libraryGroup = section.id; search.value = ''; draw(); },
      }, icon(section.icon), h('span', {}, section.label));
    }));
    const shown = query
      ? all.map((section) => ({ ...section, items: section.items.filter((item) => matches(item, query)).slice(0, SEARCH_LIMIT) }))
        .filter((section) => section.items.length)
      : all.filter((section) => section.id === libraryGroup);
    const icons = [];
    list.replaceChildren();
    if (!shown.length) list.append(h('p', { class: 'macro-empty' }, 'Nothing matches.'));
    shown.forEach((section) => {
      list.append(h('div', { class: 'macro-add-group' }, section.label));
      section.items.forEach((item) => list.append(libraryItem(item, icons)));
    });
    fillIcons(icons.slice(0, APP_ICON_BATCH));
  };

  // Apps, Shortcuts and audio devices load in the background and show when
  // they arrive; a form being filled in is left alone
  const redraw = () => { if (overlay.isConnected && !pages.at(-1)?.form) draw(); };
  if (lists.apps === null) {
    lists.apps = 'loading';
    loadApps().then((a) => { lists.apps = a || []; redraw(); }).catch(() => { lists.apps = []; redraw(); });
  }
  if (plat === 'macos' && lists.shortcuts === null) {
    lists.shortcuts = 'loading';
    api.shortcuts().then((names) => { lists.shortcuts = names || []; redraw(); }).catch(() => { lists.shortcuts = []; redraw(); });
  }
  if (lists.devices === null) {
    lists.devices = 'loading';
    api.mixer().then((mixer) => { lists.devices = mixer || { devices: [] }; redraw(); }).catch(() => { lists.devices = { devices: [] }; redraw(); });
  }

  search.addEventListener('input', draw);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') list.querySelector('.macro-add-item')?.click();
  });
  // Enter in a one-line field moves on, as Next does
  list.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.target.tagName !== 'INPUT' || event.target.type === 'checkbox') return;
    const next = list.querySelector('.macro-library-next');
    if (next && !next.disabled) { event.preventDefault(); next.click(); }
  });
  const heading = setup?.title || title || 'Add a step';
  overlay.append(h('div', { class: 'macro-picker macro-library', role: 'dialog', 'aria-modal': 'true', 'aria-label': heading },
    h('div', { class: 'macro-picker-head' }, h('h3', {}, heading), iconButton('close', 'Close', close)),
    searchBar,
    body));
  overlay.addEventListener('pointerdown', (event) => { if (event.target === overlay) close(); });
  document.addEventListener('keydown', onKey, true);
  (document.querySelector('.macro-panel') || document.body).append(overlay);
  if (setup) advance(setup.steps, setup.draft, 0);
  else if (start) startFlow(start);
  else draw();
  if (!pages.length) search.focus();
}

// The whole library, titled for what the step is for (an encoder's custom
// turn); onAdd gets the action set up there
export function openActionPicker({ title, onAdd }) {
  openLibrary(onAdd, null, null, null, title);
}

// Asks `steps` about `draft` in the library's sheet, then onDone(answers);
// with nothing to ask, onDone runs at once
export function openSetup({ title, steps, draft, doneLabel = 'Done', onDone }) {
  if (!steps.length) { onDone(draft); return; }
  openLibrary(onDone, null, null, { title, steps, draft, doneLabel });
}

// Whether adding this action asks something first
function asksFirst(type) {
  return Boolean(actionFlows(platform())[type]?.length);
}

function move(listEdit, from, to) {
  listEdit((list) => {
    if (to < 0 || to >= list.length) return;
    list.splice(to, 0, list.splice(from, 1)[0]);
  });
}

// Changes an action in the library: its questions again, the current
// answers marked, and Save puts the new one in its place
function editAction(action, onSave) {
  const plat = platform();
  openLibrary(onSave, null, null, {
    title: ACTIONS[action.type]?.label || 'Change step',
    steps: actionFlows(plat)[action.type] || [],
    draft: clone(action),
    doneLabel: 'Save',
  });
}

function row(action, index, count, locate, path, listKey) {
  const key = `${path}/${index}`;
  const plat = platform();
  const listEdit = (fn) => editBinding((b) => fn(locate(b)));
  const unavailable = !actionAvailable(action.type, plat);
  const def = ACTIONS[action.type];
  const editable = asksFirst(action.type);
  const save = (updated) => editBinding((b) => { locate(b)[index] = updated; });

  // Drag it, or focus it and use the arrow keys
  const grip = count > 1 ? h('button', {
    class: 'macro-grip', type: 'button', title: 'Drag to reorder', 'aria-label': 'Reorder (arrow keys)', draggable: true,
    ondragstart: (event) => {
      dragging = { listKey, index };
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', String(index));
      event.currentTarget.closest('.macro-action')?.classList.add('dragging');
    },
    ondragend: (event) => {
      dragging = null;
      event.currentTarget.closest('.macro-action')?.classList.remove('dragging');
    },
    onkeydown: (event) => {
      if (event.key === 'ArrowUp') { event.preventDefault(); move(listEdit, index, index - 1); }
      if (event.key === 'ArrowDown') { event.preventDefault(); move(listEdit, index, index + 1); }
    },
  }, icon('grip')) : null;

  const removeBtn = deleteButton('Remove this step', (event) => removeWithUndo({
    node: event.currentTarget.closest('.macro-action'),
    message: `Removed “${describeAction(action, plat)}”`,
    run: () => listEdit((list) => { list.splice(index, 1); }),
    onUndo: undo,
  }), { class: 'macro-action-remove' });

  // What it does, in a line; clicking it changes it
  const summary = (text) => h('button', {
    class: 'macro-action-summary', type: 'button', disabled: !editable, 'data-focus-key': `${key}:edit`,
    title: editable ? 'Change it' : '', onclick: () => editAction(action, save),
  },
  h('span', { class: 'macro-action-text' },
    h('span', { class: 'macro-action-name' }, text),
    // The kind of action under it, unless the line already says it
    def && !text.toLowerCase().startsWith(def.label.toLowerCase()) ? h('span', { class: 'macro-add-hint' }, def.label) : null),
  editable ? h('span', { class: 'macro-library-more' }, icon('chevron')) : null);

  const attachDrag = (node) => {
    node.addEventListener('dragover', (event) => {
      if (!dragging || dragging.listKey !== listKey) return;
      event.preventDefault();
      node.classList.add('drop');
    });
    node.addEventListener('dragleave', (event) => {
      if (!node.contains(event.relatedTarget)) node.classList.remove('drop');
    });
    node.addEventListener('drop', (event) => {
      node.classList.remove('drop');
      if (!dragging || dragging.listKey !== listKey) return;
      event.preventDefault();
      const from = dragging.index;
      dragging = null;
      if (from !== index) move(listEdit, from, index);
    });
    return node;
  };

  if (FLOW_TYPES.has(action.type)) {
    const flowNode = buildFlowContainer(action, index, count, locate, path, listKey, grip, removeBtn, summary);
    if (flowNode) return attachDrag(flowNode);
  }

  const meta = GROUP_META[def?.group] || { icon: 'macro' };
  const text = describeAction(action, plat);
  return attachDrag(h('div', {
    class: `macro-action macro-shortcut-block${unavailable ? ' unavailable' : ''}`,
    'data-action-type': action.type,
  },
  h('div', { class: 'macro-action-head' },
    grip,
    h('span', { class: 'macro-action-badge', title: def?.group || '' }, icon(meta.icon)),
    summary(text.charAt(0).toUpperCase() + text.slice(1)),
    unavailable ? h('span', { class: 'macro-chip small warn' }, `Not on ${plat === 'macos' ? 'macOS' : 'Windows'}`) : null,
    removeBtn)));
}

// The list at `locate(binding)`; `ensure` makes the place for a first step
// when the list is not there yet (a trigger with nothing on it)
export function actionList(locate, path, { compact = false, ensure = null } = {}) {
  const binding = currentBinding();
  const actions = (binding && locate(binding)) || [];
  const listKey = path;
  const plat = platform();
  const wrap = h('div', { class: `macro-actions${compact ? ' compact' : ''}` });

  const add = (action) => {
    editBinding((b) => {
      ensure?.(b);
      locate(b).push(action);
    });
  };

  const recordTyping = (button) => {
    if (button.classList.contains('recording')) { stopRecording(); return; }
    recordSequence(button, (recorded) => {
      if (recorded.length) editBinding((b) => { ensure?.(b); locate(b).push(...recorded); });
      else emit('ui');
    });
  };

  // While it records typing, the button that opened the menu stops it
  const openMenu = (anchor, start = null) => {
    if (recorder) { stopRecording(); return; }
    openLibrary(add, () => recordTyping(anchor), start);
  };

  if (actions.length) {
    const flowList = h('div', { class: 'macro-flow-list' });
    actions.forEach((action, index) => {
      if (index > 0) flowList.append(h('div', { class: 'macro-flow-connector', 'aria-hidden': 'true' }));
      flowList.append(row(action, index, actions.length, locate, path, listKey));
    });
    wrap.append(flowList);
  }

  if (!actions.length && !compact) {
    // Nothing yet: the common actions one click away, the rest a search away
    const more = h('button', { class: 'macro-preset macro-tile more', type: 'button' }, icon('search'), h('span', { class: 'macro-preset-label' }, 'More…'));
    more.addEventListener('click', () => openMenu(more));
    wrap.append(h('div', { class: 'macro-presets' },
      h('span', { class: 'macro-field-label' }, 'Add a step'),
      h('div', { class: 'macro-preset-grid macro-tiles' },
        QUICK.filter((type) => actionAvailable(type, plat)).map((type) => h('button', {
          class: 'macro-preset macro-tile', type: 'button',
          // A tile that asks something (which app, key or layout) asks it in the library
          onclick: (event) => (asksFirst(type) ? openMenu(event.currentTarget, type) : add(ACTIONS[type].make())),
        },
        icon(TILE_ICONS[type] || GROUP_META[ACTIONS[type]?.group]?.icon || 'macro'),
        h('span', { class: 'macro-preset-label' }, TILE_LABELS[type] || ACTIONS[type].label))),
        more)));
    return wrap;
  }

  // Action bar at bottom of list: quick chips + "Add action…" search button
  const addBtn = h('button', { class: 'macro-btn subtle macro-add', type: 'button' },
    icon('plus'),
    h('span', { class: 'macro-btn-text' }, compact ? 'Add step…' : 'Add action…'));
  addBtn.addEventListener('click', () => openMenu(addBtn));

  const tools = h('div', { class: 'macro-list-tools' },
    addBtn,
    !compact ? h('button', {
      class: 'macro-btn subtle small', type: 'button', title: 'Add keyboard shortcut',
      onclick: () => add(ACTIONS.keys.make()),
    }, icon('keyboard'), 'Shortcut') : null,
    !compact ? h('button', {
      class: 'macro-btn subtle small', type: 'button', title: 'Add wait delay',
      onclick: () => add(ACTIONS.delay.make()),
    }, icon('clock'), 'Wait') : null);
  wrap.append(tools);
  return wrap;
}

const TILE_ICONS = {
  launchApp: 'app',
  open: 'globe',
  media: 'next',
};

const TILE_LABELS = {
  keys: 'Shortcut',
  text: 'Type text',
  launchApp: 'Open app',
  window: 'Move window',
  open: 'Website',
  media: 'Media key',
  volume: 'Volume',
};

// The binding the list edits, or the blank one it becomes on the first edit
let bindingSource = () => null;
export function setBindingSource(source) {
  bindingSource = source;
}
function currentBinding() {
  return bindingSource();
}

export function cancelRecording() {
  stopRecording();
}
