// Every action and trigger the macro engine knows (src-tauri/src/macros/
// config.rs), with how the editor names, groups and summarises them.
import { chordLabel, keyLabel } from './keys.js';

export const GROUPS = ['Keyboard', 'Text', 'Media & audio', 'Mouse', 'Apps & web', 'Scripts', 'MIDI', 'Flow', 'Macropad'];

// `only` limits an action to one system; `make` builds a new one
export const ACTIONS = {
  keys: { label: 'Keyboard shortcut', group: 'Keyboard', make: () => ({ type: 'keys', modifiers: [], key: '' }) },
  holdKeys: { label: 'Hold keys while pressed', group: 'Keyboard', make: () => ({ type: 'holdKeys', modifiers: ['shift'], key: '' }) },
  keyDown: { label: 'Key down', group: 'Keyboard', make: () => ({ type: 'keyDown', key: 'Shift' }) },
  keyUp: { label: 'Key up', group: 'Keyboard', make: () => ({ type: 'keyUp', key: 'Shift' }) },
  text: { label: 'Type text', group: 'Text', make: () => ({ type: 'text', text: '', paste: false }) },
  media: { label: 'Media key', group: 'Media & audio', make: () => ({ type: 'media', key: 'playPause' }) },
  volume: { label: 'System volume', group: 'Media & audio', make: () => ({ type: 'volume', mode: 'change', value: 5 }) },
  mic: { label: 'Microphone', group: 'Media & audio', make: () => ({ type: 'mic', mode: 'toggleMute', value: 0 }) },
  appVolume: { label: 'App volume', group: 'Media & audio', only: 'windows', make: () => ({ type: 'appVolume', app: { name: '', mac: '', win: '', path: '' }, mode: 'change', value: 5 }) },
  mouseClick: { label: 'Mouse click', group: 'Mouse', make: () => ({ type: 'mouseClick', button: 'left', count: 1 }) },
  mouseScroll: { label: 'Scroll', group: 'Mouse', make: () => ({ type: 'mouseScroll', x: 0, y: 3 }) },
  mouseMove: { label: 'Move pointer', group: 'Mouse', make: () => ({ type: 'mouseMove', x: 0, y: 0, relative: true }) },
  launchApp: { label: 'Open app', group: 'Apps & web', make: () => ({ type: 'launchApp', app: { name: '', mac: '', win: '', path: '' } }) },
  open: { label: 'Open website, file or folder', group: 'Apps & web', make: () => ({ type: 'open', target: 'https://' }) },
  http: { label: 'Web request', group: 'Apps & web', make: () => ({ type: 'http', method: 'POST', url: 'http://', body: '', headers: [] }) },
  shell: { label: 'Run command', group: 'Scripts', make: () => ({ type: 'shell', command: '', shell: 'default' }) },
  appleScript: { label: 'AppleScript', group: 'Scripts', only: 'macos', make: () => ({ type: 'appleScript', script: 'tell application "Finder" to activate' }) },
  appleShortcut: { label: 'Run a Shortcut', group: 'Scripts', only: 'macos', make: () => ({ type: 'appleShortcut', name: '' }) },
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
  turnCw: 'Turn right',
  turnCcw: 'Turn left',
  pushTurnCw: 'Push + turn right',
  pushTurnCcw: 'Push + turn left',
};

export const TRIGGER_HELP = {
  press: 'The moment it goes down',
  release: 'When it comes back up',
  tap: 'A short press: waits to rule out a hold or double tap',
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
  micVolume: 'Microphone level',
  appVolume: 'App volume (Windows)',
  midiCc: 'MIDI CC',
  zones: 'Zones',
};

function appName(app) {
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
      const what = action.type === 'volume' ? 'Volume' : action.type === 'mic' ? 'Mic' : `${appName(action.app)} volume`;
      if (action.mode === 'set') return `${what} ${action.value}%`;
      if (action.mode === 'change') return `${what} ${action.value >= 0 ? '+' : ''}${action.value}%`;
      return `${what}: ${LEVEL_MODES[action.mode].toLowerCase()}`;
    }
    case 'mouseClick': return `${action.count > 1 ? `${action.count}× ` : ''}${action.button} click`;
    case 'mouseScroll': return `Scroll ${[action.y && `${action.y > 0 ? 'down' : 'up'} ${Math.abs(action.y)}`, action.x && `${action.x > 0 ? 'right' : 'left'} ${Math.abs(action.x)}`].filter(Boolean).join(', ') || '0'}`;
    case 'mouseMove': return action.relative ? `Move pointer ${action.x}, ${action.y}` : `Pointer to ${action.x}, ${action.y}`;
    case 'launchApp': return `Open ${appName(action.app)}`;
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
    if (target === 'appVolume') return `${appName(binding.value.app)} volume`;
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
