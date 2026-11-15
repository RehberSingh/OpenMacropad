// An editable list of actions: Apple Shortcuts-style Mad-Libs inline sentence
// blocks, visual flow containers (Repeat, Toggle, Cycle), a smart searchable
// action bar (searching actions, apps, and Apple Shortcuts), and a key recorder.
// Each list is reached through `locate(binding)`, so an edit always lands on
// the saved binding.
import { loadApps, openAppPicker } from './app-picker.js';
import {
  ACTIONS, APP_OPS, GROUPS, GROUP_META, LAYER_MODES, LEVEL_MODES, MEDIA_KEYS, OPEN_POSITIONS, PROFILE_MODES, SHELLS,
  WINDOW_LAYOUTS, WINDOW_OTHERS, actionAvailable, appRef, describeAction, isFrontApp, systemOps,
} from './catalog.js';
import { field, h, icon, iconButton, numberInput, popover, select, textInput } from './dom.js';
import {
  KEY_GROUPS, chordLabel, isModifierEvent, keyAvailable, keyFromEvent, keyLabel,
  modifierLabel, modifierName, modifiersFromEvent, sequenceToActions, sortModifiers,
} from './keys.js';
import { api, editBinding, emit, platform, store } from './store.js';

// Rows whose extra details are expanded across redraws, by path
const expanded = new Set();
const specialOpen = new Set();
// A shortcut just added starts recording at once
let autoRecord = null;
// The common actions, as tiles in an empty list
const QUICK = ['keys', 'text', 'launchApp', 'window', 'media', 'volume'];
// Lists the editor asks the system for once, then keeps
const lists = { shortcuts: null, devices: null, apps: null };
let dragging = null; // { listKey, index }
let recorder = null; // { stop() }

const FLOW_TYPES = new Set(['repeat', 'toggle', 'cycle']);

// Key down/up names for modifiers, as the shortcut's modifier on each system
const MODIFIER_KEYS = {
  Shift: () => 'shift',
  Alt: () => 'alt',
  Ctrl: (plat) => (plat === 'macos' ? 'ctrl' : 'primary'),
  Meta: (plat) => (plat === 'macos' ? 'primary' : 'meta'),
};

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
// Inline Mad-Libs Token Builders
// ---------------------------------------------------------------------------

function pillSelect(options, value, onchange, attrs = {}) {
  return select(options, value, onchange, {
    ...attrs,
    class: `macro-select macro-pill-select ${attrs.class || ''}`.trim(),
  });
}

function pillInput(value, oninput, attrs = {}) {
  return textInput(value, oninput, {
    ...attrs,
    class: `macro-input macro-pill-input ${attrs.class || ''}`.trim(),
  });
}

function pillNumber(value, oninput, attrs = {}) {
  return numberInput(value, oninput, {
    ...attrs,
    class: `macro-input macro-number macro-pill-number ${attrs.class || ''}`.trim(),
  });
}

function pillApp(app, onPick, { front = false, placeholder = 'Choose app…' } = {}) {
  const inFront = front && isFrontApp(app);
  const name = app?.name || app?.mac || app?.win;
  const text = inFront ? 'App in front' : (name || placeholder);
  return h('button', {
    class: `macro-pill-btn${!inFront && !name ? ' empty' : ''}`,
    type: 'button',
    onclick: () => openAppPicker({ title: 'Choose an app', frontOption: front, onPick }),
  }, icon('app'), h('span', {}, text));
}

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

// Inline chord recorder pill for the Mad-Libs sentence
function chordPill(action, update, path) {
  const plat = platform();
  const label = chordLabel(action.modifiers, action.key, plat);
  const recordBtn = h('button', {
    class: `macro-chord-field macro-pill-chord${label ? '' : ' empty'}`, type: 'button', 'data-focus-key': `${path}:rec`,
    title: plat === 'macos' ? 'Click to record · ⌘ works as Ctrl on Windows' : 'Click to record · Ctrl works as ⌘ on a Mac',
    onclick: (event) => recordChord(event.currentTarget, (chord) => {
      if (chord) update((a) => { a.modifiers = sortModifiers(chord.modifiers); a.key = chord.key; });
      else emit('ui');
    }),
  }, label || 'Press keys…');
  if (autoRecord === path) {
    autoRecord = null;
    setTimeout(() => { if (recordBtn.isConnected) recordBtn.click(); });
  }
  return recordBtn;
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

// The layouts as little screens with the window's part filled in. `key` is
// the field that holds the layout ("op" to move a window, "window" to place
// an app just opened) and `others` the choices besides the layouts.
function windowPicker(action, update, path, { key = 'op', others = WINDOW_OTHERS } = {}) {
  const current = action[key];
  const tile = (op, label, [x, y, w, hgt]) => h('button', {
    class: `macro-window-tile${current === op ? ' selected' : ''}`, type: 'button', title: label, 'aria-label': label,
    'aria-pressed': String(current === op), 'data-focus-key': `${path}:w:${op}`,
    onclick: () => update((a) => { a[key] = op; a.frame = null; }),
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
      Object.entries(others).map(([op, label]) => h('button', {
        class: `macro-chip${current === op ? ' selected' : ''}`, type: 'button', 'aria-pressed': String(current === op),
        onclick: () => update((a) => { a[key] = op; a.frame = op === 'custom' ? frame : null; }),
      }, label))),
    current === 'custom' ? h('div', { class: 'macro-row macro-frame-row' },
      tile('custom', 'Custom', [frame.x / 100, frame.y / 100, frame.w / 100, frame.h / 100]),
      pct('x', 'Left %'), pct('y', 'Top %'), pct('w', 'Width %'), pct('h', 'Height %')) : null,
  ];
}

// ---------------------------------------------------------------------------
// Apple Shortcuts-style Sentence Builder + Optional Detail Body
// ---------------------------------------------------------------------------

function buildActionSentence(action, update, locate, path) {
  const plat = platform();
  const isOpen = expanded.has(path);
  const toggleOpen = () => {
    if (expanded.has(path)) expanded.delete(path);
    else expanded.add(path);
    emit('ui');
  };

  // Switch between keyboard action types in one block. Key down/up name a
  // modifier as a key ("Shift"); a shortcut keeps it as a modifier.
  const switchKeyMode = (newType) => update((a) => {
    const chord = newType === 'keys' || newType === 'holdKeys';
    const wasChord = a.type === 'keys' || a.type === 'holdKeys';
    let key = a.key || '';
    let mods = a.modifiers || [];
    if (chord && !wasChord && MODIFIER_KEYS[key]) {
      mods = [MODIFIER_KEYS[key](plat)];
      key = '';
    } else if (!chord && wasChord && !key) {
      key = Object.keys(MODIFIER_KEYS).find((name) => mods.includes(MODIFIER_KEYS[name](plat))) || 'Shift';
    }
    Object.keys(a).forEach((k) => delete a[k]);
    a.type = newType;
    if (chord) {
      a.modifiers = sortModifiers(mods);
      a.key = key;
      if (!key) autoRecord = path;
    } else {
      a.key = key || 'Shift';
    }
  });

  // Switch between launchApp and app ops seamlessly
  const switchAppOp = (newOp) => update((a) => {
    const app = a.app || { name: '', mac: '', win: '', path: '' };
    Object.keys(a).forEach((k) => delete a[k]);
    if (newOp === 'launch') {
      a.type = 'launchApp';
      a.app = app;
      a.window = null;
      a.frame = null;
    } else {
      a.type = 'app';
      a.op = newOp;
      a.app = app;
    }
  });

  // Switch between text (type/paste) and clipboard seamlessly
  const switchTextMode = (mode) => update((a) => {
    const txt = a.text || '';
    Object.keys(a).forEach((k) => delete a[k]);
    if (mode === 'clipboard') {
      a.type = 'clipboard';
      a.text = txt;
    } else {
      a.type = 'text';
      a.text = txt;
      a.paste = mode === 'paste';
    }
  });

  // Switch between volume, appVolume, and mic seamlessly
  const switchAudioTarget = (target) => update((a) => {
    const mode = a.mode || 'change';
    const value = typeof a.value === 'number' ? a.value : 5;
    const app = a.app || { name: '', mac: '', win: '', path: '' };
    Object.keys(a).forEach((k) => delete a[k]);
    a.type = target;
    if (target === 'appVolume') a.app = app;
    a.mode = mode;
    a.value = value;
  });

  switch (action.type) {
    case 'keys':
    case 'holdKeys':
      return {
        tokens: [
          pillSelect({ keys: 'Press', holdKeys: 'Hold', keyDown: 'Key down', keyUp: 'Key up' }, action.type, switchKeyMode, { 'aria-label': 'Key mode', 'data-focus-key': `${path}:kmode` }),
          chordPill(action, update, path),
        ],
        details: [
          specialKeysDrawer(action, update, path),
          action.type === 'holdKeys' ? h('p', { class: 'macro-note' }, 'Stays held down until you release the physical control.') : null,
        ],
      };

    case 'keyDown':
    case 'keyUp': {
      const options = { Shift: 'Shift', Ctrl: plat === 'macos' ? 'Control' : 'Ctrl', Alt: plat === 'macos' ? 'Option' : 'Alt', Meta: plat === 'macos' ? 'Command' : 'Windows key' };
      const isMod = action.key in options;
      return {
        tokens: [
          pillSelect({ keys: 'Press', holdKeys: 'Hold', keyDown: 'Key down', keyUp: 'Key up' }, action.type, switchKeyMode, { 'aria-label': 'Key mode', 'data-focus-key': `${path}:kmode` }),
          pillSelect({ ...options, other: 'Other key…' }, isMod ? action.key : 'other', (value) => update((a) => { a.key = value === 'other' ? 'a' : value; }), { 'data-focus-key': `${path}:key` }),
          !isMod ? pillInput(action.key, (v) => update((a) => { a.key = v; }, `${path}:okey`), { placeholder: 'a, F13…', 'data-focus-key': `${path}:okey` }) : null,
        ],
        details: !isMod ? [
          (() => {
            const picker = keyOptions(action.key);
            picker.addEventListener('change', () => picker.value && update((a) => { a.key = picker.value; }));
            return field('Pick special key', picker);
          })(),
        ] : null,
      };
    }

    case 'text':
    case 'clipboard': {
      const mode = action.type === 'clipboard' ? 'clipboard' : (action.paste ? 'paste' : 'type');
      return {
        tokens: [
          pillSelect({ type: 'Type text', paste: 'Paste text', clipboard: 'Copy to clipboard' }, mode, switchTextMode, { 'data-focus-key': `${path}:tmode` }),
          pillInput(action.text, (v) => update((a) => { a.text = v; }, `${path}:text`), { placeholder: 'Hello, world…', 'data-focus-key': `${path}:text`, class: 'macro-pill-wide' }),
        ],
        details: [
          field('Multi-line text', h('textarea', {
            class: 'macro-input macro-textarea', rows: 3, spellcheck: false, 'data-focus-key': `${path}:area`, placeholder: 'Enter longer or multi-line text…',
            oninput: (e) => update((a) => { a.text = e.target.value; }, `${path}:area`),
          }, action.text || '')),
        ],
      };
    }

    case 'media':
      return {
        tokens: [
          h('span', { class: 'macro-sentence-word' }, 'Media'),
          pillSelect(MEDIA_KEYS, action.key, (key) => update((a) => { a.key = key; }), { 'data-focus-key': `${path}:key` }),
        ],
      };

    case 'volume':
    case 'mic':
    case 'appVolume': {
      const showVal = action.mode === 'set' || action.mode === 'change';
      return {
        tokens: [
          pillSelect({ volume: 'System volume', appVolume: 'App volume', mic: 'Mic level' }, action.type, switchAudioTarget, { 'data-focus-key': `${path}:atarget` }),
          action.type === 'appVolume' ? pillApp(action.app, (app) => update((a) => { a.app = app; }), { front: true }) : null,
          pillSelect(LEVEL_MODES, action.mode, (mode) => update((a) => { a.mode = mode; }), { 'data-focus-key': `${path}:mode` }),
          showVal ? pillNumber(action.value, (v) => update((a) => { a.value = Math.round(v); }, `${path}:val`), {
            min: action.mode === 'set' ? 0 : -100, max: 100, 'data-focus-key': `${path}:val`,
          }) : null,
          showVal ? h('span', { class: 'macro-sentence-unit' }, '%') : null,
        ],
      };
    }

    case 'brightness': {
      const showVal = action.mode === 'set' || action.mode === 'change';
      return {
        tokens: [
          h('span', { class: 'macro-sentence-word' }, 'Brightness'),
          pillSelect({ change: 'Change by', set: 'Set to' }, action.mode, (mode) => update((a) => { a.mode = mode; }), { 'data-focus-key': `${path}:mode` }),
          showVal ? pillNumber(action.value, (v) => update((a) => { a.value = Math.round(v); }, `${path}:val`), {
            min: action.mode === 'set' ? 0 : -100, max: 100, 'data-focus-key': `${path}:val`,
          }) : null,
          showVal ? h('span', { class: 'macro-sentence-unit' }, '%') : null,
        ],
      };
    }

    case 'window': {
      const allWindowOps = {
        ...Object.fromEntries(Object.entries(WINDOW_LAYOUTS).map(([k, [lbl]]) => [k, lbl])),
        ...WINDOW_OTHERS,
      };
      return {
        tokens: [
          h('span', { class: 'macro-sentence-word' }, 'Snap window to'),
          pillSelect(allWindowOps, action.op, (op) => update((a) => {
            a.op = op;
            a.frame = op === 'custom' ? (a.frame || { x: 0, y: 0, w: 50, h: 100 }) : null;
          }), { 'data-focus-key': `${path}:wop` }),
          h('button', {
            class: `macro-pill-btn subtle${isOpen ? ' active' : ''}`, type: 'button', title: 'Visual layout grid',
            onclick: toggleOpen,
          }, 'Grid'),
        ],
        details: windowPicker(action, update, path),
      };
    }

    case 'launchApp':
    case 'app': {
      const opVal = action.type === 'launchApp' ? 'launch' : action.op;
      const ops = { launch: 'Open / Focus', ...APP_OPS };
      const launch = action.type === 'launchApp';
      // Opening can also put the app's window somewhere; left out, it opens where it was
      const positions = {
        '': 'where it was',
        ...Object.fromEntries(Object.entries(WINDOW_LAYOUTS).map(([k, [lbl]]) => [k, lbl.toLowerCase()])),
        ...Object.fromEntries(Object.entries(OPEN_POSITIONS).map(([k, lbl]) => [k, lbl.toLowerCase()])),
      };
      return {
        tokens: [
          pillSelect(ops, opVal, switchAppOp, { 'data-focus-key': `${path}:appop` }),
          pillApp(action.app, (app) => update((a) => { a.app = app; }), { front: !launch }),
          launch ? h('span', { class: 'macro-sentence-unit' }, 'at') : null,
          launch ? pillSelect(positions, action.window || '', (where) => update((a) => {
            a.window = where || null;
            a.frame = where === 'custom' ? (a.frame || { x: 0, y: 0, w: 50, h: 100 }) : null;
            if (where) expanded.add(path);
          }), { 'aria-label': 'Window position', 'data-focus-key': `${path}:where` }) : null,
        ],
        details: launch && action.window ? windowPicker(action, update, path, { key: 'window', others: OPEN_POSITIONS }) : null,
      };
    }

    case 'system':
      return {
        tokens: [
          h('span', { class: 'macro-sentence-word' }, 'System'),
          pillSelect(systemOps(plat), action.op, (op) => update((a) => { a.op = op; }), { 'data-focus-key': `${path}:sysop` }),
        ],
      };

    case 'audioDevice': {
      const mixer = loadList('devices', api.mixer);
      const devices = (mixer?.devices || []).filter((d) => d.input === action.input);
      const options = { '': `Next ${action.input ? 'input' : 'output'}` };
      devices.forEach((d) => { options[d.name] = d.name; });
      if (action.name && !(action.name in options)) options[action.name] = `${action.name} (offline)`;
      return {
        tokens: [
          h('span', { class: 'macro-sentence-word' }, 'Switch'),
          pillSelect({ output: 'Audio output', input: 'Audio input' }, action.input ? 'input' : 'output',
            (kind) => update((a) => { a.input = kind === 'input'; a.name = ''; }), { 'data-focus-key': `${path}:akind` }),
          h('span', { class: 'macro-sentence-word' }, 'to'),
          pillSelect(options, action.name, (name) => update((a) => { a.name = name; }), { 'data-focus-key': `${path}:device` }),
        ],
      };
    }

    case 'notify':
      return {
        tokens: [
          h('span', { class: 'macro-sentence-word' }, 'Show banner'),
          pillInput(action.title, (v) => update((a) => { a.title = v; }, `${path}:title`), { placeholder: 'Title…', 'data-focus-key': `${path}:title` }),
          pillInput(action.message, (v) => update((a) => { a.message = v; }, `${path}:msg`), { placeholder: 'Subtitle (optional)…', 'data-focus-key': `${path}:msg` }),
        ],
      };

    case 'mouseClick':
      return {
        tokens: [
          pillSelect({ 1: 'Single', 2: 'Double', 3: 'Triple' }, String(action.count), (c) => update((a) => { a.count = Number(c); }), { 'data-focus-key': `${path}:count` }),
          pillSelect({ left: 'Left click', right: 'Right click', middle: 'Middle click' }, action.button, (b) => update((a) => { a.button = b; }), { 'data-focus-key': `${path}:button` }),
        ],
      };

    case 'mouseScroll':
      return {
        tokens: [
          h('span', { class: 'macro-sentence-word' }, 'Scroll'),
          h('span', { class: 'macro-sentence-unit' }, 'Y'),
          pillNumber(action.y, (v) => update((a) => { a.y = v; }, `${path}:y`), { step: 1, 'data-focus-key': `${path}:y` }),
          h('span', { class: 'macro-sentence-unit' }, 'X'),
          pillNumber(action.x, (v) => update((a) => { a.x = v; }, `${path}:x`), { step: 1, 'data-focus-key': `${path}:x` }),
        ],
      };

    case 'mouseMove':
      return {
        tokens: [
          pillSelect({ rel: 'Move pointer by', abs: 'Move pointer to' }, action.relative ? 'rel' : 'abs', (m) => update((a) => { a.relative = m === 'rel'; }), { 'data-focus-key': `${path}:rel` }),
          h('span', { class: 'macro-sentence-unit' }, 'X'),
          pillNumber(action.x, (v) => update((a) => { a.x = v; }, `${path}:x`), { 'data-focus-key': `${path}:x` }),
          h('span', { class: 'macro-sentence-unit' }, 'Y'),
          pillNumber(action.y, (v) => update((a) => { a.y = v; }, `${path}:y`), { 'data-focus-key': `${path}:y` }),
        ],
      };

    case 'open':
      return {
        tokens: [
          h('span', { class: 'macro-sentence-word' }, 'Open URL / Path'),
          pillInput(action.target, (v) => update((a) => { a.target = v; }, `${path}:target`), { placeholder: 'https://… or /Users/…', 'data-focus-key': `${path}:target`, class: 'macro-pill-wide' }),
        ],
      };

    case 'http':
      return {
        tokens: [
          pillSelect({ GET: 'GET', POST: 'POST', PUT: 'PUT', PATCH: 'PATCH', DELETE: 'DELETE' }, action.method, (m) => update((a) => { a.method = m; }), { 'data-focus-key': `${path}:method` }),
          pillInput(action.url, (v) => update((a) => { a.url = v; }, `${path}:url`), { placeholder: 'http://homeassistant.local:8123/api/…', 'data-focus-key': `${path}:url`, class: 'macro-pill-wide' }),
        ],
        details: [
          field('Headers (one per line)', h('textarea', {
            class: 'macro-input macro-textarea', rows: 2, spellcheck: false, 'data-focus-key': `${path}:headers`, placeholder: 'Authorization: Bearer …',
            oninput: (e) => update((a) => {
              a.headers = e.target.value.split('\n').map((line) => line.split(/:(.*)/s)).filter(([name]) => name?.trim())
                .map(([name, value]) => ({ name: name.trim(), value: (value || '').trim() }));
            }, `${path}:headers`),
          }, (action.headers || []).map((hd) => `${hd.name}: ${hd.value}`).join('\n'))),
          ['POST', 'PUT', 'PATCH'].includes(action.method) ? field('Body', h('textarea', {
            class: 'macro-input macro-textarea macro-code', rows: 3, spellcheck: false, 'data-focus-key': `${path}:body`, placeholder: '{"entity_id": "light.desk"}',
            oninput: (e) => update((a) => { a.body = e.target.value; }, `${path}:body`),
          }, action.body || '')) : null,
        ],
      };

    case 'shell':
      return {
        tokens: [
          h('span', { class: 'macro-sentence-word' }, 'Run'),
          pillSelect(SHELLS[plat] || SHELLS.macos, action.shell, (s) => update((a) => { a.shell = s; }), { 'data-focus-key': `${path}:shell` }),
          pillInput(action.command, (v) => update((a) => { a.command = v; }, `${path}:cmd`), { placeholder: plat === 'windows' ? 'Start-Process notepad' : 'open -a Calculator', 'data-focus-key': `${path}:cmd`, class: 'macro-pill-wide macro-code' }),
        ],
        details: [
          field('Script / Multi-line command', h('textarea', {
            class: 'macro-input macro-textarea macro-code', rows: 3, spellcheck: false, 'data-focus-key': `${path}:cmdarea`,
            oninput: (e) => update((a) => { a.command = e.target.value; }, `${path}:cmdarea`),
          }, action.command || '')),
        ],
      };

    case 'appleScript':
      return {
        tokens: [
          h('span', { class: 'macro-sentence-word' }, 'Run AppleScript'),
          pillInput(action.script, (v) => update((a) => { a.script = v; }, `${path}:script`), { placeholder: 'tell application "Finder" to activate', 'data-focus-key': `${path}:script`, class: 'macro-pill-wide macro-code' }),
        ],
        details: [
          field('Script', h('textarea', {
            class: 'macro-input macro-textarea macro-code', rows: 4, spellcheck: false, 'data-focus-key': `${path}:scriptarea`,
            oninput: (e) => update((a) => { a.script = e.target.value; }, `${path}:scriptarea`),
          }, action.script || '')),
        ],
      };

    case 'appleShortcut': {
      const names = loadList('shortcuts', api.shortcuts);
      const picker = Array.isArray(names) && names.length
        ? pillSelect(Object.fromEntries([['', 'Choose Shortcut…'], ...(names.includes(action.name) || !action.name ? [] : [[action.name, `${action.name} (not found)`]]), ...names.map((n) => [n, n])]),
          action.name, (name) => update((a) => { a.name = name; }), { 'data-focus-key': `${path}:name` })
        : pillInput(action.name, (v) => update((a) => { a.name = v; }, `${path}:name`), { placeholder: names === 'loading' ? 'Loading shortcuts…' : 'Shortcut name…', 'data-focus-key': `${path}:name` });
      return {
        tokens: [
          h('span', { class: 'macro-sentence-word' }, 'Run Shortcut'),
          picker,
          action.input ? h('span', { class: 'macro-sentence-unit' }, `with "${action.input}"`) : null,
        ],
        details: [
          field('Input (optional)', textInput(action.input, (v) => update((a) => { a.input = v; }, `${path}:input`), { placeholder: 'Text handed to the shortcut', 'data-focus-key': `${path}:input` })),
          h('div', { class: 'macro-row' },
            h('button', { class: 'macro-btn subtle small', type: 'button', onclick: () => refreshList('shortcuts') }, icon('undo'), 'Reload shortcuts'),
            h('button', { class: 'macro-btn subtle small', type: 'button', onclick: () => api.test([{ type: 'open', target: 'shortcuts://' }]) }, 'Open Shortcuts app'),
            h('button', { class: 'macro-btn subtle small', type: 'button', onclick: () => api.test([{ type: 'open', target: 'shortcuts://create-shortcut' }]) }, icon('plus'), 'New shortcut')),
        ],
      };
    }

    case 'midi':
      return {
        tokens: [
          h('span', { class: 'macro-sentence-word' }, 'MIDI'),
          pillSelect({ note: 'Note', cc: 'CC', program: 'Program' }, action.kind, (k) => update((a) => { a.kind = k; }), { 'data-focus-key': `${path}:kind` }),
           pillNumber(action.number, (v) => update((a) => { a.number = v; }, `${path}:num`), { min: 0, max: 127, 'data-focus-key': `${path}:num` }),
          action.kind !== 'program' ? h('span', { class: 'macro-sentence-unit' }, 'val') : null,
          action.kind !== 'program' ? pillNumber(action.value, (v) => update((a) => { a.value = v; }, `${path}:val`), { min: 0, max: 127, 'data-focus-key': `${path}:val` }) : null,
          h('span', { class: 'macro-sentence-unit' }, 'ch'),
          pillNumber(action.channel, (v) => update((a) => { a.channel = v; }, `${path}:ch`), { min: 1, max: 16, 'data-focus-key': `${path}:ch` }),
        ],
      };

    case 'delay':
      return {
        tokens: [
          h('span', { class: 'macro-sentence-word' }, 'Wait'),
          pillNumber(action.ms, (v) => update((a) => { a.ms = Math.max(0, Math.round(v)); }, `${path}:ms`), { min: 0, max: 600000, step: 50, 'data-focus-key': `${path}:ms` }),
          h('span', { class: 'macro-sentence-unit' }, 'ms'),
        ],
      };

    case 'layer': {
      const layers = store.config.layers;
      return {
        tokens: [
          pillSelect(LAYER_MODES, action.mode, (m) => update((a) => { a.mode = m; }), { 'data-focus-key': `${path}:mode` }),
          action.mode === 'clear' ? null : h('span', { class: 'macro-sentence-word' }, 'layer'),
          action.mode === 'clear' ? null : (layers.length
            ? pillSelect(Object.fromEntries([['', 'Choose layer…'], ...layers.map((l) => [l, l])]), action.name, (n) => update((a) => { a.name = n; }), { 'data-focus-key': `${path}:name` })
            : pillInput(action.name, (n) => update((a) => { a.name = n; }, `${path}:name`), { placeholder: 'Layer name…', 'data-focus-key': `${path}:name` })),
        ],
      };
    }

    case 'profile':
      return {
        tokens: [
          pillSelect(PROFILE_MODES, action.mode, (m) => update((a) => { a.mode = m; }), { 'data-focus-key': `${path}:mode` }),
          action.mode === 'follow' ? null : h('span', { class: 'macro-sentence-word' }, 'profile'),
          action.mode === 'follow' ? null : pillSelect(
            Object.fromEntries(store.config.profiles.map((p) => [p.id, p.name])), action.id, (id) => update((a) => { a.id = id; }), { 'data-focus-key': `${path}:id` }),
        ],
      };

    case 'stopAll':
      return {
        tokens: [h('span', { class: 'macro-sentence-word' }, 'Stop all running macros & release held keys')],
      };

    case 'toggleMacros':
      return {
        tokens: [h('span', { class: 'macro-sentence-word' }, 'Toggle all macros On / Off')],
      };

    default:
      return {
        tokens: [h('span', { class: 'macro-sentence-word' }, describeAction(action, plat))],
      };
  }
}

// ---------------------------------------------------------------------------
// Apple Shortcuts-style Flow Blocks (Repeat, Toggle, Cycle)
// ---------------------------------------------------------------------------

function buildFlowContainer(action, index, count, locate, path, listKey, grip, removeBtn) {
  const key = `${path}/${index}`;
  const update = (fn, coalesce) => editBinding((b) => fn(locate(b)[index]), coalesce ? { coalesce } : undefined);
  const badge = h('span', { class: 'macro-action-badge', 'data-tone': 'emerald' }, icon('flow'));

  if (action.type === 'repeat') {
    return h('div', { class: 'macro-action macro-flow-card', 'data-flow': 'repeat' },
      h('div', { class: 'macro-action-head' },
        grip, badge,
        h('div', { class: 'macro-sentence' },
          h('span', { class: 'macro-sentence-word' }, 'Repeat'),
          pillNumber(action.count, (v) => update((a) => { a.count = Math.max(1, Math.round(v)); }, `${key}:count`), { min: 1, max: 10000, 'data-focus-key': `${key}:count` }),
          h('span', { class: 'macro-sentence-unit' }, 'times')),
        removeBtn),
      h('div', { class: 'macro-flow-branch' },
        actionList((b) => locate(b)[index].actions, `${key}/actions`, { compact: true })));
  }

  if (action.type === 'toggle') {
    return h('div', { class: 'macro-action macro-flow-card', 'data-flow': 'toggle' },
      h('div', { class: 'macro-action-head' },
        grip, badge,
        h('div', { class: 'macro-sentence' }, h('span', { class: 'macro-sentence-word' }, 'Toggle between two steps')),
        removeBtn),
      h('div', { class: 'macro-flow-branch' },
        h('div', { class: 'macro-flow-label' }, '1st press'),
        actionList((b) => locate(b)[index].a, `${key}/a`, { compact: true })),
      h('div', { class: 'macro-flow-branch' },
        h('div', { class: 'macro-flow-label' }, '2nd press (Otherwise)'),
        actionList((b) => locate(b)[index].b, `${key}/b`, { compact: true })));
  }

  if (action.type === 'cycle') {
    return h('div', { class: 'macro-action macro-flow-card', 'data-flow': 'cycle' },
      h('div', { class: 'macro-action-head' },
        grip, badge,
        h('div', { class: 'macro-sentence' },
          h('span', { class: 'macro-sentence-word' }, `Cycle through ${action.steps.length} steps`),
          h('button', {
            class: 'macro-pill-btn subtle', type: 'button',
            onclick: () => update((a) => { a.steps.push([]); }),
          }, icon('plus'), 'Step')),
        removeBtn),
      ...action.steps.map((_, i) => h('div', { class: 'macro-flow-branch' },
        h('div', { class: 'macro-flow-label' },
          h('span', {}, `Press ${i + 1}`),
          action.steps.length > 1 ? iconButton('trash', `Remove step ${i + 1}`, () => update((a) => { a.steps.splice(i, 1); })) : null),
        actionList((b) => locate(b)[index].steps[i], `${key}/s${i}`, { compact: true }))));
  }

  return null;
}

// ---------------------------------------------------------------------------
// Smart Action Search & Picker Drawer (Actions + Apps + Apple Shortcuts)
// ---------------------------------------------------------------------------

function fillAddMenu(menu, close, onAdd, onRecord) {
  const plat = platform();
  const search = h('input', { class: 'macro-input', type: 'search', placeholder: 'Search actions, apps, or Shortcuts…', 'aria-label': 'Find an action' });
  const list = h('div', { class: 'macro-add-list' });

  // Kick off background load of apps and shortcuts so searching them is instant
  if (!lists.apps) {
    lists.apps = 'loading';
    loadApps().then((a) => { lists.apps = a || []; if (menu.isConnected) draw(); }).catch(() => { lists.apps = []; });
  }
  if (plat === 'macos' && !lists.shortcuts) {
    lists.shortcuts = 'loading';
    api.shortcuts().then((s) => { lists.shortcuts = s || []; if (menu.isConnected) draw(); }).catch(() => { lists.shortcuts = []; });
  }

  const draw = () => {
    const query = search.value.trim().toLowerCase();
    list.replaceChildren();

    // 1. Standard categorized actions
    GROUPS.forEach((group) => {
      const meta = GROUP_META[group] || { icon: 'macro', tone: 'slate' };
      const items = Object.entries(ACTIONS).filter(([type, def]) => def.group === group && actionAvailable(type, plat)
        && (!query || `${def.label} ${def.hint || ''} ${group}`.toLowerCase().includes(query)));
      if (!items.length) return;
      list.append(h('div', { class: 'macro-add-group' }, group));
      items.forEach(([, def]) => list.append(h('button', {
        class: 'macro-add-item', type: 'button', role: 'menuitem',
        onclick: () => { close(); onAdd(def.make()); },
      },
      h('span', { class: 'macro-action-badge small', 'data-tone': meta.tone }, icon(meta.icon)),
      h('div', { class: 'macro-add-item-text' },
        h('span', { class: 'macro-add-item-label' }, def.label),
        def.hint ? h('span', { class: 'macro-add-hint' }, def.hint) : null))));
      if (group === 'Apps & web' && (!query || 'open app in a position snap window layout place'.includes(query))) {
        list.append(h('button', {
          class: 'macro-add-item', type: 'button', role: 'menuitem',
          onclick: () => { close(); onAdd({ ...ACTIONS.launchApp.make(), window: 'leftHalf' }); },
        },
        h('span', { class: 'macro-action-badge small', 'data-tone': meta.tone }, icon('window')),
        h('div', { class: 'macro-add-item-text' },
          h('span', { class: 'macro-add-item-label' }, 'Open app in a position'),
          h('span', { class: 'macro-add-hint' }, 'Opens it, then snaps its window'))));
      }
      if (group === 'Keyboard' && onRecord && (!query || 'record typing sequence'.includes(query))) {
        list.append(h('button', {
          class: 'macro-add-item', type: 'button', role: 'menuitem',
          onclick: () => { close(); onRecord(); },
        },
        h('span', { class: 'macro-action-badge small', 'data-tone': 'blue' }, icon('record')),
        h('div', { class: 'macro-add-item-text' },
          h('span', { class: 'macro-add-item-label' }, 'Record keystroke sequence…'),
          h('span', { class: 'macro-add-hint' }, 'Types and shortcuts with live timing'))));
      }
    });

    // 2. Direct Apple Shortcuts results when searching (or top 5 when browsing on macOS)
    if (plat === 'macos' && Array.isArray(lists.shortcuts) && lists.shortcuts.length) {
      const matchedShortcuts = lists.shortcuts
        .filter((name) => !query || name.toLowerCase().includes(query) || 'shortcut'.includes(query))
        .slice(0, query ? 12 : 4);
      if (matchedShortcuts.length) {
        list.append(h('div', { class: 'macro-add-group' }, 'Your Apple Shortcuts'));
        matchedShortcuts.forEach((name) => list.append(h('button', {
          class: 'macro-add-item', type: 'button', role: 'menuitem',
          onclick: () => { close(); onAdd({ type: 'appleShortcut', name, input: '' }); },
        },
        h('span', { class: 'macro-action-badge small', 'data-tone': 'purple' }, icon('bolt')),
        h('div', { class: 'macro-add-item-text' },
          h('span', { class: 'macro-add-item-label' }, `Run “${name}”`),
          h('span', { class: 'macro-add-hint' }, 'Apple Shortcut')))));
      }
    }

    // 3. Direct App results when typing an app name in search
    if (query && Array.isArray(lists.apps) && lists.apps.length) {
      const matchedApps = lists.apps
        .filter((a) => a.name.toLowerCase().includes(query))
        .slice(0, 5);
      if (matchedApps.length) {
        list.append(h('div', { class: 'macro-add-group' }, 'Quick App Actions'));
        matchedApps.forEach((entry) => {
          const ref = appRef(entry, plat);
          list.append(h('button', {
            class: 'macro-add-item', type: 'button', role: 'menuitem',
            onclick: () => { close(); onAdd({ type: 'launchApp', app: ref }); },
          },
          h('span', { class: 'macro-action-badge small', 'data-tone': 'indigo' }, icon('app')),
          h('div', { class: 'macro-add-item-text' },
            h('span', { class: 'macro-add-item-label' }, `Open ${entry.name}`),
            h('span', { class: 'macro-add-hint' }, 'Launch or bring to front'))));
        });
      }
    }
  };

  search.addEventListener('input', draw);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') list.querySelector('.macro-add-item')?.click();
  });
  menu.append(search, list);
  draw();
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

  const removeBtn = iconButton('trash', 'Remove', () => {
    expanded.delete(key);
    listEdit((list) => { list.splice(index, 1); });
  }, { class: 'macro-icon-btn macro-action-remove' });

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
    const flowNode = buildFlowContainer(action, index, count, locate, path, listKey, grip, removeBtn);
    if (flowNode) return attachDrag(flowNode);
  }

  const def = ACTIONS[action.type];
  const meta = GROUP_META[def?.group] || { icon: 'macro', tone: 'slate' };
  const { tokens, details } = buildActionSentence(action, update, (b) => locate(b)[index], key);
  const hasDetails = Array.isArray(details) && details.some(Boolean);

  const node = attachDrag(h('div', {
    class: `macro-action macro-shortcut-block${open ? ' open' : ''}${unavailable ? ' unavailable' : ''}`,
    'data-action-type': action.type,
  }));

  const head = h('div', { class: 'macro-action-head' },
    grip,
    h('span', { class: 'macro-action-badge', 'data-tone': meta.tone, title: def?.group || '' }, icon(meta.icon)),
    h('div', { class: 'macro-sentence' }, ...tokens),
    unavailable ? h('span', { class: 'macro-chip small warn' }, `Not on ${plat === 'macos' ? 'macOS' : 'Windows'}`) : null,
    hasDetails ? iconButton(open ? 'up' : 'down', open ? 'Hide details' : 'More options', () => {
      if (open) expanded.delete(key); else expanded.add(key);
      emit('ui');
    }, { class: `macro-icon-btn macro-action-expand${open ? ' on' : ''}`, 'data-focus-key': `${key}:head` }) : null,
    removeBtn);

  node.append(head);
  if (open && hasDetails) {
    node.append(h('div', { class: 'macro-action-body' }, ...details));
  }
  return node;
}

// The list at `locate(binding)`
export function actionList(locate, path, { compact = false } = {}) {
  const binding = currentBinding();
  const actions = (binding && locate(binding)) || [];
  const listKey = path;
  const plat = platform();
  const wrap = h('div', { class: `macro-actions${compact ? ' compact' : ''}` });

  const add = (action) => {
    const key = `${path}/${actions.length}`;
    if (action.type === 'window' || action.type === 'launchApp' && action.window) expanded.add(key);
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

  // While it records typing, the button that opened the menu stops it
  const openMenu = (anchor) => {
    if (recorder) { stopRecording(); return; }
    const menu = popover(anchor, (node, close) => fillAddMenu(node, close, add, () => recordTyping(anchor)));
    menu?.querySelector('input')?.focus();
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
    // Nothing yet: Apple Shortcuts-style quick starter tiles + search
    const more = h('button', { class: 'macro-tile more', type: 'button' }, icon('search'), h('span', { class: 'macro-btn-text' }, 'Search actions…'));
    more.addEventListener('click', () => openMenu(more));
    wrap.append(h('div', { class: 'macro-tiles' },
      QUICK.filter((type) => actionAvailable(type, plat)).map((type) => {
        const meta = GROUP_META[ACTIONS[type]?.group] || { icon: 'macro', tone: 'slate' };
        return h('button', {
          class: 'macro-tile', type: 'button', onclick: () => add(ACTIONS[type].make()),
        },
        h('span', { class: 'macro-action-badge small', 'data-tone': meta.tone }, icon(meta.icon)),
        h('span', {}, TILE_LABELS[type] || ACTIONS[type].label));
      }),
      plat === 'macos' ? h('button', {
        class: 'macro-tile', type: 'button', onclick: () => add(ACTIONS.appleShortcut.make()),
      }, h('span', { class: 'macro-action-badge small', 'data-tone': 'purple' }, icon('bolt')), h('span', {}, 'Run Workflow')) : null,
      h('button', {
        class: 'macro-tile', type: 'button', onclick: () => add(ACTIONS.toggle.make()),
      }, h('span', { class: 'macro-action-badge small', 'data-tone': 'emerald' }, icon('flow')), h('span', {}, 'Toggle A / B')),
      more));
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
