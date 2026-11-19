// The Layout Studio: build a module by dragging real parts onto the unified
// PCB, then keep it with the sixteen in the module carousel. It opens over the
// viewer, which pauses while it is up, and shares the viewer's theme, sound,
// motion and keycap settings. The studio's own 3D stage is in stage/.
import { ensureAudioContext } from '../audio/engine.js';
import { playUiClickSound } from '../audio/ui.js';
import { closeAllColorArcs } from '../colors/arc-picker.js';
import { setColorDropdownOpen } from '../colors/dropdown.js';
import { applyStudioTheme, isDarkMode } from '../core/theme.js';
import { triggerHaptic } from '../core/util.js';
import { setHubConnected } from '../hub/connect.js';
import { loadModel } from '../models/carousel.js';
import { addCustomModel, removeCustomModel, updateCustomModel } from '../models/custom.js';
import { customModelId, readCustomModules, restoreCustomModule, storeCustomModule } from '../models/custom-modules.js';
import { state } from '../state.js';
import { showError } from '../ui/loading.js';
import { setSetting, setSettingsOpen, settingsOpen } from '../ui/settings.js';
import {
  clear,
  createLayout,
  drop,
  History,
  isFaderRow,
  placeHint,
  placementReport,
  remove,
  summary,
  TYPES,
  validateDocument,
} from './layout.js';
import { restoreLayout, saveLayout } from './persistence.js';
import { cssSpring } from './spring.js';
import { Studio, TOUCH_REACH } from './stage/studio.js';
import { glyph } from './ui/glyph.js';
import { bindSegmented } from './ui/segmented.js';
import { Toasts } from './ui/toasts.js';

const PREFS_KEY = 'macropad-studio-prefs';
const CLOSE_MS = 360;

let root;
let studio = null;
let history;
let toasts;
let modules = [];
let prefs = {};
let storage = null;
let selected = null;
let trayCarry = false;
let saveTimer = 0;
let closeTimer = 0;
let booted = null;
let modes;
let views;
let menu;
const cursor = { row: 0, col: 0 };
const thumbs = {};

const $ = (selector) => root.querySelector(selector);

function announce(text) {
  const announcer = $('#studio-announcer');
  announcer.textContent = '';
  requestAnimationFrame(() => (announcer.textContent = text));
}

function savePrefs() {
  try {
    storage?.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Preferences are a convenience
  }
}

// The saved module being edited, while it still exists.
function editingModule() {
  return prefs.editing ? readCustomModules().find((m) => m.id === prefs.editing) ?? null : null;
}
function setEditing(id) {
  prefs.editing = id;
  savePrefs();
}

// ------------------------------------------------------------------ document
const countParts = (doc) => doc.rows.reduce((n, r) => n + (isFaderRow(r) ? 1 : r.filter(Boolean).length), 0);

function commit(next, info = {}) {
  const before = history.doc;
  const changed = history.commit(next);
  studio.sync(history.doc, { carried: info.carried });
  if (!changed) return refresh();
  const name = TYPES[info.type]?.short.toLowerCase() ?? 'part';
  if (info.kind === 'remove') toasts.show(`Removed ${name}`, { action: 'Undo', onAction: undo });
  else if (info.kind === 'replace') {
    const lost = countParts(before) - countParts(history.doc) + 1;
    toasts.show(lost > 1 ? `Replaced ${lost} parts` : `Replaced with ${name}`, { action: 'Undo', onAction: undo });
  } else if (info.label) announce(`${info.label} ${name}`);
  changedDoc();
}

function changedDoc() {
  refresh();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 250);
}
function persist() {
  if (!storage) return;
  try {
    saveLayout(storage, history.doc);
  } catch {
    toasts.show('Autosave is unavailable. Use Save layout file to keep your work.');
  }
}
function undo() {
  if (!history.undo()) return;
  studio.sync(history.doc);
  announce('Undone');
  changedDoc();
}
function redo() {
  if (!history.redo()) return;
  studio.sync(history.doc);
  announce('Redone');
  changedDoc();
}
function load(rows, message, title = history.doc.title) {
  history.commit({ ...createLayout(rows), title, appearance: history.doc.appearance });
  studio.sync(history.doc);
  if (message) announce(message);
  changedDoc();
}

// ----------------------------------------------------------------- inspector
function check(id, ok, text) {
  const li = $(id);
  li.classList.toggle('ok', ok);
  li.querySelector('.text').textContent = text;
}

function refresh() {
  const doc = history.doc;
  const info = summary(doc, modules);
  $('#studio-undo').disabled = !history.past.length;
  $('#studio-redo').disabled = !history.future.length;
  $('#studio-clear').disabled = info.total === 0;
  if (document.activeElement !== $('#studio-title')) $('#studio-title').value = doc.title;

  const m = info.module;
  $('#studio-match-title').textContent = m ? m.name : info.total ? 'Custom layout' : 'Empty board';
  $('#studio-match-detail').textContent = m
    ? m.tag.replace(/^MODULE \d+ · /, '').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())
    : info.total
      ? 'A mix of your own'
      : 'Drag a part onto a socket to begin';
  $('#studio-counts').replaceChildren(
    ...Object.entries(info.counts)
      .filter(([, n]) => n)
      .map(([type, n]) => {
        const li = document.createElement('li');
        li.innerHTML = `<b>${n}</b> ${n > 1 ? TYPES[type].plural : TYPES[type].short.toLowerCase()}`;
        return li;
      }),
  );
  check('#studio-check-complete', info.complete, info.complete ? 'Every socket filled' : `${info.empty} empty socket${info.empty === 1 ? '' : 's'}`);
  check(
    '#studio-check-firmware',
    Boolean(m?.firmwarePreset),
    m?.firmwarePreset ? `Firmware preset ${m.firmwarePreset}` : m ? 'Firmware not written yet' : 'Needs a custom firmware config',
  );
  check(
    '#studio-check-enclosure',
    info.total > 0,
    m ? `Faceplate of ${m.name}` : info.total ? 'Faceplate cut for this layout' : 'Blank faceplate',
  );
  root.querySelectorAll('#studio-design-grid .design').forEach((b) => b.classList.toggle('current', Number(b.dataset.number) === m?.number));

  const editing = editingModule();
  $('#studio-brand').textContent = editing ? 'Editing your module' : 'Layout Studio';
  const save = $('#studio-save');
  save.textContent = editing ? 'Save changes' : 'Add to my modules';
  save.disabled = info.total === 0;
  save.title = info.total ? '' : 'Place a part first';
  $('#studio-save-new').hidden = !editing || info.total === 0;
  root.querySelectorAll('#studio-mine-grid .design').forEach((b) => b.classList.toggle('current', b.dataset.id === editing?.id));
}

// ---------------------------------------------------------------- carry tag
function carryTag(carry, slot, type) {
  const tag = $('#studio-carry-tag');
  let text = '';
  let tone = '';
  if (carry === 'remove') [text, tone] = ['Release to remove', 'warn'];
  else if (carry === 'cancel') [text, tone] = ['Release to cancel', ''];
  else if (carry === 'swap') text = 'Swap';
  else if (carry === 'replace')
    [text, tone] = [
      type === 'fader' || isFaderRow(history.doc.rows[slot.row]) ? `Replace row ${slot.row + 1}` : 'Replace',
      'warn',
    ];
  else if (carry === 'taken') [text, tone] = ['Occupied', 'bad'];
  else if (carry === 'invalid') [text, tone] = [placeHint(type), 'bad'];
  tag.dataset.tone = tone;
  if (text) tag.textContent = text;
  tag.classList.toggle('show', Boolean(text));
}

// --------------------------------------------------------------------- tray
const cards = () => [...root.querySelectorAll('.part-card')];
function arm(type) {
  const next = studio.tool === type ? null : type;
  studio.setTool(next);
  cards().forEach((c) => {
    const on = c.dataset.type === next;
    c.setAttribute('aria-pressed', String(on));
    c.dataset.armed = on ? '1' : '';
  });
  if (next) announce(`${TYPES[next].name} selected. Choose a socket.`);
}

function setMode(mode) {
  root.dataset.mode = mode;
  modes.set(mode);
  studio.setMode(mode);
  arm(null);
  announce(mode === 'play' ? 'Play mode. Press keys, turn knobs and slide faders.' : 'Build mode');
}

// ----------------------------------------------------- appearance and parts
function syncTheme() {
  const button = $('#studio-theme');
  button.setAttribute('aria-pressed', String(isDarkMode));
  button.title = isDarkMode ? 'Light theme (D)' : 'Dark theme (D)';
  studio?.theme(isDarkMode);
}
function toggleTheme() {
  triggerHaptic(6);
  playUiClickSound('toggle', !isDarkMode);
  applyStudioTheme(!isDarkMode, true);
  syncTheme();
}
function syncSound() {
  $('#studio-sound').setAttribute('aria-pressed', String(state.soundEnabled));
}
function toggleSound() {
  setSetting('soundEnabled', !state.soundEnabled);
  if (state.soundEnabled) ensureAudioContext();
  syncSound();
}
function refreshThumbs() {
  if (!studio?.assets) return;
  const key = `${studio.caps}:${studio.owl}`;
  thumbs[key] ??= studio.thumbnails(undefined, studio.caps, studio.owl);
  cards().forEach((c) => (c.querySelector('img').src = thumbs[key][c.dataset.type]));
}
function setCaps(on) {
  prefs.caps = on;
  savePrefs();
  $('#studio-caps').setAttribute('aria-pressed', String(on));
  studio.setCaps(on);
  refreshThumbs();
}
// The base and faceplate. The studio opens without them, so the PCB is the
// work surface; C puts them on, and saving a module always does.
function setCase(on, options) {
  $('#studio-case').setAttribute('aria-pressed', String(on));
  return studio.setCase(on, options);
}
function syncOwl() {
  if (!studio) return;
  studio.setOwl(state.owlKeycaps);
  refreshThumbs();
}

// -------------------------------------------------------------------- files
function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const fileName = (suffix) => `${(history.doc.title || 'layout').replace(/[^\w-]+/g, '-').toLowerCase()}${suffix}.json`;

// ------------------------------------------------------------ your modules
function moduleName(doc) {
  if (doc.title && doc.title !== createLayout().title) return doc.title;
  const taken = new Set(readCustomModules().map((m) => m.name));
  let n = readCustomModules().length + 1;
  while (taken.has(`My module ${n}`)) n++;
  return `My module ${n}`;
}

// Keep the layout as a module in the carousel: the base and faceplate go on,
// then the carousel shows it.
let saving = false;
async function saveModule(asNew = false) {
  const doc = history.doc;
  if (!countParts(doc) || saving) return;
  const editing = asNew ? null : editingModule();
  let module;
  try {
    module = storeCustomModule({ id: editing?.id, name: moduleName(doc), rows: doc.rows });
  } catch {
    toasts.show("This browser won't keep modules. Use Save layout file instead.", { tone: 'bad' });
    return;
  }
  if (doc.title !== module.name) {
    history.commit({ ...doc, title: module.name });
    changedDoc();
  }
  const id = editing ? updateCustomModel(module) : addCustomModel(module);
  setEditing(module.id);
  triggerHaptic(8);
  saving = true;
  studio.cancel();
  arm(null);
  try {
    await setCase(true);
  } finally {
    saving = false;
  }
  closeStudio({ show: id });
}

function deleteModule(module) {
  removeCustomModel(customModelId(module));
  if (prefs.editing === module.id) setEditing(null);
  buildMine();
  refresh();
  toasts.show(`Deleted “${module.name}”`, {
    action: 'Undo',
    onAction: () => {
      restoreCustomModule(module);
      addCustomModel(module);
      buildMine();
      refresh();
    },
  });
}

// ------------------------------------------------------------------ designs
function designButton(rows, name, detail) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'design';
  b.innerHTML = `${glyph(rows)}<span class="design-name"></span><span class="design-detail"></span>`;
  b.querySelector('.design-name').textContent = name;
  b.querySelector('.design-detail').textContent = detail;
  return b;
}
function buildDesigns() {
  $('#studio-design-grid').replaceChildren(
    ...modules.map((m) => {
      const b = designButton(m.rows, m.name, m.detail);
      b.dataset.number = m.number;
      b.addEventListener('click', () => {
        load(m.rows, `Loaded ${m.name}`);
        closeDesigns();
      });
      return b;
    }),
  );
}
function buildMine() {
  const mine = readCustomModules();
  $('#studio-mine').hidden = !mine.length;
  $('#studio-mine-grid').replaceChildren(
    ...mine.map((module) => {
      const cell = document.createElement('div');
      cell.className = 'design-cell';
      const b = designButton(module.rows, module.name, 'Your module');
      b.dataset.id = module.id;
      b.addEventListener('click', () => {
        setEditing(module.id);
        load(module.rows, `Editing ${module.name}`, module.name);
        closeDesigns();
      });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'design-delete';
      del.setAttribute('aria-label', `Delete ${module.name}`);
      del.title = 'Delete';
      del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg>';
      del.addEventListener('click', () => deleteModule(module));
      cell.append(b, del);
      return cell;
    }),
  );
}
function openDesigns() {
  buildMine();
  refresh();
  menu.hidden = false;
  requestAnimationFrame(() => menu.classList.add('open'));
  $('#studio-designs').setAttribute('aria-expanded', 'true');
  menu.querySelector('.design.current, .design')?.focus({ preventScroll: true });
}
function closeDesigns() {
  if (menu.hidden) return;
  menu.classList.remove('open');
  $('#studio-designs').setAttribute('aria-expanded', 'false');
  setTimeout(() => !menu.classList.contains('open') && (menu.hidden = true), 260);
}

// ----------------------------------------------------------------- keyboard
function boardKey(e) {
  const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  if (moves[e.key]) {
    e.preventDefault();
    const [dr, dc] = moves[e.key];
    cursor.row = Math.max(0, Math.min(3, cursor.row + dr));
    cursor.col = Math.max(0, Math.min(3, cursor.col + dc));
    studio.moveCursor({ ...cursor });
    const t = isFaderRow(history.doc.rows[cursor.row]) ? 'fader' : history.doc.rows[cursor.row][cursor.col];
    announce(`Row ${cursor.row + 1}, socket ${cursor.col + 1}: ${t ? TYPES[t].name : 'empty'}`);
    return;
  }
  if (root.dataset.mode === 'play') {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      studio.pressKey(cursor, true);
    }
    return;
  }
  if (/^[1-4]$/.test(e.key)) return arm(['key', 'encoder', 'pot', 'fader'][e.key - 1]);
  if (e.key === 'Enter' && studio.tool) {
    e.preventDefault();
    studio.placeNew(studio.tool, { ...cursor });
    return;
  }
  if (e.key === ' ' || (e.key === 'Enter' && studio.drag?.keyboard)) {
    e.preventDefault();
    if (studio.drag?.keyboard) studio.putDown();
    else if (studio.carry({ ...cursor })) announce('Picked up. Move with the arrow keys, Space to put down.');
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    const slot = selected ?? cursor;
    const next = remove(history.doc, slot.row, slot.col);
    if (JSON.stringify(next.rows) === JSON.stringify(history.doc.rows)) return;
    commit(next, { kind: 'remove', type: isFaderRow(history.doc.rows[slot.row]) ? 'fader' : history.doc.rows[slot.row][slot.col] });
  }
}

function onKeyDown(e) {
  if (!state.studioOpen || settingsOpen || !studio?.assets) return;
  const viewport = $('#studio-viewport');
  const typing = e.target.closest?.('input, textarea, select');
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z' && !typing) {
    e.preventDefault();
    return e.shiftKey ? redo() : undo();
  }
  if (mod && e.key.toLowerCase() === 'y' && !typing) {
    e.preventDefault();
    return redo();
  }
  if (typing || mod || e.altKey) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (!menu.hidden) return closeDesigns();
    if (studio.drag || studio.tool) {
      studio.cancel();
      arm(null);
      return;
    }
    return closeStudio();
  }
  const k = e.key.toLowerCase();
  const shortcut = { b: () => setMode('build'), p: () => setMode('play'), d: toggleTheme, m: toggleSound, c: () => setCase(!studio.caseOn), k: () => setCaps(!(prefs.caps ?? false)), r: () => studio.view('hero') }[k];
  if (shortcut && state.singleKeyShortcuts) {
    e.preventDefault();
    return shortcut();
  }
  if (e.target !== viewport) {
    if (/^[1-4]$/.test(e.key) && root.dataset.mode === 'build') arm(['key', 'encoder', 'pot', 'fader'][e.key - 1]);
    return;
  }
  boardKey(e);
}

// --------------------------------------------------------------------- open
async function boot() {
  studio = new Studio($('#studio-viewport'), {
    drop: (type, row, col, from) => drop(history.doc, type, row, col, from),
    commit: (next, info) => commit(next, info),
    carrying(type, active) {
      root.classList.toggle('carrying', active);
      cards().forEach((c) => c.classList.toggle('lifted', active && c.dataset.type === type && !c.dataset.armed));
      if (active) closeDesigns();
      trayCarry = active;
    },
    carryState: (carry, slot, type) => carryTag(carry, slot, type),
    refused(type, slot, v) {
      announce(v === 'invalid' ? placeHint(type) : v === 'taken' ? 'That socket is taken.' : "That can't go there.");
    },
    select(slot) {
      selected = slot;
    },
    played(slot, type, value) {
      if (type === 'key') announce(value ? `Key ${slot.row * 4 + slot.col + 1} down` : '');
    },
    viewChanged: (view) => views.set(view),
    graphics(ok) {
      $('#studio-graphics').hidden = ok;
    },
  });
  syncTheme();
  const viewport = $('#studio-viewport');
  viewport.addEventListener('focus', () => studio.setFocus(true));
  viewport.addEventListener('blur', () => studio.setFocus(false));
  try {
    await studio.load();
    modules = studio.assets.modules;
    buildDesigns();
    buildMine();
    studio.setOwl(state.owlKeycaps);
    studio.snapAway = state.thanosSnapDisconnect;
    setCaps(prefs.caps ?? false);
    setCase(false, { instant: true });
    studio.sync(history.doc, { intro: true });
    refresh();
    root.classList.add('ready');
    $('#studio-loading').classList.add('done');
  } catch (error) {
    console.error(error);
    booted = null;
    $('#studio-loading').classList.add('failed');
    $('#studio-loading .loading-label').textContent = "The 3D components couldn't be loaded.";
    const retry = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Try again' });
    retry.addEventListener('click', () => location.reload());
    $('#studio-loading').append(retry);
  }
}

// Opens the studio over the viewer. `module` (a custom module's MODELS entry)
// loads that module to change it.
export async function openStudio({ module = null } = {}) {
  if (state.studioOpen) return;
  if (state.hubConnected) setHubConnected(false);
  closeAllColorArcs();
  setColorDropdownOpen(false);
  clearTimeout(closeTimer);
  state.studioOpen = true;
  window.dispatchEvent(new Event('macropad:studio-change'));
  root.hidden = false;
  requestAnimationFrame(() => document.body.classList.add('studio-open'));
  playUiClickSound('drawer', true);
  syncSound();
  booted ??= boot();
  studio?.setRunning(true);
  syncTheme();
  await booted;
  if (studio?.assets) setCase(false, { instant: true });
  if (module) {
    const saved = readCustomModules().find((m) => m.id === module.customId);
    if (saved) {
      setEditing(saved.id);
      load(saved.rows, `Editing ${saved.name}`, saved.name);
    }
  }
  refresh();
  $('#studio-viewport').focus({ preventScroll: true });
}

// Back to the viewer, optionally showing a module (by MODELS id) there.
export function closeStudio({ show = null } = {}) {
  if (!state.studioOpen) return;
  studio?.cancel();
  if (studio?.assets) arm(null);
  closeDesigns();
  carryTag(null);
  state.studioOpen = false;
  window.dispatchEvent(new Event('macropad:studio-change'));
  document.body.classList.remove('studio-open');
  playUiClickSound('drawer', false);
  closeTimer = setTimeout(() => {
    root.hidden = true;
    studio?.setRunning(false);
  }, CLOSE_MS);
  document.getElementById('studio-toggle')?.focus({ preventScroll: true });
  if (show) loadModel(show, 1).catch((error) => showError(error));
}

// Runs once from main.js
export function setupStudio() {
  root = document.getElementById('studio');
  if (!root) return;
  menu = $('#studio-design-menu');
  try {
    storage = window.localStorage;
    storage.setItem('macropad-studio-probe', '1');
    storage.removeItem('macropad-studio-probe');
  } catch {
    storage = null;
  }
  try {
    prefs = JSON.parse(storage?.getItem(PREFS_KEY) ?? '{}') || {};
  } catch {
    prefs = {};
  }
  const restored = storage ? restoreLayout(storage) : { document: null, warning: null };
  history = new History(restored.document ?? createLayout());
  toasts = new Toasts($('#studio-toasts'));
  if (restored.warning) toasts.show(restored.warning);

  // Interface springs share the 3D scene's physics.
  for (const [name, d, b] of [['spring', 0.38, 0], ['spring-snappy', 0.26, 0], ['spring-soft', 0.5, 0.08]]) {
    const s = cssSpring(d, b);
    root.style.setProperty(`--${name}`, s.easing);
    root.style.setProperty(`--${name}-duration`, `${s.duration}ms`);
  }

  // Tray
  for (const card of cards()) {
    card.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !studio?.assets) return;
      ensureAudioContext();
      studio.beginTray(card.dataset.type, e);
    });
    card.addEventListener('click', () => {
      if (trayCarry || root.classList.contains('carrying') || !studio?.assets) return;
      arm(card.dataset.type);
    });
  }
  window.addEventListener('pointerup', () => setTimeout(() => (trayCarry = false), 0));

  // The carry tag sits beside a cursor, or above the carried part on touch,
  // clear of the hand.
  window.addEventListener('pointermove', (e) => {
    if (!state.studioOpen) return;
    $('#studio-carry-tag').style.translate =
      e.pointerType === 'touch'
        ? `calc(${e.clientX}px - 50%) calc(${e.clientY - TOUCH_REACH - 96}px - 100%)`
        : `${e.clientX + 18}px ${e.clientY + 20}px`;
  });

  // Top bar
  modes = bindSegmented($('.topbar .segmented'), 'mode', (mode) => setMode(mode));
  views = bindSegmented($('.views .segmented'), 'view', (view) => studio?.view(view));
  $('#studio-close').addEventListener('click', () => closeStudio());
  $('#studio-theme').addEventListener('click', toggleTheme);
  $('#studio-sound').addEventListener('click', () => {
    triggerHaptic(5);
    toggleSound();
    playUiClickSound('toggle', state.soundEnabled);
  });
  $('#studio-settings').addEventListener('click', () => {
    triggerHaptic(5);
    playUiClickSound('drawer', true);
    setSettingsOpen(true);
  });
  $('#studio-case').addEventListener('click', () => studio?.assets && setCase(!studio.caseOn));
  $('#studio-caps').addEventListener('click', () => studio?.assets && setCaps(!(prefs.caps ?? false)));
  $('#studio-title').addEventListener('change', (e) => {
    const title = e.target.value.trim().slice(0, 100) || createLayout().title;
    history.commit({ ...history.doc, title });
    changedDoc();
  });
  $('#studio-title').addEventListener('keydown', (e) => e.key === 'Enter' && e.target.blur());

  // Inspector
  $('#studio-save').addEventListener('click', () => saveModule());
  $('#studio-save-new').addEventListener('click', () => saveModule(true));
  $('#studio-designs').addEventListener('click', () => (menu.hidden ? openDesigns() : closeDesigns()));
  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && e.target !== $('#studio-designs')) closeDesigns();
  });

  // Dock
  $('#studio-undo').addEventListener('click', undo);
  $('#studio-redo').addEventListener('click', redo);
  $('#studio-clear').addEventListener('click', () => {
    if (!history.commit(clear(history.doc))) return;
    studio.sync(history.doc);
    toasts.show('Cleared the board', { action: 'Undo', onAction: undo });
    changedDoc();
  });
  $('#studio-save-file').addEventListener('click', () => download(fileName(''), history.doc));
  $('#studio-report').addEventListener('click', () => download(fileName('-placement'), placementReport(history.doc, modules)));
  $('#studio-open').addEventListener('click', () => $('#studio-file').click());
  $('#studio-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const doc = validateDocument(JSON.parse(await file.text()));
      history.commit(doc);
      studio.sync(history.doc);
      toasts.show(`Opened “${doc.title}”`, { action: 'Undo', onAction: undo });
      changedDoc();
    } catch (error) {
      toasts.show(error instanceof SyntaxError ? "That file isn't a layout." : error.message, { tone: 'bad' });
    }
  });

  // Keyboard
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', (e) => {
    if (!state.studioOpen || !studio) return;
    if (e.target === $('#studio-viewport') && root.dataset.mode === 'play' && (e.key === ' ' || e.key === 'Enter')) studio.pressKey(cursor, false);
  });

  // Settings that reach into the studio
  window.addEventListener('macropad:setting-change', (e) => {
    if (e.detail === 'owlKeycaps') syncOwl();
    if (e.detail === 'soundEnabled') syncSound();
    // Parts taken off the board go as a module unplugged from the hub does
    if (e.detail === 'thanosSnapDisconnect' && studio) studio.snapAway = state.thanosSnapDisconnect;
  });
  window.addEventListener('macropad:theme-change', syncTheme);

  document.getElementById('studio-toggle')?.addEventListener('click', () => {
    triggerHaptic(5);
    openStudio();
  });

  // Development and test hook
  if (import.meta.env.DEV) window.__studio = { get studio() { return studio; }, get doc() { return history.doc; } };
}
