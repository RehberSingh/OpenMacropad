// Starter macros for well-known apps: the app on both systems, and shortcuts
// that fill a module's keys in order. "primary" is Cmd on a Mac and Ctrl on
// Windows, so each template works on both.

const keys = (label, modifiers, key) => ({ label, actions: [{ type: 'keys', modifiers, key }] });
const media = (label, key) => ({ label, actions: [{ type: 'media', key }] });

export const TEMPLATES = [
  {
    app: { name: 'Visual Studio Code', mac: 'com.microsoft.VSCode', win: 'Code.exe' },
    keys: [
      keys('Command palette', ['primary', 'shift'], 'p'),
      keys('Quick open', ['primary'], 'p'),
      keys('Toggle sidebar', ['primary'], 'b'),
      keys('Toggle terminal', ['ctrl'], '`'),
      keys('Find in files', ['primary', 'shift'], 'f'),
      keys('Go to definition', [], 'F12'),
      keys('Rename symbol', [], 'F2'),
      keys('Format document', ['alt', 'shift'], 'f'),
      keys('Comment line', ['primary'], '/'),
      keys('Save all', ['primary', 'alt'], 's'),
      keys('Start debugging', [], 'F5'),
      keys('Step over', [], 'F10'),
    ],
  },
  {
    app: { name: 'Adobe Photoshop', mac: 'com.adobe.Photoshop', win: 'Photoshop.exe' },
    keys: [
      keys('Undo', ['primary'], 'z'),
      keys('Redo', ['primary', 'shift'], 'z'),
      keys('Brush', [], 'b'),
      keys('Eraser', [], 'e'),
      keys('Move', [], 'v'),
      keys('Lasso', [], 'l'),
      keys('Smaller brush', [], '['),
      keys('Bigger brush', [], ']'),
      keys('New layer', ['primary', 'shift'], 'n'),
      keys('Merge down', ['primary'], 'e'),
      keys('Free transform', ['primary'], 't'),
      keys('Save', ['primary'], 's'),
    ],
  },
  {
    app: { name: 'Figma', mac: 'com.figma.Desktop', win: 'Figma.exe' },
    keys: [
      keys('Frame', [], 'f'),
      keys('Rectangle', [], 'r'),
      keys('Text', [], 't'),
      keys('Pen', [], 'p'),
      keys('Group', ['primary'], 'g'),
      keys('Ungroup', ['primary', 'shift'], 'g'),
      keys('Auto layout', ['shift'], 'a'),
      keys('Component', ['primary', 'alt'], 'k'),
      keys('Zoom to fit', ['shift'], '1'),
      keys('Undo', ['primary'], 'z'),
      keys('Redo', ['primary', 'shift'], 'z'),
      keys('Duplicate', ['primary'], 'd'),
    ],
  },
  {
    app: { name: 'Zoom', mac: 'us.zoom.xos', win: 'Zoom.exe' },
    keys: [
      keys('Mute / unmute', ['primary', 'shift'], 'a'),
      keys('Video on / off', ['primary', 'shift'], 'v'),
      keys('Share screen', ['primary', 'shift'], 's'),
      keys('Raise hand', ['alt'], 'y'),
      keys('Chat', ['primary', 'shift'], 'h'),
      keys('Leave', ['primary'], 'w'),
    ],
  },
  {
    app: { name: 'Microsoft Teams', mac: 'com.microsoft.teams2', win: 'ms-teams.exe' },
    keys: [
      keys('Mute / unmute', ['primary', 'shift'], 'm'),
      keys('Video on / off', ['primary', 'shift'], 'o'),
      keys('Raise hand', ['primary', 'shift'], 'k'),
      keys('Share screen', ['primary', 'shift'], 'e'),
      keys('Leave call', ['primary', 'shift'], 'h'),
      keys('Search', ['primary'], 'e'),
    ],
  },
  {
    app: { name: 'Spotify', mac: 'com.spotify.client', win: 'Spotify.exe' },
    keys: [
      media('Play / pause', 'playPause'),
      media('Previous', 'previous'),
      media('Next', 'next'),
      keys('Like song', ['alt', 'shift'], 'b'),
      keys('Shuffle', ['primary'], 's'),
      keys('Repeat', ['primary'], 'r'),
      keys('Search', ['primary'], 'k'),
      keys('Volume up', ['primary'], 'ArrowUp'),
    ],
  },
  {
    app: { name: 'Google Chrome', mac: 'com.google.Chrome', win: 'chrome.exe' },
    keys: [
      keys('New tab', ['primary'], 't'),
      keys('Close tab', ['primary'], 'w'),
      keys('Reopen tab', ['primary', 'shift'], 't'),
      keys('Next tab', ['ctrl'], 'Tab'),
      keys('Previous tab', ['ctrl', 'shift'], 'Tab'),
      keys('Reload', ['primary'], 'r'),
      keys('Address bar', ['primary'], 'l'),
      keys('Developer tools', ['primary', 'alt'], 'i'),
    ],
  },
];

export function templateForApp(app, platform) {
  if (!app) return null;
  const key = platform === 'macos' ? 'mac' : 'win';
  const id = String(app[key] || app.id || '').toLowerCase();
  return TEMPLATES.find((template) => template.app[key].toLowerCase() === id) || null;
}

// Bindings for the module's keys, in order, skipping ones that already have one
export function templateBindings(template, keyControls, existing) {
  const taken = new Set(existing.map((b) => `${b.addr}:${b.control}:${b.layer || ''}`));
  const free = keyControls.filter((c) => !taken.has(`${c.addr}:${c.control}:`));
  return template.keys.slice(0, free.length).map((entry, i) => ({
    addr: free[i].addr,
    control: free[i].control,
    layer: '',
    kind: 'key',
    name: entry.label,
    triggers: [{ on: 'press', actions: JSON.parse(JSON.stringify(entry.actions)), overlap: 'queue', repeat: null, with: null }],
    holdMs: 400,
    doubleTapMs: 250,
    acceleration: false,
    value: null,
    invert: false,
  }));
}
