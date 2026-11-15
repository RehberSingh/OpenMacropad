// Picks an app: the running ones first, then installed ones (macOS), with
// their icons, or one typed in by bundle ID or program name, so a profile can
// name the app on both systems.
import { appRef } from './catalog.js';
import { field, h, icon, iconButton, textInput } from './dom.js';
import { api, platform } from './store.js';

let apps = null;
let loading = null;
const icons = new Map();
const ICON_CONCURRENCY = 4;

async function loadApps(force = false) {
  if (apps && !force) return apps;
  if (!loading || force) {
    loading = api.apps().then((list) => {
      apps = list;
      list.forEach((app) => { if (app.icon) icons.set(app.path, app.icon); });
      return list;
    }).finally(() => { loading = null; });
  }
  return loading;
}

// Fills in icons a few at a time as the list shows them
function fillIcons(entries) {
  const queue = entries.filter((entry) => !icons.has(entry.app.path) && entry.app.path);
  const next = async () => {
    const entry = queue.shift();
    if (!entry) return;
    const data = await api.icon(entry.app.path).catch(() => null);
    icons.set(entry.app.path, data);
    if (data && entry.img.isConnected) {
      entry.img.src = data;
      entry.img.hidden = false;
    }
    await next();
  };
  for (let i = 0; i < ICON_CONCURRENCY; i++) next();
}

export function iconFor(path) {
  return icons.get(path) || null;
}

function appIcon(src) {
  const img = h('img', { class: 'macro-app-icon', alt: '', src: src || '', hidden: !src });
  return img;
}

// Opens over the editor; onPick gets an AppRef. `frontOption` offers "the
// app in front" first: an AppRef naming no app.
export function openAppPicker({ title = 'Choose an app', onPick, frontOption = false }) {
  const plat = platform();
  const overlay = h('div', { class: 'macro-picker-backdrop' });
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      close();
    }
  };
  const search = h('input', { class: 'macro-input', type: 'search', placeholder: 'Search apps', 'aria-label': 'Search apps' });
  const list = h('div', { class: 'macro-picker-list', role: 'listbox' }, h('p', { class: 'macro-empty' }, 'Finding apps…'));
  const manual = { name: '', mac: '', win: '' };
  const manualForm = h('details', { class: 'macro-picker-manual' },
    h('summary', {}, 'Not listed? Enter it yourself'),
    field('Name', textInput('', (v) => { manual.name = v; }, { placeholder: 'Photoshop' })),
    field('macOS bundle ID', textInput('', (v) => { manual.mac = v.trim(); }, { placeholder: 'com.adobe.Photoshop' }),
      'In Terminal: osascript -e \'id of app "Photoshop"\''),
    field('Windows program', textInput('', (v) => { manual.win = v.trim(); }, { placeholder: 'Photoshop.exe' }),
      'The file name Task Manager shows under Details'),
    h('button', {
      class: 'macro-btn primary', type: 'button',
      onclick: () => {
        if (!manual.mac && !manual.win) return;
        close();
        onPick({ name: manual.name || manual.mac || manual.win, mac: manual.mac, win: manual.win, path: '' });
      },
    }, 'Use this app'));

  const draw = () => {
    if (!apps) return;
    const query = search.value.trim().toLowerCase();
    const shown = apps.filter((entry) => !query || entry.name.toLowerCase().includes(query) || entry.id.toLowerCase().includes(query));
    list.replaceChildren();
    if (frontOption && !query) {
      list.append(h('button', {
        class: 'macro-picker-item', type: 'button', role: 'option',
        onclick: () => { close(); onPick({ name: '', mac: '', win: '', path: '' }); },
      }, icon('app'), h('span', { class: 'macro-picker-name' }, 'The app in front'), h('span', { class: 'macro-picker-id' }, 'whichever it is')));
    }
    if (!shown.length) list.append(h('p', { class: 'macro-empty' }, 'No app matches. Enter it below.'));
    let section = null;
    const visible = [];
    shown.forEach((entry) => {
      const heading = entry.running ? 'Open now' : 'Installed';
      if (heading !== section) {
        section = heading;
        list.append(h('div', { class: 'macro-add-group' }, heading));
      }
      const img = appIcon(icons.get(entry.path) || entry.icon);
      visible.push({ app: entry, img });
      list.append(h('button', {
        class: 'macro-picker-item', type: 'button', role: 'option',
        onclick: () => { close(); onPick(appRef(entry, plat)); },
      }, img, h('span', { class: 'macro-picker-name' }, entry.name), h('span', { class: 'macro-picker-id' }, entry.id)));
    });
    fillIcons(visible.slice(0, 60));
  };
  search.addEventListener('input', draw);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') list.querySelector('.macro-picker-item')?.click();
  });

  const dialog = h('div', { class: 'macro-picker', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'macro-picker-head' }, h('h3', {}, title),
      iconButton('close', 'Close', close)),
    h('div', { class: 'macro-search' }, icon('search'), search),
    list,
    manualForm);
  overlay.append(dialog);
  overlay.addEventListener('pointerdown', (event) => { if (event.target === overlay) close(); });
  document.addEventListener('keydown', onKey, true);
  (document.querySelector('.macro-panel') || document.body).append(overlay);
  search.focus();
  loadApps(true).then(draw).catch(() => {
    list.replaceChildren(h('p', { class: 'macro-empty' }, 'Could not list apps. Enter it below.'));
    manualForm.open = true;
  });
}

export { fillIcons, loadApps };
