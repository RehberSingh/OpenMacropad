// The demo macros: a ready-made set for Macropads 1–5 that works in any app,
// on by default and switched in Macro settings. Each Macropad's set is a
// general pack (packs.js) the app carries itself, so turning them off takes
// out exactly what they put in, and a macro the user changed stays theirs.
// Pure: the panel runs these inside `mutate`.
import { installPack, installedPack, newerVersion, uninstallPack } from './packs.js';

// A higher version puts the new set in for everyone who has the demo on
export const DEMO_VERSION = '1.0.0';
export const DEMO_MACROPADS = [1, 2, 3, 4, 5];
export const demoPackId = (macropad) => `demo-macropad-${macropad}`;

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

const keys = (modifiers, key) => ({ type: 'keys', modifiers, key });
const media = (key) => ({ type: 'media', key });
const level = (type, value) => ({ type, mode: 'change', value });
const mute = (type) => ({ type, mode: 'toggleMute', value: 0 });
const window_ = (op) => ({ type: 'window', op, frame: null });
const system = (op) => ({ type: 'system', op });
const FRONT_APP = { name: '', mac: '', win: '', path: '' };
const frontApp = (mode, value = 0) => ({ type: 'appVolume', app: FRONT_APP, mode, value });

const trigger = (on, actions) => ({ on, actions, overlap: 'queue', repeat: null, with: null });

// A key: a short press, plus a hold or double tap ([on, actions] pairs). With
// either of those the press waits for the release (a tap), as the editor
// keeps it (catalog.js tidyTriggers).
function key(control, name, press, ...more) {
  const triggers = [];
  if (press) triggers.push(trigger(more.length ? 'tap' : 'press', press));
  more.forEach(([on, actions]) => triggers.push(trigger(on, actions)));
  return { control, kind: 'key', name, triggers, holdMs: 450, doubleTapMs: 250 };
}

// Only a hold does it, so a stray press can't lock or blank the screen
const holdOnly = (control, name, actions) => ({
  control, kind: 'key', name, triggers: [trigger('hold', actions)], holdMs: 600, doubleTapMs: 250,
});

// An encoder: [right, left], a push, and turns while pushed in
function dial(control, name, [cw, ccw], { push = null, pushTurn = null, acceleration = false } = {}) {
  const triggers = [trigger('turnCw', cw), trigger('turnCcw', ccw)];
  if (pushTurn) triggers.push(trigger('pushTurnCw', pushTurn[0]), trigger('pushTurnCcw', pushTurn[1]));
  if (push) triggers.push(trigger('press', push));
  return { control, kind: 'encoder', name, triggers, acceleration, holdMs: 400, doubleTapMs: 250 };
}

const analog = (control, kind, name, value) => ({ control, kind, name, value, invert: false, takeover: 'pickup' });

// Shortcuts that differ by more than Cmd and Ctrl
function shortcuts(platform) {
  const mac = platform === 'macos';
  return {
    redo: mac ? keys(['primary', 'shift'], 'z') : keys(['ctrl'], 'y'),
    search: mac ? keys(['meta'], 'Space') : keys(['meta'], 's'),
    lastApp: mac ? keys(['meta'], 'Tab') : keys(['alt'], 'Tab'),
    emoji: mac ? keys(['ctrl', 'meta'], 'Space') : keys(['meta'], '.'),
    back: mac ? keys(['meta'], '[') : keys(['alt'], 'ArrowLeft'),
    forward: mac ? keys(['meta'], ']') : keys(['alt'], 'ArrowRight'),
    desktopLeft: mac ? keys(['ctrl'], 'ArrowLeft') : keys(['ctrl', 'meta'], 'ArrowLeft'),
    desktopRight: mac ? keys(['ctrl'], 'ArrowRight') : keys(['ctrl', 'meta'], 'ArrowRight'),
  };
}

// ---------------------------------------------------------------------------
// The sets, control IDs as in resources/packs/README.md
// ---------------------------------------------------------------------------

const SETS = {
  // 16 keys: the grid is the screen. The top-left 2×2 sends the window to
  // that corner; halves, thirds and displays sit around it.
  1: {
    name: 'Window commander',
    summary: 'Snap the window in front to corners, halves and thirds, or send it to another display.',
    bindings: () => [
      key(0, 'Top left', [window_('topLeft')]),
      key(1, 'Top right', [window_('topRight')]),
      key(2, 'Left half', [window_('leftHalf')], ['hold', [window_('leftTwoThirds')]]),
      key(3, 'Right half', [window_('rightHalf')], ['hold', [window_('rightTwoThirds')]]),
      key(4, 'Bottom left', [window_('bottomLeft')]),
      key(5, 'Bottom right', [window_('bottomRight')]),
      key(6, 'Maximize', [window_('maximize')], ['hold', [window_('fullScreen')]]),
      key(7, 'Center', [window_('center')]),
      key(8, 'Left third', [window_('leftThird')]),
      key(9, 'Center third', [window_('centerThird')]),
      key(10, 'Right third', [window_('rightThird')]),
      key(11, 'Restore', [window_('restore')]),
      key(12, 'Previous display', [window_('previousDisplay')]),
      key(13, 'Next display', [window_('nextDisplay')]),
      key(14, 'Minimize', [window_('minimize')]),
      key(15, 'Dark mode', [system('darkMode')]),
    ],
  },
  // 4 encoders over 12 keys: the dials for levels and media, the keys for
  // what every app and the desktop share
  2: {
    name: 'Everyday desk',
    summary: 'Dials for volume, brightness, tracks and zoom; keys for copy, paste, search, desktops and more.',
    bindings: (s) => [
      dial(12, 'Volume', [[level('volume', 3)], [level('volume', -3)]], { push: [mute('volume')], acceleration: true }),
      dial(13, 'Brightness', [[level('brightness', 6)], [level('brightness', -6)]], { acceleration: true }),
      dial(14, 'Tracks', [[media('next')], [media('previous')]], { push: [media('playPause')] }),
      dial(15, 'Zoom', [[keys(['primary'], '=')], [keys(['primary'], '-')]], { push: [keys(['primary'], '0')] }),
      key(0, 'Copy', [keys(['primary'], 'c')]),
      key(1, 'Paste', [keys(['primary'], 'v')]),
      key(2, 'Undo', [keys(['primary'], 'z')], ['hold', [s.redo]]),
      key(3, 'Save', [keys(['primary'], 's')]),
      key(4, 'Search', [s.search]),
      key(5, 'Last app', [s.lastApp]),
      key(6, 'All windows', [system('missionControl')]),
      key(7, 'Emoji', [s.emoji]),
      key(8, 'Desktop ←', [s.desktopLeft]),
      key(9, 'Desktop →', [s.desktopRight]),
      key(10, 'Show desktop', [system('showDesktop')]),
      holdOnly(11, 'Hold to lock', [system('lockScreen')]),
    ],
  },
  // 12 keys over 4 pots: media and calls on the keys, every level on a pot
  3: {
    name: 'Studio & calls',
    summary: 'Pots for volume, the app in front, the mic and brightness; keys for media, calls and screenshots.',
    bindings: () => [
      key(0, 'Play / pause', [media('playPause')]),
      key(1, 'Previous', [media('previous')]),
      key(2, 'Next', [media('next')]),
      key(3, 'Mute sound', [mute('volume')]),
      key(4, 'Mute mic', [mute('mic')]),
      key(5, 'Next speaker', [{ type: 'audioDevice', input: false, name: '' }]),
      key(6, 'Next mic', [{ type: 'audioDevice', input: true, name: '' }]),
      key(7, 'Mute this app', [frontApp('toggleMute')]),
      key(8, 'Screenshot area', [system('screenshotArea')]),
      key(9, 'Screenshot window', [system('screenshotWindow')]),
      key(10, 'Screenshot', [system('screenshotScreen')]),
      key(11, 'Capture & record', [system('screenshotTools')]),
      analog(12, 'pot', 'Volume', { type: 'volume' }),
      analog(13, 'pot', 'This app', { type: 'appVolume', app: FRONT_APP }),
      analog(14, 'pot', 'Mic level', { type: 'micVolume' }),
      analog(15, 'pot', 'Brightness', { type: 'brightness' }),
    ],
  },
  // 4 encoders, 8 keys and a fader: move through pages, tabs, desktops and
  // history; snap windows; the fader is the master volume
  4: {
    name: 'Navigator',
    summary: 'Dials scroll, scrub undo history, flip tabs and desktops; keys go back and forward and snap windows.',
    bindings: (s) => [
      dial(9, 'Scroll', [[{ type: 'mouseScroll', x: 0, y: 3 }], [{ type: 'mouseScroll', x: 0, y: -3 }]],
        { pushTurn: [[{ type: 'mouseScroll', x: 3, y: 0 }], [{ type: 'mouseScroll', x: -3, y: 0 }]] }),
      dial(10, 'Undo history', [[s.redo], [keys(['primary'], 'z')]]),
      dial(11, 'Tabs', [[keys(['ctrl'], 'Tab')], [keys(['ctrl', 'shift'], 'Tab')]], { push: [keys(['primary'], 't')] }),
      dial(12, 'Desktops', [[s.desktopRight], [s.desktopLeft]], { push: [system('missionControl')] }),
      key(0, 'Back', [s.back]),
      key(1, 'Forward', [s.forward]),
      key(2, 'Find', [keys(['primary'], 'f')]),
      key(3, 'Close tab', [keys(['primary'], 'w')]),
      key(4, 'Left half', [window_('leftHalf')]),
      key(5, 'Right half', [window_('rightHalf')]),
      key(6, 'Maximize', [window_('maximize')], ['doubleTap', [window_('restore')]]),
      key(7, 'Next display', [window_('nextDisplay')]),
      analog(8, 'fader', 'Master volume', { type: 'volume' }),
    ],
  },
  // 4 encoders over 3 faders: a mixing desk for the computer
  5: {
    name: 'Mixer',
    summary: 'Faders for master volume, the app in front and brightness; dials for the mic, windows, slides and tracks.',
    bindings: () => [
      analog(0, 'fader', 'Master volume', { type: 'volume' }),
      analog(1, 'fader', 'This app', { type: 'appVolume', app: FRONT_APP }),
      analog(2, 'fader', 'Brightness', { type: 'brightness' }),
      dial(3, 'Mic', [[level('mic', 5)], [level('mic', -5)]], { push: [mute('mic')], acceleration: true }),
      dial(4, 'Window', [[window_('rightHalf')], [window_('leftHalf')]],
        { push: [window_('maximize')], pushTurn: [[window_('nextDisplay')], [window_('previousDisplay')]] }),
      dial(5, 'Slides & seek', [[keys([], 'ArrowRight')], [keys([], 'ArrowLeft')]]),
      dial(6, 'Tracks', [[media('next')], [media('previous')]], { push: [media('playPause')] }),
    ],
  },
};

// Every field a saved binding has (config.rs `Binding`). Marketplace packs
// get these from Rust when they are read; these never go through it, and the
// editor expects them (a pot without `triggers` breaks its Options).
const BINDING_DEFAULTS = {
  layer: '', name: '', triggers: [], holdMs: 400, doubleTapMs: 250,
  acceleration: false, value: null, invert: false, takeover: 'pickup',
};

// The five sets as general packs for this system
export function demoPacks(platform) {
  const s = shortcuts(platform);
  return DEMO_MACROPADS.map((macropad) => ({
    format: 1,
    id: demoPackId(macropad),
    name: SETS[macropad].name,
    version: DEMO_VERSION,
    author: 'OpenMacropad',
    summary: SETS[macropad].summary,
    category: 'General',
    macropad,
    apps: [],
    layers: [],
    bindings: SETS[macropad].bindings(s).map((b) => ({ ...BINDING_DEFAULTS, ...b })),
  }));
}

// Puts the demo macros in or takes them out. Where the user already has a
// macro on a control, theirs stays.
export function setDemoMacros(config, on, { platform, newId }) {
  config.settings.demoMacros = on;
  demoPacks(platform).forEach((pack) => {
    if (on) installPack(config, pack, { replace: false, newId });
    else uninstallPack(config, pack.id);
  });
}

// On load: with the demo on, puts in any Macropad's set that is missing or
// older than this one; a set the user emptied by hand is left as it is.
// Returns whether anything changed.
export function syncDemoMacros(config, { platform, newId }) {
  if (config.settings?.demoMacros === false) return false;
  const due = demoPacks(platform).filter((pack) => {
    const installed = installedPack(config, pack.id);
    return !installed || newerVersion(pack.version, installed.version);
  });
  due.forEach((pack) => installPack(config, pack, { replace: false, newId }));
  return due.length > 0;
}
