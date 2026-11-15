// Key names as the macro engine stores them (src-tauri/src/macros/keys.rs): a
// printable key is the character itself ("a", "1", "/"), the rest are named
// the way the web names them ("Enter", "ArrowUp", "F5"). The recorder reads
// the physical key (event.code), so Shift+1 records "1" with Shift, not "!".

const CODE_CHARS = {
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`',
  IntlBackslash: '§',
};

const NAMED = new Set([
  'Enter', 'Escape', 'Tab', 'Space', 'Backspace', 'Delete', 'Insert', 'Home', 'End',
  'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'CapsLock',
  'PrintScreen', 'Pause', 'ScrollLock', 'NumLock', 'ContextMenu', 'Help',
  'NumpadAdd', 'NumpadSubtract', 'NumpadMultiply', 'NumpadDivide', 'NumpadDecimal',
]);

const MODIFIER_CODES = new Set([
  'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight',
  'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight', 'Fn', 'FnLock',
]);

// Keys the editor lists for picking by hand: ones a keyboard may lack, or that
// the system takes before the app sees them
export const KEY_GROUPS = [
  ['Navigation', ['Enter', 'Escape', 'Tab', 'Space', 'Backspace', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']],
  ['Function', Array.from({ length: 24 }, (_, i) => `F${i + 1}`)],
  ['Media', ['MediaPlayPause', 'MediaTrackNext', 'MediaTrackPrevious', 'AudioVolumeUp', 'AudioVolumeDown', 'AudioVolumeMute']],
  ['Numpad', [...Array.from({ length: 10 }, (_, i) => `Numpad${i}`), 'NumpadAdd', 'NumpadSubtract', 'NumpadMultiply', 'NumpadDivide', 'NumpadDecimal']],
  ['macOS', ['BrightnessUp', 'BrightnessDown', 'MissionControl', 'Launchpad']],
  ['Windows', ['Insert', 'PrintScreen', 'Pause', 'ScrollLock', 'NumLock', 'ContextMenu']],
];

// Keys only one system has (keys.rs maps them only there)
const ONLY = {
  mac: new Set(['BrightnessUp', 'BrightnessDown', 'MissionControl', 'Launchpad']),
  windows: new Set(['Insert', 'PrintScreen', 'Pause', 'ScrollLock', 'NumLock', 'ContextMenu', 'F21', 'F22', 'F23', 'F24']),
};

export function keyAvailable(key, platform) {
  if (platform === 'macos') return !ONLY.windows.has(key);
  if (platform === 'windows') return !ONLY.mac.has(key);
  return true;
}

export function isModifierEvent(event) {
  return MODIFIER_CODES.has(event.code) || ['Shift', 'Control', 'Alt', 'Meta', 'OS'].includes(event.key);
}

// The key name for a keydown, or null for a modifier on its own
export function keyFromEvent(event) {
  if (isModifierEvent(event)) return null;
  const { code } = event;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return code;
  if (/^F\d{1,2}$/.test(code)) return code;
  if (CODE_CHARS[code]) return CODE_CHARS[code];
  if (code === 'Space') return 'Space';
  if (code === 'NumpadEnter') return 'Enter';
  if (NAMED.has(code)) return code;
  if (NAMED.has(event.key)) return event.key;
  // Keys this list does not know: the character they type, if one
  return event.key && [...event.key].length === 1 ? event.key.toLowerCase() : null;
}

// Cmd on a Mac and Ctrl on Windows record as "primary", so a shortcut made on
// one system does the same thing on the other
export function modifiersFromEvent(event, platform) {
  const mac = platform === 'macos';
  const mods = [];
  if (mac ? event.metaKey : event.ctrlKey) mods.push('primary');
  if (mac && event.ctrlKey) mods.push('ctrl');
  if (!mac && event.metaKey) mods.push('meta');
  if (event.altKey) mods.push('alt');
  if (event.shiftKey) mods.push('shift');
  return mods;
}

const MOD_ORDER = ['ctrl', 'alt', 'shift', 'primary', 'meta'];

export function sortModifiers(mods) {
  return [...new Set(mods)].sort((a, b) => MOD_ORDER.indexOf(a) - MOD_ORDER.indexOf(b));
}

export function modifierLabel(mod, platform) {
  const mac = platform === 'macos';
  return {
    primary: mac ? '⌘' : 'Ctrl',
    ctrl: mac ? '⌃' : 'Ctrl',
    alt: mac ? '⌥' : 'Alt',
    shift: mac ? '⇧' : 'Shift',
    meta: mac ? '⌘' : 'Win',
  }[mod] || mod;
}

export function modifierName(mod, platform) {
  const mac = platform === 'macos';
  return {
    primary: mac ? 'Command (Ctrl on Windows)' : 'Ctrl (Command on Mac)',
    ctrl: mac ? 'Control' : 'Ctrl',
    alt: mac ? 'Option' : 'Alt',
    shift: 'Shift',
    meta: mac ? 'Command' : 'Windows key',
  }[mod] || mod;
}

const KEY_LABELS = {
  Enter: '↩', Escape: 'Esc', Tab: '⇥', Space: 'Space', Backspace: '⌫', Delete: '⌦',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', PageUp: 'Page Up',
  PageDown: 'Page Down', CapsLock: 'Caps Lock', MediaPlayPause: 'Play/Pause',
  MediaTrackNext: 'Next track', MediaTrackPrevious: 'Previous track', AudioVolumeUp: 'Volume up',
  AudioVolumeDown: 'Volume down', AudioVolumeMute: 'Mute', BrightnessUp: 'Brightness up',
  BrightnessDown: 'Brightness down', MissionControl: 'Mission Control', PrintScreen: 'Print Screen',
  ContextMenu: 'Menu', NumpadAdd: 'Num +', NumpadSubtract: 'Num −', NumpadMultiply: 'Num ×',
  NumpadDivide: 'Num ÷', NumpadDecimal: 'Num .', ScrollLock: 'Scroll Lock', NumLock: 'Num Lock',
};

export function keyLabel(key) {
  if (!key) return '';
  if (KEY_LABELS[key]) return KEY_LABELS[key];
  if (/^Numpad\d$/.test(key)) return `Num ${key.slice(6)}`;
  return [...key].length === 1 ? key.toUpperCase() : key;
}

// "⌘⇧Z" on a Mac, "Ctrl+Shift+Z" on Windows
export function chordLabel(mods = [], key = '', platform = 'macos') {
  const parts = sortModifiers(mods).map((mod) => modifierLabel(mod, platform));
  if (key) parts.push(keyLabel(key));
  if (!parts.length) return '';
  return platform === 'macos' ? parts.join('') : parts.join('+');
}

// Turns recorded keydowns into actions: runs of plain characters become one
// Text action, everything else a shortcut; pauses longer than MIN_GAP_MS
// between them become delays
export const MIN_GAP_MS = 60;

export function sequenceToActions(events) {
  const actions = [];
  let last = null;
  for (const event of events) {
    const gap = last === null ? 0 : event.time - last;
    last = event.time;
    const plain = event.mods.every((mod) => mod === 'shift') && event.char && [...event.char].length === 1;
    const previous = actions.at(-1);
    if (plain && previous?.type === 'text' && gap < 1000) {
      previous.text += event.char;
      continue;
    }
    if (gap >= MIN_GAP_MS && actions.length) actions.push({ type: 'delay', ms: Math.round(gap / 10) * 10 });
    if (plain) actions.push({ type: 'text', text: event.char, paste: false });
    else actions.push({ type: 'keys', modifiers: sortModifiers(event.mods), key: event.key });
  }
  return actions;
}
