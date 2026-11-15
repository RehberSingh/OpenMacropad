// An editable list of actions: rows that open into their fields, drag (or
// arrow buttons) to reorder, an add menu by group, and a key recorder. Lists
// nest (Repeat, Toggle, Cycle hold lists of their own). Each list is reached
// through `locate(binding)`, so an edit always lands on the saved binding.
import { openAppPicker } from './app-picker.js';
import {
  ACTIONS, APP_OPS, GROUPS, LAYER_MODES, LEVEL_MODES, MEDIA_KEYS, PROFILE_MODES, SHELLS,
  WINDOW_LAYOUTS, WINDOW_OTHERS, actionAvailable, describeAction, isFrontApp, systemOps,
} from './catalog.js';
import { checkbox, field, h, icon, iconButton, numberInput, select, textInput } from './dom.js';
import {
  KEY_GROUPS, chordLabel, isModifierEvent, keyAvailable, keyFromEvent, keyLabel,
  modifierLabel, modifierName, modifiersFromEvent, sequenceToActions, sortModifiers,
} from './keys.js';
import { api, editBinding, emit, platform, store } from './store.js';

// Rows open across redraws, by path
const expanded = new Set();
const specialOpen = new Set();
// A shortcut just added starts recording at once
let autoRecord = null;
// The common actions, as tiles in an empty list
const QUICK = ['keys', 'text', 'launchApp', 'window', 'media', 'volume'];
// Lists the editor asks the system for once, then keeps
const lists = { shortcuts: null, devices: null };
let dragging = null; // { listKey, index }
let recorder = null; // { stop() }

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
  const label = button.querySelector('.macro-btn-text');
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
// Field editors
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

// One field: click it and press the keys. Keys a keyboard lacks, or that the
// system takes first, are under "Special keys".
function chordEditor(action, update, path) {
  const plat = platform();
  const mods = plat === 'macos' ? ['primary', 'alt', 'shift', 'ctrl'] : ['primary', 'alt', 'shift', 'meta'];
  const label = chordLabel(action.modifiers, action.key, plat);
  const recordBtn = h('button', {
    class: `macro-chord-field${label ? '' : ' empty'}`, type: 'button', 'data-focus-key': `${path}:rec`,
    title: plat === 'macos' ? '⌘ works as Ctrl on Windows' : 'Ctrl works as ⌘ on a Mac',
    onclick: (event) => recordChord(event.currentTarget, (chord) => {
      if (chord) update((a) => { a.modifiers = sortModifiers(chord.modifiers); a.key = chord.key; });
      else emit('ui');
    }),
  }, label || 'Click, then press the keys');
  if (autoRecord === path) {
    autoRecord = null;
    setTimeout(() => { if (recordBtn.isConnected) recordBtn.click(); });
  }
  const toggles = h('div', { class: 'macro-mods', role: 'group', 'aria-label': 'Modifiers' },
    mods.map((mod) => h('button', {
      class: `macro-mod${action.modifiers.includes(mod) ? ' on' : ''}`,
      type: 'button',
      title: modifierName(mod, plat),
      'aria-pressed': String(action.modifiers.includes(mod)),
      onclick: () => update((a) => {
        a.modifiers = a.modifiers.includes(mod) ? a.modifiers.filter((m) => m !== mod) : sortModifiers([...a.modifiers, mod]);
      }),
    }, modifierLabel(mod, plat))));
  const picker = keyOptions(action.key);
  picker.addEventListener('change', () => update((a) => { a.key = picker.value; }));
  return h('div', { class: 'macro-chord' }, recordBtn,
    h('details', { class: 'macro-more', open: specialOpen.has(path), ontoggle: (e) => { if (e.target.open) specialOpen.add(path); else specialOpen.delete(path); } },
      h('summary', {}, 'Special keys'),
      h('div', { class: 'macro-row' }, toggles, picker)));
}

function appField(app, onPick, label = 'App') {
  const name = app?.name || app?.mac || app?.win;
  return field(label, h('button', {
    class: 'macro-app-btn', type: 'button',
    onclick: () => openAppPicker({ title: 'Choose an app', onPick }),
  }, icon('app'), name || 'Choose an app…'));
}

// Fetches a list once and redraws when it comes
function loadList(name, fetch) {
  if (lists[name] !== null) return lists[name];
  lists[name] = 'loading';
  fetch().then((value) => { lists[name] = value; }, () => { lists[name] = []; }).finally(() => emit('ui'));
  return 'loading';
}

function refreshList(name) {
  lists[name] = null;
  emit('ui');
}

// An app, or "App in front" for whichever app is in front when it runs
export function appChoice(app, onPick, { label = 'App', front = true } = {}) {
  const inFront = front && isFrontApp(app);
  const name = app?.name || app?.mac || app?.win;
  return field(label, h('div', { class: 'macro-app-choice' },
    front ? h('button', {
      class: `macro-chip${inFront ? ' selected' : ''}`, type: 'button', 'aria-pressed': String(inFront),
      onclick: () => onPick({ name: '', mac: '', win: '', path: '' }),
    }, 'App in front') : null,
    h('button', {
      class: `macro-app-btn${front && !inFront ? ' chosen' : ''}`, type: 'button',
      onclick: () => openAppPicker({ title: 'Choose an app', onPick }),
    }, icon('app'), !inFront && name ? name : 'Choose an app…')));
}

// The layouts as little screens with the window's part filled in
function windowPicker(action, update, path) {
  const tile = (op, label, [x, y, w, hgt]) => h('button', {
    class: `macro-window-tile${action.op === op ? ' selected' : ''}`, type: 'button', title: label, 'aria-label': label,
    'aria-pressed': String(action.op === op), 'data-focus-key': `${path}:w:${op}`,
    onclick: () => update((a) => { a.op = op; a.frame = null; }),
  }, h('span', { class: 'macro-window-screen' },
    h('span', { class: 'macro-window-area', style: `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${hgt * 100}%` })));
  const frame = action.frame || { x: 0, y: 0, w: 50, h: 100 };
  const pct = (prop, label) => field(label, numberInput(frame[prop], (value) => update((a) => {
    a.frame = { ...(a.frame || frame), [prop]: Math.max(0, Math.min(100, Math.round(value))) };
  }, `${path}:f${prop}`), { min: 0, max: 100, 'data-focus-key': `${path}:f${prop}` }));
  return [
    h('div', { class: 'macro-window-grid', role: 'group', 'aria-label': 'Layout' },
      Object.entries(WINDOW_LAYOUTS).map(([op, [label, rect]]) => tile(op, label, rect))),
    h('div', { class: 'macro-chip-row', role: 'group', 'aria-label': 'More' },
      Object.entries(WINDOW_OTHERS).map(([op, label]) => h('button', {
        class: `macro-chip${action.op === op ? ' selected' : ''}`, type: 'button', 'aria-pressed': String(action.op === op),
        onclick: () => update((a) => { a.op = op; a.frame = op === 'custom' ? frame : null; }),
      }, label))),
    action.op === 'custom' ? h('div', { class: 'macro-row macro-frame-row' },
      tile('custom', 'Custom', [frame.x / 100, frame.y / 100, frame.w / 100, frame.h / 100]),
      pct('x', 'Left %'), pct('y', 'Top %'), pct('w', 'Width %'), pct('h', 'Height %')) : null,
    h('p', { class: 'macro-note' }, 'Moves the window in front, on the display it is on.'),
  ];
}

function chipChoice(options, value, onPick, label) {
  return h('div', { class: 'macro-chip-row', role: 'group', 'aria-label': label },
    Object.entries(options).map(([key, text]) => h('button', {
      class: `macro-chip${value === key ? ' selected' : ''}`, type: 'button', 'aria-pressed': String(value === key),
      onclick: () => onPick(key),
    }, text)));
}

function shortcutFields(action, update, path, text) {
  const names = loadList('shortcuts', api.shortcuts);
  const picker = Array.isArray(names) && names.length
    ? select(Object.fromEntries([['', 'Choose a shortcut…'], ...(names.includes(action.name) || !action.name ? [] : [[action.name, `${action.name} (not found)`]]), ...names.map((n) => [n, n])]),
      action.name, (name) => update((a) => { a.name = name; }), { 'data-focus-key': `${path}:name` })
    : text('name', { placeholder: names === 'loading' ? 'Loading your shortcuts…' : 'As named in the Shortcuts app' });
  return [
    field('Shortcut', h('div', { class: 'macro-row' }, picker,
      iconButton('undo', 'Reload the list', () => refreshList('shortcuts')))),
    field('Input (optional)', text('input', { placeholder: 'Text handed to the shortcut' })),
    h('div', { class: 'macro-row' },
      h('button', { class: 'macro-btn subtle small', type: 'button', onclick: () => api.test([{ type: 'open', target: 'shortcuts://' }]) }, 'Open Shortcuts'),
      h('button', { class: 'macro-btn subtle small', type: 'button', onclick: () => api.test([{ type: 'open', target: 'shortcuts://create-shortcut' }]) }, icon('plus'), 'New shortcut')),
    h('p', { class: 'macro-note' }, 'Anything Shortcuts can do — HomeKit, Focus, Messages, apps’ own actions — a control can run.'),
  ];
}

function deviceFields(action, update, path) {
  const mixer = loadList('devices', api.mixer);
  const devices = (mixer?.devices || []).filter((d) => d.input === action.input);
  const options = { '': `Next ${action.input ? 'input' : 'output'} (goes round them all)` };
  devices.forEach((d) => { options[d.name] = d.name; });
  if (action.name && !(action.name in options)) options[action.name] = `${action.name} (not connected)`;
  return [
    chipChoice({ output: 'Output', input: 'Input' }, action.input ? 'input' : 'output',
      (kind) => update((a) => { a.input = kind === 'input'; a.name = ''; }), 'Output or input'),
    field('Device', h('div', { class: 'macro-row' },
      select(options, action.name, (name) => update((a) => { a.name = name; }), { 'data-focus-key': `${path}:device` }),
      iconButton('undo', 'Reload the list', () => refreshList('devices')))),
  ];
}

function levelFields(action, update, path) {
  return [
    field('Do', select(LEVEL_MODES, action.mode, (mode) => update((a) => { a.mode = mode; }), { 'data-focus-key': `${path}:mode` })),
    action.mode === 'set' || action.mode === 'change'
      ? field(action.mode === 'set' ? 'Level (%)' : 'By (percentage points)', numberInput(action.value, (value) => update((a) => { a.value = Math.round(value); }, path), {
        min: action.mode === 'set' ? 0 : -100, max: 100, 'data-focus-key': `${path}:value`,
      }))
      : null,
  ];
}

function fieldsFor(action, update, locate, path) {
  const plat = platform();
  const text = (prop, attrs = {}) => textInput(action[prop], (value) => update((a) => { a[prop] = value; }, `${path}:${prop}`), { 'data-focus-key': `${path}:${prop}`, ...attrs });
  const area = (prop, attrs = {}) => h('textarea', {
    class: 'macro-input macro-textarea', spellcheck: false, 'data-focus-key': `${path}:${prop}`, ...attrs,
    oninput: (e) => update((a) => { a[prop] = e.target.value; }, `${path}:${prop}`),
  }, action[prop] || '');
  const number = (prop, attrs = {}) => numberInput(action[prop], (value) => update((a) => { a[prop] = value; }, `${path}:${prop}`), { 'data-focus-key': `${path}:${prop}`, ...attrs });

  switch (action.type) {
    case 'keys':
      return [chordEditor(action, update, path)];
    case 'holdKeys':
      return [chordEditor(action, update, path), h('p', { class: 'macro-note' }, 'Stays down until you let go of the control.')];
    case 'keyDown':
    case 'keyUp': {
      const options = { Shift: 'Shift', Ctrl: plat === 'macos' ? 'Control' : 'Ctrl', Alt: plat === 'macos' ? 'Option' : 'Alt', Meta: plat === 'macos' ? 'Command' : 'Windows key' };
      const isMod = action.key in options;
      return [
        field('Key', select({ ...options, other: 'Another key…' }, isMod ? action.key : 'other', (value) => update((a) => { a.key = value === 'other' ? 'a' : value; }), { 'data-focus-key': `${path}:key` })),
        isMod ? null : field('Other key', (() => {
          const picker = keyOptions(action.key);
          const input = text('key', { placeholder: 'a, 1, F13…', maxlength: 24 });
          picker.addEventListener('change', () => picker.value && update((a) => { a.key = picker.value; }));
          return h('div', { class: 'macro-row' }, input, picker);
        })()),
        h('p', { class: 'macro-note' }, 'Pair a Key down with a Key up on another trigger. Stop all macros lets go of keys left down.'),
      ];
    }
    case 'text':
      return [
        field('Text', area('text', { rows: 3, placeholder: 'Hello, world' })),
        checkbox(action.paste, (paste) => update((a) => { a.paste = paste; }), 'Paste it (fast, for long text; puts your clipboard back after)'),
      ];
    case 'media':
      return [field('Key', select(MEDIA_KEYS, action.key, (key) => update((a) => { a.key = key; }), { 'data-focus-key': `${path}:key` }))];
    case 'volume':
    case 'mic':
      return levelFields(action, update, path);
    case 'appVolume':
      return [
        appChoice(action.app, (app) => update((a) => { a.app = app; })),
        ...levelFields(action, update, path),
        h('p', { class: 'macro-note' }, plat === 'macos'
          ? 'macOS asks once to let OpenMacropad handle app sound (Screen & System Audio Recording).'
          : 'The app’s slider in the Windows volume mixer.'),
      ];
    case 'brightness':
      return [
        field('Do', select({ change: 'Change by', set: 'Set to' }, action.mode, (mode) => update((a) => { a.mode = mode; }), { 'data-focus-key': `${path}:mode` })),
        field(action.mode === 'set' ? 'Level (%)' : 'By (percentage points)', numberInput(action.value, (value) => update((a) => { a.value = Math.round(value); }, path), {
          min: action.mode === 'set' ? 0 : -100, max: 100, 'data-focus-key': `${path}:value`,
        })),
        h('p', { class: 'macro-note' }, plat === 'macos'
          ? 'The display under the pointer: built-in and Apple displays.'
          : 'The display under the pointer: laptop screens and monitors with DDC/CI.'),
      ];
    case 'window':
      return windowPicker(action, update, path);
    case 'app':
      return [
        chipChoice(APP_OPS, action.op, (op) => update((a) => { a.op = op; }), 'What to do'),
        appChoice(action.app, (app) => update((a) => { a.app = app; })),
      ];
    case 'system':
      return [chipChoice(systemOps(plat), action.op, (op) => update((a) => { a.op = op; }), 'System action'),
        ['darkMode', 'emptyTrash'].includes(action.op) && plat === 'macos'
          ? h('p', { class: 'macro-note' }, 'macOS asks once before OpenMacropad may do this.') : null];
    case 'audioDevice':
      return deviceFields(action, update, path);
    case 'notify':
      return [field('Title', text('title', { placeholder: 'Recording', maxlength: 60 })),
        field('Message', text('message', { placeholder: 'Optional second line', maxlength: 120 })),
        h('p', { class: 'macro-note' }, 'Shows in the pop-up, like a volume change does.')];
    case 'clipboard':
      return [field('Text', area('text', { rows: 3, placeholder: 'Copied when the control runs' }))];
    case 'mouseClick':
      return [h('div', { class: 'macro-row' },
        field('Button', select({ left: 'Left', right: 'Right', middle: 'Middle' }, action.button, (button) => update((a) => { a.button = button; }), { 'data-focus-key': `${path}:button` })),
        field('Clicks', select({ 1: 'Single', 2: 'Double', 3: 'Triple' }, String(action.count), (count) => update((a) => { a.count = Number(count); }), { 'data-focus-key': `${path}:count` })))];
    case 'mouseScroll':
      return [h('div', { class: 'macro-row' },
        field('Down (lines)', number('y', { step: 1 })),
        field('Right (lines)', number('x', { step: 1 }))),
      h('p', { class: 'macro-note' }, 'Negative values scroll up or left.')];
    case 'mouseMove':
      return [h('div', { class: 'macro-row' }, field('X', number('x')), field('Y', number('y'))),
        checkbox(action.relative, (relative) => update((a) => { a.relative = relative; }), 'From where the pointer is now')];
    case 'launchApp':
      return [appField(action.app, (app) => update((a) => { a.app = app; })),
        h('p', { class: 'macro-note' }, 'Opens it, or brings it to the front when it is already open.')];
    case 'open':
      return [field('Website, file or folder', text('target', { placeholder: 'https://… or /Users/…' }))];
    case 'http':
      return [
        h('div', { class: 'macro-row' },
          field('Method', select({ GET: 'GET', POST: 'POST', PUT: 'PUT', PATCH: 'PATCH', DELETE: 'DELETE' }, action.method, (method) => update((a) => { a.method = method; }), { 'data-focus-key': `${path}:method` })),
          field('URL', text('url', { placeholder: 'http://homeassistant.local:8123/api/…' }))),
        field('Headers', h('textarea', {
          class: 'macro-input macro-textarea', rows: 2, spellcheck: false, 'data-focus-key': `${path}:headers`, placeholder: 'Authorization: Bearer …',
          oninput: (e) => update((a) => {
            a.headers = e.target.value.split('\n').map((line) => line.split(/:(.*)/s)).filter(([name]) => name?.trim())
              .map(([name, value]) => ({ name: name.trim(), value: (value || '').trim() }));
          }, `${path}:headers`),
        }, (action.headers || []).map((hd) => `${hd.name}: ${hd.value}`).join('\n')), 'One per line'),
        ['POST', 'PUT', 'PATCH'].includes(action.method) ? field('Body', area('body', { rows: 3, placeholder: '{"entity_id": "light.desk"}' })) : null,
      ];
    case 'shell':
      return [
        field('Shell', select(SHELLS[plat] || SHELLS.macos, action.shell, (shell) => update((a) => { a.shell = shell; }), { 'data-focus-key': `${path}:shell` })),
        field('Command', area('command', { rows: 3, class: 'macro-input macro-textarea macro-code', placeholder: plat === 'windows' ? 'Start-Process notepad' : 'open -a Calculator' })),
        h('p', { class: 'macro-note' }, 'The next action waits for it to finish (up to a minute).'),
      ];
    case 'appleScript':
      return [field('Script', area('script', { rows: 4, class: 'macro-input macro-textarea macro-code' })),
        h('p', { class: 'macro-note' }, 'macOS asks once before a script may control each app.')];
    case 'appleShortcut':
      return shortcutFields(action, update, path, text);
    case 'midi':
      return [
        h('div', { class: 'macro-row' },
          field('Message', select({ note: 'Note', cc: 'Control change', program: 'Program change' }, action.kind, (kind) => update((a) => { a.kind = kind; }), { 'data-focus-key': `${path}:kind` })),
          field('Channel', number('channel', { min: 1, max: 16 }))),
        h('div', { class: 'macro-row' },
          field(action.kind === 'cc' ? 'Controller' : action.kind === 'note' ? 'Note' : 'Program', number('number', { min: 0, max: 127 })),
          action.kind === 'program' ? null : field(action.kind === 'note' ? 'Velocity' : 'Value', number('value', { min: 0, max: 127 }))),
        h('p', { class: 'macro-note' }, plat === 'macos'
          ? 'Goes out on the “OpenMacropad” MIDI port your DAW lists.'
          : 'Goes out on the port chosen in Macro settings (for example a loopMIDI port).'),
      ];
    case 'delay':
      return [field('Milliseconds', number('ms', { min: 0, max: 600000, step: 10 }))];
    case 'repeat':
      return [field('Times', number('count', { min: 1, max: 10000 })),
        nested('Repeat these', (b) => locate(b).actions, `${path}/actions`)];
    case 'toggle':
      return [nested('First time', (b) => locate(b).a, `${path}/a`), nested('Next time', (b) => locate(b).b, `${path}/b`)];
    case 'cycle':
      return [
        ...action.steps.map((_, i) => nested(`Step ${i + 1}`, (b) => locate(b).steps[i], `${path}/s${i}`, action.steps.length > 1
          ? () => update((a) => { a.steps.splice(i, 1); }) : null)),
        h('button', { class: 'macro-btn subtle', type: 'button', onclick: () => update((a) => { a.steps.push([]); }) }, icon('plus'), 'Add step'),
      ];
    case 'layer': {
      const layers = store.config.layers;
      return [
        field('Do', select(LAYER_MODES, action.mode, (mode) => update((a) => { a.mode = mode; }), { 'data-focus-key': `${path}:mode` })),
        action.mode === 'clear' ? null : field('Layer', layers.length
          ? select(Object.fromEntries([['', 'Choose…'], ...layers.map((l) => [l, l])]), action.name, (name) => update((a) => { a.name = name; }), { 'data-focus-key': `${path}:name` })
          : h('p', { class: 'macro-note' }, 'Add a layer with the + next to Base first.')),
      ];
    }
    case 'profile':
      return [
        field('Do', select(PROFILE_MODES, action.mode, (mode) => update((a) => { a.mode = mode; }), { 'data-focus-key': `${path}:mode` })),
        action.mode === 'follow' ? null : field('Profile', select(
          Object.fromEntries(store.config.profiles.map((p) => [p.id, p.name])), action.id, (id) => update((a) => { a.id = id; }), { 'data-focus-key': `${path}:id` })),
      ];
    case 'stopAll':
      return [h('p', { class: 'macro-note' }, 'Stops every running macro and lets go of keys they hold.')];
    case 'toggleMacros':
      return [h('p', { class: 'macro-note' }, 'This control keeps working while macros are off, so it can turn them back on.')];
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

function nested(title, locate, path, onRemove = null) {
  return h('div', { class: 'macro-nested' },
    h('div', { class: 'macro-nested-head' }, h('span', {}, title),
      onRemove ? iconButton('trash', `Remove ${title.toLowerCase()}`, onRemove) : null),
    actionList(locate, path, { compact: true }));
}

function addMenu(onAdd, onRecord) {
  const plat = platform();
  const menu = h('div', { class: 'macro-add-menu', role: 'menu' });
  const search = h('input', { class: 'macro-input', type: 'search', placeholder: 'Find an action…', 'aria-label': 'Find an action' });
  const list = h('div', { class: 'macro-add-list' });
  const draw = () => {
    const query = search.value.trim().toLowerCase();
    list.replaceChildren();
    GROUPS.forEach((group) => {
      const items = Object.entries(ACTIONS).filter(([type, def]) => def.group === group && actionAvailable(type, plat)
        && (!query || `${def.label} ${def.hint || ''} ${group}`.toLowerCase().includes(query)));
      if (!items.length) return;
      list.append(h('div', { class: 'macro-add-group' }, group));
      items.forEach(([, def]) => list.append(h('button', {
        class: 'macro-add-item', type: 'button', role: 'menuitem',
        onclick: () => { close(); onAdd(def.make()); },
      }, h('span', {}, def.label), def.hint ? h('span', { class: 'macro-add-hint' }, def.hint) : null)));
      if (group === 'Keyboard' && onRecord && (!query || 'record typing'.includes(query))) {
        list.append(h('button', { class: 'macro-add-item', type: 'button', role: 'menuitem', onclick: () => { close(); onRecord(); } }, 'Record what I type…'));
      }
    });
  };
  const close = () => {
    menu.remove();
    window.removeEventListener('pointerdown', outside, true);
  };
  const outside = (event) => { if (!menu.contains(event.target)) close(); };
  search.addEventListener('input', draw);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.stopPropagation(); close(); }
    if (event.key === 'Enter') list.querySelector('.macro-add-item')?.click();
  });
  menu.append(search, list);
  draw();
  setTimeout(() => window.addEventListener('pointerdown', outside, true));
  return { menu, focus: () => search.focus() };
}

function move(listEdit, from, to) {
  listEdit((list) => {
    if (to < 0 || to >= list.length) return;
    list.splice(to, 0, list.splice(from, 1)[0]);
  });
}

function row(action, index, count, locate, path, listKey) {
  const key = `${path}/${index}`;
  const open = expanded.has(key);
  const plat = platform();
  const listEdit = (fn) => editBinding((b) => fn(locate(b)));
  const update = (fn, coalesce) => editBinding((b) => fn(locate(b)[index]), coalesce ? { coalesce } : undefined);
  const unavailable = !actionAvailable(action.type, plat);
  const node = h('div', {
    class: `macro-action${open ? ' open' : ''}${unavailable ? ' unavailable' : ''}`,
    ondragover: (event) => {
      if (!dragging || dragging.listKey !== listKey) return;
      event.preventDefault();
      node.classList.add('drop');
    },
    ondragleave: () => node.classList.remove('drop'),
    ondrop: (event) => {
      node.classList.remove('drop');
      if (!dragging || dragging.listKey !== listKey) return;
      event.preventDefault();
      const from = dragging.index;
      dragging = null;
      if (from !== index) move(listEdit, from, index);
    },
  });
  // Drag it, or focus it and use the arrow keys
  const grip = count > 1 ? h('button', {
    class: 'macro-grip', type: 'button', title: 'Drag to reorder', 'aria-label': 'Reorder (arrow keys)', draggable: true,
    ondragstart: (event) => {
      dragging = { listKey, index };
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', String(index));
      node.classList.add('dragging');
    },
    ondragend: () => { dragging = null; node.classList.remove('dragging'); },
    onkeydown: (event) => {
      if (event.key === 'ArrowUp') { event.preventDefault(); move(listEdit, index, index - 1); }
      if (event.key === 'ArrowDown') { event.preventDefault(); move(listEdit, index, index + 1); }
    },
  }, icon('grip')) : null;
  const summary = describeAction(action, plat);
  const head = h('div', { class: 'macro-action-head' },
    grip,
    h('button', {
      class: 'macro-action-title', type: 'button', 'aria-expanded': String(open), 'data-focus-key': `${key}:head`,
      onclick: () => { if (open) expanded.delete(key); else expanded.add(key); emit('ui'); },
    },
    h('span', { class: 'macro-action-type' }, ACTIONS[action.type]?.label || action.type),
    h('span', { class: 'macro-action-summary' }, unavailable ? `Not on ${plat === 'macos' ? 'macOS' : 'Windows'} · ${summary}` : summary)),
    iconButton('trash', 'Remove', () => { expanded.delete(key); listEdit((list) => { list.splice(index, 1); }); }, { class: 'macro-icon-btn macro-action-remove' }));
  node.append(head);
  if (open) node.append(h('div', { class: 'macro-action-body' }, fieldsFor(action, update, (b) => locate(b)[index], key)));
  return node;
}

// The list at `locate(binding)`
export function actionList(locate, path, { compact = false } = {}) {
  const binding = currentBinding();
  const actions = (binding && locate(binding)) || [];
  const listKey = path;
  const plat = platform();
  const wrap = h('div', { class: `macro-actions${compact ? ' compact' : ''}` });
  actions.forEach((action, index) => wrap.append(row(action, index, actions.length, locate, path, listKey)));
  const add = (action) => {
    const key = `${path}/${actions.length}`;
    expanded.add(key);
    if (action.type === 'keys' || action.type === 'holdKeys') autoRecord = key;
    editBinding((b) => locate(b).push(action));
  };
  const recordTyping = (button) => {
    if (button.classList.contains('recording')) { stopRecording(); return; }
    recordSequence(button, (recorded) => {
      if (recorded.length) editBinding((b) => locate(b).push(...recorded));
      else emit('ui');
    });
  };
  const openMenu = (anchor) => {
    const { menu, focus } = addMenu(add, () => recordTyping(anchor));
    anchor.after(menu);
    focus();
  };

  if (!actions.length && !compact) {
    // Nothing yet: the common choices, one click each
    const more = h('button', { class: 'macro-tile more', type: 'button' }, icon('plus'), h('span', { class: 'macro-btn-text' }, 'More…'));
    more.addEventListener('click', () => openMenu(more));
    wrap.append(h('div', { class: 'macro-tiles' },
      QUICK.filter((type) => actionAvailable(type, plat)).map((type) => h('button', {
        class: 'macro-tile', type: 'button', onclick: () => add(ACTIONS[type].make()),
      }, TILE_LABELS[type] || ACTIONS[type].label)),
      more));
    return wrap;
  }
  const addBtn = h('button', { class: 'macro-btn subtle macro-add', type: 'button' }, icon('plus'), h('span', { class: 'macro-btn-text' }, compact ? 'Add' : 'Then…'));
  addBtn.addEventListener('click', () => openMenu(addBtn));
  wrap.append(h('div', { class: 'macro-list-tools' }, addBtn));
  return wrap;
}

const TILE_LABELS = {
  keys: 'Shortcut',
  text: 'Type text',
  launchApp: 'Open app',
  window: 'Move window',
  open: 'Open website',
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

