// The pop-up a control shows (popup.html, a window of its own): Rust sends
// each message through `hud_watch` and shows and hides the window; this only
// draws the latest message.
import { Channel, invoke } from '@tauri-apps/api/core';
import './popup.css';

const svg = (body) => `<svg viewBox="0 0 24 24">${body}</svg>`;
const SPEAKER = '<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/>';

function volumeIcon(level, muted) {
  if (muted || level === 0) return svg(`${SPEAKER}<path d="m16 9.5 5 5M21 9.5l-5 5"/>`);
  const waves = [
    '<path d="M15.5 9.8a3 3 0 0 1 0 4.4"/>',
    '<path d="M17.8 7.6a6.2 6.2 0 0 1 0 8.8"/>',
    '<path d="M20 5.4a9.3 9.3 0 0 1 0 13.2"/>',
  ];
  const count = level < 0.34 ? 1 : level < 0.67 ? 2 : 3;
  return svg(SPEAKER + waves.slice(0, count).join(''));
}

function micIcon(muted) {
  const mic = '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>';
  return svg(muted ? `${mic}<path d="M4 4l16 16"/>` : mic);
}

function brightnessIcon(level) {
  const rays = level < 0.5
    ? '<path d="M12 4v1.5M12 18.5V20M4 12h1.5M18.5 12H20"/>'
    : '<path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>';
  return svg(`<circle cx="12" cy="12" r="4"/>${rays}`);
}

const ICONS = {
  output: svg(`${SPEAKER}<path d="M15.5 9.8a3 3 0 0 1 0 4.4M17.8 7.6a6.2 6.2 0 0 1 0 8.8"/>`),
  window: svg('<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M3 8.5h18M12 8.5v11"/>'),
  app: svg('<rect x="4" y="4" width="16" height="16" rx="4.5"/>'),
  system: svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16v4"/>'),
  playPause: svg('<path d="M4 6v12l8-6zM15 6v12M19.5 6v12"/>'),
  next: svg('<path d="M4 6v12l7.5-6zM11.5 6v12l7.5-6zM20 6v12"/>'),
  previous: svg('<path d="M20 6v12l-7.5-6zM12.5 6v12L5 12zM4 6v12"/>'),
  stop: svg('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  layer: svg('<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>'),
  profile: svg('<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>'),
  macro: svg('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 8h2v2H8zM14 8h2v2h-2zM8 14h2v2H8zM14 14h2v2h-2z"/>'),
  message: svg('<path d="M4 5h16v11H9l-5 4z"/>'),
  clipboard: svg('<path d="M9 4h6v3H9zM8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><path d="m9 14 2 2 4-4"/>'),
  shortcut: svg('<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M12 12 4 7.5M12 12l8-4.5M12 12v9"/>'),
  awake: svg('<path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5c0 1.5 1 1.5 1 3M11.5 3.5c0 1.5 1 1.5 1 3"/>'),
  darkMode: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17z" fill="currentColor"/>'),
};

const ui = {};
let last = '';

function iconFor(message) {
  switch (message.icon) {
    case 'volume': return volumeIcon(message.level ?? 1, message.muted);
    case 'mic': return micIcon(message.muted);
    case 'brightness': return brightnessIcon(message.level ?? 1);
    default: return ICONS[message.icon] || ICONS.macro;
  }
}

function render(message) {
  const level = typeof message.level === 'number';
  // A new kind of message animates in; a level moving does not
  const key = `${message.icon}|${message.title}|${level}`;
  ui.popup.classList.toggle('changed', key !== last);
  if (key !== last) {
    void ui.popup.offsetWidth;
    last = key;
  }
  ui.popup.classList.toggle('message', !level);
  ui.popup.classList.toggle('muted', Boolean(message.muted));
  ui.icon.classList.toggle('image', Boolean(message.image));
  if (message.image) {
    if (ui.icon.firstElementChild?.tagName !== 'IMG' || ui.icon.firstElementChild.src !== message.image) {
      const img = document.createElement('img');
      img.alt = '';
      img.src = message.image;
      // A volume pop-up for an app shows its icon: muted reads in the bar
      ui.icon.replaceChildren(img);
    }
  } else {
    ui.icon.innerHTML = iconFor(message);
  }
  ui.title.textContent = message.title;
  ui.detail.textContent = message.detail || '';
  ui.detail.hidden = !message.detail;
  if (level) ui.fill.style.width = `${Math.round(message.level * 100)}%`;
  // A pot or fader out of step: where it sits, apart from the level
  const marker = typeof message.marker === 'number';
  ui.marker.hidden = !marker;
  ui.popup.classList.toggle('waiting', marker);
  if (marker) ui.marker.style.left = `${(message.marker * 100).toFixed(1)}%`;
}

async function setup() {
  ui.popup = document.getElementById('popup');
  ui.icon = document.getElementById('popup-icon');
  ui.title = document.getElementById('popup-title');
  ui.detail = document.getElementById('popup-detail');
  ui.fill = document.getElementById('popup-fill');
  ui.marker = document.getElementById('popup-marker');
  const channel = new Channel();
  channel.onmessage = render;
  await invoke('hud_watch', { channel });
}

setup();
