// The macro setup as the editor holds it, saved to the Rust side shortly after
// each change, with undo and redo. Notices from the engine (a macro fired,
// one failed, layers changed) and the system status come in here too.
import { Channel, invoke } from '@tauri-apps/api/core';
import { tidyTriggers } from './catalog.js';
import { syncDemoMacros } from './demo.js';

export const DEFAULT_PROFILE = 'default';
const SAVE_DELAY_MS = 250;
const HISTORY_MAX = 80;
const LOG_MAX = 40;

export const store = {
  config: null,
  status: { platform: 'macos', trusted: true, frontmost: null, enabled: true, layers: [], locked: null, midiPorts: [], autostart: false },
  // The last app in front that was not this one
  lastApp: null,
  // What the editor shows
  profileId: DEFAULT_PROFILE,
  layer: '',
  // { addr, control, kind, label, moduleName } or null
  selection: null,
  // 'controls' or 'mixer'
  view: 'controls',
  log: [],
  saveError: null,
};

const listeners = new Set();
const noticeListeners = new Set();
const undoStack = [];
const redoStack = [];
let saveTimer = null;
let ownBundle = null;

export function onStoreChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function onNotice(listener) {
  noticeListeners.add(listener);
  return () => noticeListeners.delete(listener);
}

export function emit(reason = 'change') {
  listeners.forEach((listener) => listener(reason));
}

export function platform() {
  return store.status.platform;
}

// A fresh id for profiles
export function newId(prefix = 'p') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function snapshot() {
  return JSON.stringify(store.config);
}

async function save() {
  saveTimer = null;
  try {
    await invoke('macros_save', { config: store.config });
    store.saveError = null;
  } catch (error) {
    store.saveError = String(error?.message || error);
  }
  emit('saved');
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, SAVE_DELAY_MS);
}

// Every edit goes through here: one undo step each. Edits typed into a field
// pass `coalesce` so a word is one step, not one per letter.
let lastCoalesce = null;
export function mutate(fn, { coalesce = null } = {}) {
  if (!store.config) return;
  if (!coalesce || coalesce !== lastCoalesce) {
    undoStack.push(snapshot());
    if (undoStack.length > HISTORY_MAX) undoStack.shift();
    redoStack.length = 0;
  }
  lastCoalesce = coalesce;
  fn(store.config);
  scheduleSave();
  emit();
}

function restore(from, to) {
  if (!from.length) return;
  to.push(snapshot());
  store.config = JSON.parse(from.pop());
  lastCoalesce = null;
  if (!store.config.profiles.some((p) => p.id === store.profileId)) store.profileId = DEFAULT_PROFILE;
  scheduleSave();
  emit();
}

export const undo = () => restore(undoStack, redoStack);
export const redo = () => restore(redoStack, undoStack);
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;

export function replaceConfig(config) {
  mutate((current) => {
    Object.keys(current).forEach((key) => delete current[key]);
    Object.assign(current, config);
    if (!current.profiles?.some((p) => p.id === DEFAULT_PROFILE)) {
      current.profiles = [{ id: DEFAULT_PROFILE, name: 'Default', apps: [], titleContains: '', enabled: true, bindings: [] }, ...(current.profiles || [])];
    }
  });
}

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

// The default profile reads as "All apps" in the editor
export function profileName(p) {
  return p?.id === DEFAULT_PROFILE ? 'All apps' : p?.name || '';
}

export function profile(id = store.profileId) {
  return store.config?.profiles.find((p) => p.id === id) || null;
}

export function findBinding(profileId, addr, control, layer = store.layer) {
  return profile(profileId)?.bindings.find((b) => b.addr === addr && b.control === control && (b.layer || '') === layer) || null;
}

// The binding this control has in the shown profile, or the default
// profile's one that it falls back to
export function effectiveBinding(addr, control) {
  const own = findBinding(store.profileId, addr, control);
  if (own) return { binding: own, inherited: false };
  if (store.profileId !== DEFAULT_PROFILE) {
    const fallback = findBinding(DEFAULT_PROFILE, addr, control);
    if (fallback) return { binding: fallback, inherited: true };
  }
  return { binding: null, inherited: false };
}

export function newBinding(addr, control, kind) {
  const binding = {
    addr, control, layer: store.layer, kind, name: '',
    triggers: [], holdMs: 400, doubleTapMs: 250, acceleration: kind === 'encoder', value: null, invert: false,
  };
  if (kind === 'key') binding.triggers.push({ on: 'press', actions: [], overlap: 'queue', repeat: null, with: null });
  if (kind === 'encoder') {
    binding.triggers.push({ on: 'turnCw', actions: [], overlap: 'queue', repeat: null, with: null });
    binding.triggers.push({ on: 'turnCcw', actions: [], overlap: 'queue', repeat: null, with: null });
  }
  if (kind === 'pot' || kind === 'fader') binding.value = { type: 'volume' };
  return binding;
}

// The selected control's binding in the shown profile, made on first edit
export function editBinding(fn, options) {
  const sel = store.selection;
  if (!sel) return;
  mutate(() => {
    const p = profile();
    let binding = p.bindings.find((b) => b.addr === sel.addr && b.control === sel.control && (b.layer || '') === store.layer);
    if (!binding) {
      binding = newBinding(sel.addr, sel.control, sel.kind);
      p.bindings.push(binding);
    }
    fn(binding, p);
    // Changed, a marketplace pack's macro is the user's: removing the pack keeps it
    delete binding.pack;
    if (binding.kind === 'key' || binding.kind === 'encoder') tidyTriggers(binding);
  }, options);
}

export function profileForApp(app) {
  if (!app || !store.config) return null;
  const key = platform() === 'macos' ? 'mac' : 'win';
  return store.config.profiles.find((p) => p.id !== DEFAULT_PROFILE && p.apps.some((a) => a[key] && a[key].toLowerCase() === app.id.toLowerCase())) || null;
}

// ---------------------------------------------------------------------------
// Engine link
// ---------------------------------------------------------------------------

function pushLog(entry) {
  store.log.unshift({ ...entry, at: Date.now() });
  if (store.log.length > LOG_MAX) store.log.length = LOG_MAX;
}

export async function refreshStatus() {
  try {
    const status = await invoke('macros_status');
    store.status = status;
    const front = status.frontmost;
    // While the editor is in front it is this app; keep the one before it
    if (front && front.id && front.id !== ownBundle && !/openmacropad/i.test(front.name)) store.lastApp = front;
    emit('status');
  } catch {
    // The status is only shown; the next poll tries again
  }
}

export async function setupStore() {
  store.config = await invoke('macros_load');
  ownBundle = 'dev.openmacropad.viewer';
  const channel = new Channel();
  channel.onmessage = (notice) => {
    if (notice.kind === 'state') {
      Object.assign(store.status, { enabled: notice.enabled, layers: notice.layers, locked: notice.locked });
      if (store.config && store.config.enabled !== notice.enabled) store.config.enabled = notice.enabled;
      emit('status');
    } else {
      pushLog(notice);
      emit('log');
    }
    noticeListeners.forEach((listener) => listener(notice));
  };
  await invoke('macros_watch', { channel });
  await refreshStatus();
  // The demo macros come in on first run (and when a newer set ships) without
  // an undo step: undoing the user's first edit should not take them out
  if (syncDemoMacros(store.config, { platform: platform(), newId })) await save();
  emit();
}

export const api = {
  apps: () => invoke('macros_apps'),
  icon: (path) => invoke('macros_icon', { path }),
  requestAccess: () => invoke('macros_request_access'),
  test: (actions, delayMs = 0) => invoke('macros_test', { actions, delayMs }),
  stopAll: () => invoke('macros_stop_all'),
  setEnabled: (enabled) => invoke('macros_set_enabled', { enabled }),
  setLayers: (layers, locked) => invoke('macros_set_layers', { layers, locked }),
  setAutostart: (enabled) => invoke('macros_set_autostart', { enabled }),
  mixer: () => invoke('macros_mixer'),
  mixerSet: (target, { volume = null, muted = null } = {}) => invoke('macros_mixer_set', { target, volume, muted }),
  shortcuts: () => invoke('macros_shortcuts'),
  hudPreview: (settings) => invoke('hud_preview', { settings }),
  packs: () => invoke('macros_packs'),
  pack: (origin, file) => invoke('macros_pack', { origin, file }),
  importPack: (text) => invoke('macros_pack_import', { text }),
  forgetPack: (id) => invoke('macros_pack_forget', { id }),
};
