// Every action and trigger the macro engine knows (src-tauri/src/macros/
// config.rs), with how the editor names, groups and summarises them.
import { chordLabel, keyLabel } from './keys.js';

export const GROUPS = ['Keyboard', 'Text', 'Media & audio', 'Windows & display', 'Apps & web', 'System', 'Mouse', 'Shortcuts & scripts', 'MIDI', 'Flow', 'Macropad'];

export const GROUP_META = {
  'Keyboard': { icon: 'keyboard' },
  'Text': { icon: 'text' },
  'Media & audio': { icon: 'sound' },
  'Windows & display': { icon: 'window' },
  'Apps & web': { icon: 'app' },
  'System': { icon: 'system' },
  'Mouse': { icon: 'mouse' },
  'Shortcuts & scripts': { icon: 'bolt' },
  'MIDI': { icon: 'midi' },
  'Flow': { icon: 'flow' },
  'Macropad': { icon: 'macro' },
};

const NO_APP = () => ({ name: '', mac: '', win: '', path: '' });

// `only` limits an action to one system; `make` builds a new one; `hint`
// says in a few words what it is for, in the add menu
export const ACTIONS = {
  keys: { label: 'Keyboard shortcut', group: 'Keyboard', make: () => ({ type: 'keys', modifiers: [], key: '' }) },
  holdKeys: { label: 'Hold keys while pressed', group: 'Keyboard', make: () => ({ type: 'holdKeys', modifiers: ['shift'], key: '' }) },
  keyDown: { label: 'Key down', group: 'Keyboard', make: () => ({ type: 'keyDown', key: 'Shift' }) },
  keyUp: { label: 'Key up', group: 'Keyboard', make: () => ({ type: 'keyUp', key: 'Shift' }) },
  text: { label: 'Type text', group: 'Text', make: () => ({ type: 'text', text: '', paste: false }) },
  clipboard: { label: 'Copy to clipboard', group: 'Text', hint: 'Puts text on the clipboard', make: () => ({ type: 'clipboard', text: '' }) },
  media: { label: 'Media key', group: 'Media & audio', make: () => ({ type: 'media', key: 'playPause' }) },
  volume: { label: 'System volume', group: 'Media & audio', make: () => ({ type: 'volume', mode: 'change', value: 5 }) },
  appVolume: { label: 'App volume', group: 'Media & audio', hint: 'One app louder, quieter or muted', make: () => ({ type: 'appVolume', app: NO_APP(), mode: 'change', value: 5 }) },
  mic: { label: 'Microphone', group: 'Media & audio', make: () => ({ type: 'mic', mode: 'toggleMute', value: 0 }) },
  audioDevice: { label: 'Switch audio device', group: 'Media & audio', hint: 'Speakers, headphones, mic', make: () => ({ type: 'audioDevice', input: false, name: '' }) },
  window: { label: 'Move window', group: 'Windows & display', hint: 'Halves, thirds, other display', make: () => ({ type: 'window', op: 'leftHalf', frame: null }) },
  brightness: { label: 'Display brightness', group: 'Windows & display', make: () => ({ type: 'brightness', mode: 'change', value: 10 }) },
  launchApp: { label: 'Open app', group: 'Apps & web', hint: 'Optionally in a window position', make: () => ({ type: 'launchApp', app: NO_APP(), window: null, frame: null }) },
  app: { label: 'Quit, hide or show an app', group: 'Apps & web', make: () => ({ type: 'app', op: 'toggle', app: NO_APP() }) },
  open: { label: 'Open website, file or folder', group: 'Apps & web', make: () => ({ type: 'open', target: 'https://' }) },
  http: { label: 'Web request', group: 'Apps & web', hint: 'Home Assistant, webhooks', make: () => ({ type: 'http', method: 'POST', url: 'http://', body: '', headers: [] }) },
  system: { label: 'System', group: 'System', hint: 'Lock, sleep, screenshot, dark mode…', make: () => ({ type: 'system', op: 'lockScreen' }) },
  notify: { label: 'Show a message', group: 'System', hint: 'In the pop-up', make: () => ({ type: 'notify', title: '', message: '' }) },
  mouseClick: { label: 'Mouse click', group: 'Mouse', make: () => ({ type: 'mouseClick', button: 'left', count: 1 }) },
  mouseScroll: { label: 'Scroll', group: 'Mouse', make: () => ({ type: 'mouseScroll', x: 0, y: 3 }) },
  mouseMove: { label: 'Move pointer', group: 'Mouse', make: () => ({ type: 'mouseMove', x: 0, y: 0, relative: true }) },
  appleShortcut: { label: 'Run a Shortcut', group: 'Shortcuts & scripts', only: 'macos', hint: 'From the Shortcuts app', make: () => ({ type: 'appleShortcut', name: '', input: '' }) },
  appleScript: { label: 'AppleScript', group: 'Shortcuts & scripts', only: 'macos', make: () => ({ type: 'appleScript', script: 'tell application "Finder" to activate' }) },
  shell: { label: 'Run command', group: 'Shortcuts & scripts', make: () => ({ type: 'shell', command: '', shell: 'default' }) },
  midi: { label: 'Send MIDI', group: 'MIDI', make: () => ({ type: 'midi', kind: 'cc', channel: 1, number: 1, value: 127 }) },
  delay: { label: 'Wait', group: 'Flow', make: () => ({ type: 'delay', ms: 100 }) },
  repeat: { label: 'Repeat', group: 'Flow', make: () => ({ type: 'repeat', count: 2, actions: [] }) },
  toggle: { label: 'Toggle between two', group: 'Flow', make: () => ({ type: 'toggle', a: [], b: [] }) },
  cycle: { label: 'Cycle through steps', group: 'Flow', make: () => ({ type: 'cycle', steps: [[], []] }) },
  stopAll: { label: 'Stop all macros', group: 'Flow', make: () => ({ type: 'stopAll' }) },
  layer: { label: 'Layer', group: 'Macropad', make: () => ({ type: 'layer', mode: 'hold', name: '' }) },
  profile: { label: 'Lock profile', group: 'Macropad', make: () => ({ type: 'profile', mode: 'toggle', id: 'default' }) },
  toggleMacros: { label: 'Turn macros on/off', group: 'Macropad', make: () => ({ type: 'toggleMacros' }) },
};

const level = (type, value, extra = {}) => ({ type, mode: 'change', value, ...extra });
const mute = (type, extra = {}) => ({ type, mode: 'toggleMute', value: 0, ...extra });

// One click makes an encoder a dial for something: both turns, and the push
// where it means something. [label, (app) => [right, left, push]]
export const DIALS = {
  volume: ['Volume', () => [[level('volume', 3)], [level('volume', -3)], [mute('volume')]]],
  appVolume: ['App volume', (app) => [[level('appVolume', 3, { app })], [level('appVolume', -3, { app })], [mute('appVolume', { app })]]],
  brightness: ['Brightness', () => [[level('brightness', 6)], [level('brightness', -6)], null]],
  mic: ['Microphone', () => [[level('mic', 5)], [level('mic', -5)], [mute('mic')]]],
  tracks: ['Tracks', () => [[{ type: 'media', key: 'next' }], [{ type: 'media', key: 'previous' }], [{ type: 'media', key: 'playPause' }]]],
  scroll: ['Scroll', () => [[{ type: 'mouseScroll', x: 0, y: 2 }], [{ type: 'mouseScroll', x: 0, y: -2 }], null]],
  zoom: ['Zoom', () => [[{ type: 'keys', modifiers: ['primary'], key: '=' }], [{ type: 'keys', modifiers: ['primary'], key: '-' }], [{ type: 'keys', modifiers: ['primary'], key: '0' }]]],
  undo: ['Undo history', () => [[{ type: 'keys', modifiers: ['primary', 'shift'], key: 'z' }], [{ type: 'keys', modifiers: ['primary'], key: 'z' }], null]],
};

// The two triggers a dial fills: plain turns, or turns while pushed in
export const TURNS = ['turnCw', 'turnCcw'];
export const PUSH_TURNS = ['pushTurnCw', 'pushTurnCcw'];

// Detects which DIALS preset an encoder's turns (or push turns) match, if any
export function detectDial(binding, pair = TURNS) {
  if (!binding || binding.kind !== 'encoder') return null;
  const cw = binding.triggers?.find((t) => t.on === pair[0] && !t.with)?.actions?.[0];
  const ccw = binding.triggers?.find((t) => t.on === pair[1] && !t.with)?.actions?.[0];
  if (!cw || !ccw) return null;
  if (cw.type === 'volume' && ccw.type === 'volume' && cw.mode === 'change' && ccw.mode === 'change') return { kind: 'volume', label: 'Volume' };
  if (cw.type === 'appVolume' && ccw.type === 'appVolume' && cw.mode === 'change' && ccw.mode === 'change') {
    const name = cw.app?.name || cw.app?.mac || cw.app?.win || 'App in front';
    return { kind: 'appVolume', label: `App volume (${name})`, app: cw.app };
  }
  if (cw.type === 'brightness' && ccw.type === 'brightness') return { kind: 'brightness', label: 'Brightness' };
  if (cw.type === 'mic' && ccw.type === 'mic') return { kind: 'mic', label: 'Microphone' };
  const either = (a, b, x, y) => (a === x && b === y) || (a === y && b === x);
  if (cw.type === 'media' && ccw.type === 'media' && either(cw.key, ccw.key, 'next', 'previous')) return { kind: 'tracks', label: 'Tracks' };
  if (cw.type === 'mouseScroll' && ccw.type === 'mouseScroll') return { kind: 'scroll', label: 'Scroll' };
  if (cw.type === 'keys' && ccw.type === 'keys' && either(cw.key, ccw.key, '=', '-')) return { kind: 'zoom', label: 'Zoom' };
  if (cw.type === 'keys' && cw.key === 'z' && ccw.type === 'keys' && ccw.key === 'z') return { kind: 'undo', label: 'Undo history' };
  return null;
}

// Makes an encoder's turns (or push turns) a dial (DIALS), or, with no
// kind, turns them off. Only the plain turns bring the preset's push.
export function makeDial(binding, kind, app, pair = TURNS) {
  const before = detectDial(binding, pair);
  const [cw, ccw, preset] = kind ? DIALS[kind][1](app) : [[], [], null];
  const push = pair === TURNS ? preset : null;
  const set = (on, actions) => {
    const trigger = binding.triggers.find((t) => t.on === on && !t.with);
    if (trigger) trigger.actions = actions;
    else binding.triggers.push({ on, actions, overlap: 'queue', repeat: null, with: null });
  };
  set(pair[0], cw);
  set(pair[1], ccw);
  if (push) {
    // Over the short press, whether it is a press or (waiting) a tap now
    const press = binding.triggers.find((t) => (t.on === 'press' || t.on === 'tap') && !t.with);
    if (press) press.actions = push;
    else set(binding.triggers.some((t) => PRESS_WAITS_FOR.includes(t.on)) ? 'tap' : 'press', push);
  } else if (before && pair === TURNS) {
    // The last preset's push (a mute, play/pause) means nothing on this one
    const old = DIALS[before.kind][1](before.app)[2];
    const index = binding.triggers.findIndex((t) => (t.on === 'press' || t.on === 'tap') && !t.with);
    if (old && index >= 0 && JSON.stringify(binding.triggers[index].actions) === JSON.stringify(old)) binding.triggers.splice(index, 1);
  }
  if (['volume', 'appVolume', 'brightness', 'mic'].includes(kind) && pair === TURNS) binding.acceleration = true;
}

// What rules out a short press on its own control; while one is set the
// press waits for the release (a tap). A turn while pushed or a combo only
// holds back a press that is not half of a down and up pair, which the
// engine decides (engine.rs `waits`).
export const PRESS_WAITS_FOR = ['hold', 'doubleTap'];

// After an edit: two triggers of one kind become one, the short press waits
// (a tap) only while something in PRESS_WAITS_FOR could still follow, a
// press that waits can't also repeat while held (holding it is something
// else), and a trigger left with nothing to do goes
export function tidyTriggers(binding) {
  if (!Array.isArray(binding.triggers)) return;
  const kind = (t) => (t.on === 'tap' ? 'press' : t.on);
  const kept = [];
  const used = (t) => t.actions?.length || t.repeat;
  binding.triggers.filter(used).forEach((t) => {
    const twin = !t.with && kept.find((k) => !k.with && kind(k) === kind(t));
    if (!twin) { kept.push(t); return; }
    twin.actions = [...(twin.actions || []), ...(t.actions || [])];
    twin.repeat ||= t.repeat;
  });
  const waits = kept.some((t) => !t.with && PRESS_WAITS_FOR.includes(t.on));
  kept.forEach((t) => {
    if (t.with) return;
    if (waits && t.on === 'press') t.on = 'tap';
    if (!waits && t.on === 'tap') t.on = 'press';
    if (t.on === 'tap') t.repeat = null;
  });
  binding.triggers = kept.filter(used);
}

// Window layouts as fractions of the screen [x, y, w, h], for the picker's
// little screens; the rest are listed by name
const T = 1 / 3;
export const WINDOW_LAYOUTS = {
  leftHalf: ['Left half', [0, 0, 0.5, 1]],
  rightHalf: ['Right half', [0.5, 0, 0.5, 1]],
  topHalf: ['Top half', [0, 0, 1, 0.5]],
  bottomHalf: ['Bottom half', [0, 0.5, 1, 0.5]],
  topLeft: ['Top left', [0, 0, 0.5, 0.5]],
  topRight: ['Top right', [0.5, 0, 0.5, 0.5]],
  bottomLeft: ['Bottom left', [0, 0.5, 0.5, 0.5]],
  bottomRight: ['Bottom right', [0.5, 0.5, 0.5, 0.5]],
  leftThird: ['Left third', [0, 0, T, 1]],
  centerThird: ['Center third', [T, 0, T, 1]],
  rightThird: ['Right third', [2 * T, 0, T, 1]],
  leftTwoThirds: ['Left two thirds', [0, 0, 2 * T, 1]],
  rightTwoThirds: ['Right two thirds', [T, 0, 2 * T, 1]],
  maximize: ['Maximize', [0, 0, 1, 1]],
  almostMaximize: ['Almost maximize', [0.05, 0.05, 0.9, 0.9]],
  center: ['Center', [0.25, 0.2, 0.5, 0.6]],
};

export const WINDOW_OTHERS = {
  restore: 'Restore',
  nextDisplay: 'Next display',
  previousDisplay: 'Previous display',
  minimize: 'Minimize',
  fullScreen: 'Full screen',
  close: 'Close window',
  custom: 'Custom…',
};

// Where an app just opened can go: the layouts, and these
export const OPEN_POSITIONS = { nextDisplay: 'Next display', fullScreen: 'Full screen', custom: 'Custom…' };

export const APP_OPS = { toggle: 'Show, or hide when in front', quit: 'Quit', hide: 'Hide', hideOthers: 'Hide all others' };

// System actions, with the names each system gives them
export function systemOps(platform) {
  const win = platform === 'windows';
  return {
    lockScreen: 'Lock screen',
    sleep: 'Sleep',
    displaySleep: 'Turn display off',
    screenSaver: 'Screen saver',
    showDesktop: 'Show desktop',
    missionControl: win ? 'Task view' : 'Mission Control',
    darkMode: 'Dark mode on/off',
    keepAwake: 'Keep awake on/off',
    screenshotArea: 'Screenshot of an area',
    screenshotWindow: 'Screenshot of a window',
    screenshotScreen: 'Screenshot of the screen',
    screenshotTools: win ? 'Snipping Tool' : 'Screenshot toolbar',
    emptyTrash: win ? 'Empty Recycle Bin' : 'Empty Trash',
  };
}

export function actionAvailable(type, platform) {
  const only = ACTIONS[type]?.only;
  return !only || only === platform;
}

export const MEDIA_KEYS = {
  playPause: 'Play/Pause', next: 'Next track', previous: 'Previous track', stop: 'Stop',
  volumeUp: 'Volume up', volumeDown: 'Volume down', mute: 'Mute',
};

export const LEVEL_MODES = { set: 'Set to', change: 'Change by', mute: 'Mute', unmute: 'Unmute', toggleMute: 'Toggle mute' };

export const LAYER_MODES = { hold: 'Hold (while pressed)', toggle: 'Toggle', set: 'Switch to', clear: 'Back to base' };

export const PROFILE_MODES = { toggle: 'Lock / unlock', lock: 'Lock', follow: 'Follow app in front' };

export const SHELLS = {
  macos: { default: 'zsh', bash: 'bash', powershell: 'PowerShell (pwsh)' },
  windows: { default: 'PowerShell', cmd: 'Command Prompt', bash: 'bash' },
};

export const OVERLAPS = {
  queue: 'Wait for the last run',
  restart: 'Restart it',
  ignore: 'Skip while running',
  parallel: 'Run alongside',
};

// Triggers each kind of control offers, in the order the editor lists them
export const TRIGGERS = {
  key: ['press', 'tap', 'release', 'hold', 'doubleTap'],
  encoder: ['turnCw', 'turnCcw', 'press', 'tap', 'release', 'hold', 'doubleTap', 'pushTurnCw', 'pushTurnCcw'],
};

export const TRIGGER_LABELS = {
  press: 'Press',
  release: 'Release',
  tap: 'Tap',
  hold: 'Hold',
  doubleTap: 'Double tap',
  turnCw: 'Turn clockwise',
  turnCcw: 'Turn anticlockwise',
  pushTurnCw: 'Push + turn clockwise',
  pushTurnCcw: 'Push + turn anticlockwise',
};

export const TRIGGER_HELP = {
  press: 'The moment it goes down',
  release: 'When it comes back up',
  tap: 'A short press, once it is not a hold',
  hold: 'Held past the hold time',
  doubleTap: 'Two quick taps',
  turnCw: 'Each click clockwise',
  turnCcw: 'Each click anticlockwise',
  pushTurnCw: 'Clockwise while pushed in',
  pushTurnCcw: 'Anticlockwise while pushed in',
};

export function triggerLabel(trigger) {
  const base = TRIGGER_LABELS[trigger.on] || trigger.on;
  return trigger.with ? `${base} (combo)` : base;
}

export const VALUE_TARGETS = {
  none: 'Nothing',
  volume: 'System volume',
  appVolume: 'App volume',
  micVolume: 'Microphone level',
  brightness: 'Display brightness',
  midiCc: 'MIDI CC',
  zones: 'Zones',
};

// An app reference that names no app means the one in front
export function isFrontApp(app) {
  return !app?.mac && !app?.win && !app?.name;
}

function appName(app, front = 'the app in front') {
  if (isFrontApp(app) && front) return front;
  return app?.name || app?.mac || app?.win || 'an app';
}

function truncate(text, length = 36) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
}

function listSummary(actions, platform) {
  if (!actions?.length) return 'nothing';
  const first = describeAction(actions[0], platform);
  return actions.length === 1 ? first : `${first} +${actions.length - 1}`;
}

// One line for an action, as the list shows it
export function describeAction(action, platform = 'macos') {
  switch (action.type) {
    case 'keys': return chordLabel(action.modifiers, action.key, platform) || 'No keys yet';
    case 'holdKeys': return `Hold ${chordLabel(action.modifiers, action.key, platform) || '…'}`;
    case 'keyDown': return `${keyLabel(action.key)} down`;
    case 'keyUp': return `${keyLabel(action.key)} up`;
    case 'text': return action.text ? `${action.paste ? 'Paste' : 'Type'} “${truncate(action.text, 28)}”` : 'No text yet';
    case 'media': return MEDIA_KEYS[action.key] || action.key;
    case 'volume':
    case 'mic':
    case 'appVolume': {
      const what = action.type === 'volume' ? 'Volume' : action.type === 'mic' ? 'Mic' : isFrontApp(action.app) ? 'Front app volume' : `${appName(action.app)} volume`;
      if (action.mode === 'set') return `${what} ${action.value}%`;
      if (action.mode === 'change') return `${what} ${action.value >= 0 ? '+' : ''}${action.value}%`;
      return `${what}: ${LEVEL_MODES[action.mode].toLowerCase()}`;
    }
    case 'brightness':
      return action.mode === 'set' ? `Brightness ${action.value}%` : `Brightness ${action.value >= 0 ? '+' : ''}${action.value}%`;
    case 'window': return action.op === 'custom'
      ? 'Window layout'
      : `Window: ${(WINDOW_LAYOUTS[action.op]?.[0] || WINDOW_OTHERS[action.op] || action.op).toLowerCase()}`;
    case 'app': {
      const name = appName(action.app);
      return { toggle: `Show/hide ${name}`, quit: `Quit ${name}`, hide: `Hide ${name}`, hideOthers: `Hide all but ${name}` }[action.op] || name;
    }
    case 'system': return systemOps(platform)[action.op] || action.op;
    case 'audioDevice': return action.name
      ? `${action.input ? 'Input' : 'Output'}: ${truncate(action.name, 28)}`
      : `Next ${action.input ? 'input' : 'output'} device`;
    case 'notify': return action.title || action.message ? `Show “${truncate(action.title || action.message, 28)}”` : 'No message yet';
    case 'clipboard': return action.text ? `Copy “${truncate(action.text, 28)}”` : 'No text yet';
    case 'mouseClick': return `${action.count > 1 ? `${action.count}× ` : ''}${action.button} click`;
    case 'mouseScroll': return `Scroll ${[action.y && `${action.y > 0 ? 'down' : 'up'} ${Math.abs(action.y)}`, action.x && `${action.x > 0 ? 'right' : 'left'} ${Math.abs(action.x)}`].filter(Boolean).join(', ') || '0'}`;
    case 'mouseMove': return action.relative ? `Move pointer ${action.x}, ${action.y}` : `Pointer to ${action.x}, ${action.y}`;
    case 'launchApp': {
      const where = action.window && (action.window === 'custom' ? 'custom position' : WINDOW_LAYOUTS[action.window]?.[0] || WINDOW_OTHERS[action.window]);
      return `Open ${appName(action.app, null)}${where ? ` · ${where.toLowerCase()}` : ''}`;
    }
    case 'open': return `Open ${truncate(action.target.replace(/^https?:\/\//, ''))}`;
    case 'http': return `${action.method} ${truncate(action.url.replace(/^https?:\/\//, ''), 30)}`;
    case 'shell': return action.command ? `$ ${truncate(action.command)}` : 'No command yet';
    case 'appleScript': return `AppleScript: ${truncate(action.script, 28)}`;
    case 'appleShortcut': return action.name ? `Shortcut “${truncate(action.name)}”` : 'No shortcut yet';
    case 'midi': {
      const what = action.kind === 'note' ? `note ${action.number}` : action.kind === 'cc' ? `CC ${action.number} = ${action.value}` : `program ${action.number}`;
      return `MIDI ch ${action.channel} ${what}`;
    }
    case 'delay': return `Wait ${action.ms} ms`;
    case 'repeat': return `Repeat ${action.count}× ${listSummary(action.actions, platform)}`;
    case 'toggle': return `Toggle ${listSummary(action.a, platform)} / ${listSummary(action.b, platform)}`;
    case 'cycle': return `Cycle ${action.steps.length} steps`;
    case 'stopAll': return 'Stop all macros';
    case 'layer': return action.mode === 'clear' ? 'Back to base layer' : `${LAYER_MODES[action.mode].split(' ')[0]} layer ${action.name || '…'}`;
    case 'profile': return action.mode === 'follow' ? 'Follow the app in front' : `${action.mode === 'lock' ? 'Lock' : 'Lock/unlock'} profile`;
    case 'toggleMacros': return 'Macros on/off';
    default: return action.type;
  }
}

// One line for a whole binding, as the overview and markers show it
export function describeBinding(binding, platform = 'macos') {
  if (!binding) return '';
  if (binding.name) return binding.name;
  if (binding.kind === 'pot' || binding.kind === 'fader') {
    const target = binding.value?.type;
    if (!target) return 'Nothing';
    if (target === 'midiCc') return `MIDI CC ${binding.value.cc}`;
    if (target === 'appVolume') return isFrontApp(binding.value.app) ? 'Front app volume' : `${appName(binding.value.app)} volume`;
    if (target === 'zones') return `${binding.value.zones.length} zones`;
    return VALUE_TARGETS[target];
  }
  const triggers = (binding.triggers || []).filter((t) => t.actions?.length);
  if (!triggers.length) return 'Nothing yet';
  const first = triggers[0];
  const text = describeAction(first.actions[0], platform);
  return triggers.length > 1 ? `${text} +${triggers.length - 1}` : text;
}

// Every app picker entry and profile app as one shape
export function appRef(app, platform) {
  return {
    name: app.name || '',
    mac: app.mac ?? (platform === 'macos' ? app.id || '' : ''),
    win: app.win ?? (platform === 'windows' ? app.id || '' : ''),
    path: app.path || '',
  };
}

export function appMatches(ref, app, platform) {
  if (!ref || !app) return false;
  const id = platform === 'macos' ? ref.mac : ref.win;
  return Boolean(id) && id.toLowerCase() === String(app.id || '').toLowerCase();
}
