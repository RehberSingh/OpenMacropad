// The Macros panel: in the flash panel's slot, beside the modules. It shows
// the profile and layer being edited, the app in front, and either an
// overview or the editor for the control picked on a module.
import { playUiClickSound } from '../../audio/ui.js';
import { state } from '../../state.js';
import { infoPaneOpen, setFlashPanelViewOffset, setInfoPaneOpen } from '../../ui/info-pane.js';
import { setSettingsOpen, settingsOpen } from '../../ui/settings.js';
import { devices } from '../devices.js';
import { closeFlashMode } from '../flash-mode.js';
import { cancelRecording } from './action-list.js';
import { iconFor, openAppPicker } from './app-picker.js';
import { bindingEditor, keyControlsOf, overview } from './binding-editor.js';
import { TRIGGER_LABELS, describeBinding } from './catalog.js';
import { controlLabel, setMarkersShown, visibleRecords, addressForModelId } from './controls.js';
import { checkbox, field, h, icon, iconButton, preserveFocus, select, textInput } from './dom.js';
import {
  DEFAULT_PROFILE, api, canRedo, canUndo, effectiveBinding, emit, mutate, newId, onStoreChange,
  platform, profile, profileForApp, redo, refreshStatus, replaceConfig, store, undo,
} from './store.js';
import { templateBindings, templateForApp } from './templates.js';

const STATUS_POLL_MS = 1500;

let panel = null;
let toggleBtn = null;
let ui = {};
let open = false;
let poll = null;
let profileSettingsOpen = false;
let addingLayer = false;
let scrollToEditor = false;

export function macrosOpen() {
  return open;
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function appLabel(app) {
  const src = app?.path ? iconFor(app.path) : null;
  return h('span', { class: 'macro-app-label' },
    src ? h('img', { class: 'macro-app-icon', src, alt: '' }) : icon('app'),
    h('span', {}, app?.name || 'No app'));
}

function banners() {
  const status = store.status;
  const list = [];
  if (status.platform === 'macos' && !status.trusted) {
    list.push(h('div', { class: 'macro-banner warn' }, icon('lock'),
      h('div', {}, h('strong', {}, 'Let OpenMacropad press keys'),
        h('p', {}, 'macOS blocks keys and clicks from apps you have not allowed. Turn on OpenMacropad under Privacy & Security > Accessibility.')),
      h('button', { class: 'macro-btn primary', type: 'button', onclick: () => api.requestAccess().then(refreshStatus) }, 'Allow')));
  }
  if (status.frontmost?.blocksInput || store.lastApp?.blocksInput) {
    list.push(h('div', { class: 'macro-banner warn' }, icon('warn'),
      h('div', {}, h('strong', {}, `${(store.lastApp || status.frontmost).name} runs as administrator`),
        h('p', {}, 'Windows drops keys sent to it from normal apps. Run OpenMacropad as administrator to control it.'))));
  }
  if (!status.enabled) {
    list.push(h('div', { class: 'macro-banner' }, icon('stop'),
      h('div', {}, h('strong', {}, 'Macros are off'), h('p', {}, 'Controls only move the model until you turn macros back on.')),
      h('button', { class: 'macro-btn primary', type: 'button', onclick: () => api.setEnabled(true) }, 'Turn on')));
  }
  if (devices.hub.state !== 'running') {
    list.push(h('div', { class: 'macro-banner info' }, icon('macro'),
      h('div', {}, h('strong', {}, 'No hub connected'),
        h('p', {}, 'Set macros up now; they run once the hub is plugged in, even with this window closed.'))));
  }
  if (store.saveError) {
    list.push(h('div', { class: 'macro-banner error' }, icon('warn'), h('div', {}, h('strong', {}, 'Not saved'), h('p', {}, store.saveError))));
  }
  return list;
}

function frontLine() {
  const app = store.lastApp;
  const status = store.status;
  const locked = status.locked ? profile(status.locked) : null;
  if (locked) {
    return h('div', { class: 'macro-front' }, icon('lock'),
      h('span', {}, 'Locked to ', h('strong', {}, locked.name)),
      h('button', { class: 'macro-link', type: 'button', onclick: () => api.setLayers(status.layers, null) }, 'Follow the app in front'));
  }
  if (!app) return h('div', { class: 'macro-front' }, h('span', {}, 'Switch to an app to see which profile it uses.'));
  const own = profileForApp(app);
  return h('div', { class: 'macro-front' },
    h('span', { class: 'macro-front-label' }, 'Last app'),
    appLabel(app),
    h('span', { class: 'macro-front-arrow' }, '→'),
    own
      ? h('button', { class: 'macro-link', type: 'button', onclick: () => { store.profileId = own.id; emit('ui'); } }, own.name)
      : h('span', {}, profile(DEFAULT_PROFILE).name),
    own ? null : h('button', {
      class: 'macro-btn subtle small', type: 'button',
      onclick: () => createProfile({ name: app.name, mac: platform() === 'macos' ? app.id : '', win: platform() === 'windows' ? app.id : '', path: app.path }),
    }, icon('plus'), `Profile for ${app.name}`));
}

function createProfile(app) {
  const existing = profileForApp({ id: platform() === 'macos' ? app.mac : app.win });
  if (existing) {
    store.profileId = existing.id;
    emit('ui');
    return;
  }
  const template = templateForApp(app, platform());
  const ref = template ? { ...template.app, path: app.path || '' } : app;
  const id = newId();
  mutate((config) => {
    config.profiles.push({ id, name: ref.name || app.name, apps: [ref], titleContains: '', enabled: true, bindings: [] });
  });
  store.profileId = id;
  emit('ui');
}

function profileBar() {
  const options = Object.fromEntries(store.config.profiles.map((p) => [p.id, p.id === DEFAULT_PROFILE ? `${p.name} (every app)` : `${p.name}${p.enabled ? '' : ' (off)'}`]));
  return h('div', { class: 'macro-profile-bar' },
    field('Profile', select(options, store.profileId, (id) => { store.profileId = id; profileSettingsOpen = false; emit('ui'); }, { 'data-focus-key': 'profile' })),
    iconButton('gear', 'Profile settings', () => { profileSettingsOpen = !profileSettingsOpen; emit('ui'); }, {
      class: `macro-icon-btn${profileSettingsOpen ? ' on' : ''}`, 'aria-expanded': String(profileSettingsOpen),
    }),
    h('button', {
      class: 'macro-btn subtle', type: 'button',
      onclick: () => openAppPicker({ title: 'New profile for…', onPick: createProfile }),
    }, icon('plus'), 'App profile'));
}

function profileSettings() {
  const p = profile();
  const plat = platform();
  const isDefault = p.id === DEFAULT_PROFILE;
  const edit = (fn, coalesce) => mutate(() => fn(profile()), coalesce ? { coalesce } : undefined);
  const template = p.apps.map((app) => templateForApp(app, plat)).find(Boolean);
  const modules = [...new Set(visibleRecords().map((r) => addressForModelId(r.id)).filter((a) => a !== null))];
  let templateAddr = modules[0];
  return h('div', { class: 'macro-profile-settings' },
    field('Name', textInput(p.name, (name) => edit((x) => { x.name = name; }, 'pname'), { 'data-focus-key': 'pname', maxlength: 40 })),
    isDefault ? h('p', { class: 'macro-note' }, 'Used by every app without a profile of its own, and by any control an app profile leaves empty.') : [
      h('div', { class: 'macro-field-label' }, 'Apps'),
      ...p.apps.map((app, i) => h('div', { class: 'macro-profile-app' },
        appLabel(app),
        textInput(app.mac, (v) => edit((x) => { x.apps[i].mac = v.trim(); }, `mac${i}`), { placeholder: 'macOS bundle ID', 'aria-label': 'macOS bundle ID', 'data-focus-key': `mac${i}` }),
        textInput(app.win, (v) => edit((x) => { x.apps[i].win = v.trim(); }, `win${i}`), { placeholder: 'Windows program (.exe)', 'aria-label': 'Windows program', 'data-focus-key': `win${i}` }),
        iconButton('trash', 'Remove app', () => edit((x) => { x.apps.splice(i, 1); }), { disabled: p.apps.length === 1 }))),
      h('p', { class: 'macro-note' }, `Fill in both to use the profile on ${plat === 'macos' ? 'Windows' : 'a Mac'} too.`),
      h('button', { class: 'macro-btn subtle', type: 'button', onclick: () => openAppPicker({ title: 'Add an app', onPick: (app) => edit((x) => { x.apps.push(app); }) }) }, icon('plus'), 'Add another app'),
      field('Only when the window title contains', textInput(p.titleContains, (v) => edit((x) => { x.titleContains = v; }, 'title'), { placeholder: 'e.g. YouTube (leave empty for any window)', 'data-focus-key': 'title' }),
        'For one site in a browser, or one document. Needs the Accessibility permission on macOS.'),
      checkbox(p.enabled, (on) => edit((x) => { x.enabled = on; }), 'Profile on'),
    ],
    template && modules.length ? h('div', { class: 'macro-template' },
      h('strong', {}, `Starter ${template.app.name} shortcuts`),
      h('p', {}, `Fills a module’s empty keys with ${template.keys.length} common shortcuts.`),
      h('div', { class: 'macro-row' },
        modules.length > 1 ? select(Object.fromEntries(modules.map((a) => [a, controlLabel(a, 0).moduleName])), String(templateAddr), (v) => { templateAddr = Number(v); }) : null,
        h('button', {
          class: 'macro-btn primary', type: 'button',
          onclick: () => mutate(() => {
            const target = profile();
            target.bindings.push(...templateBindings(template, keyControlsOf(templateAddr), target.bindings));
          }),
        }, 'Fill keys'))) : null,
    h('div', { class: 'macro-row macro-profile-tools' },
      h('button', {
        class: 'macro-btn subtle', type: 'button',
        onclick: () => {
          const id = newId();
          mutate((config) => { config.profiles.push({ ...JSON.parse(JSON.stringify(p)), id, name: `${p.name} copy`, apps: isDefault ? [] : p.apps }); });
          store.profileId = id;
          emit('ui');
        },
      }, icon('copy'), 'Duplicate'),
      isDefault ? null : h('button', {
        class: 'macro-btn danger', type: 'button',
        onclick: () => {
          mutate((config) => { config.profiles = config.profiles.filter((x) => x.id !== p.id); });
          store.profileId = DEFAULT_PROFILE;
          profileSettingsOpen = false;
          emit('ui');
        },
      }, icon('trash'), 'Delete profile')));
}

function layerBar() {
  const active = new Set(store.status.layers);
  const chip = (name, label) => h('button', {
    class: `macro-chip${store.layer === name ? ' selected' : ''}${active.has(name) ? ' live' : ''}`, type: 'button',
    'aria-pressed': String(store.layer === name),
    title: active.has(name) ? 'On now' : '',
    onclick: () => { store.layer = name; emit('ui'); },
  }, label);
  const input = addingLayer ? textInput('', () => {}, { placeholder: 'Layer name', class: 'macro-input macro-layer-input', maxlength: 20 }) : null;
  if (input) {
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        const name = input.value.trim();
        addingLayer = false;
        if (name && !store.config.layers.includes(name)) mutate((config) => { config.layers.push(name); });
        if (name) store.layer = name;
        emit('ui');
      } else if (event.key === 'Escape') {
        event.stopPropagation();
        addingLayer = false;
        emit('ui');
      }
    });
    setTimeout(() => input.focus());
  }
  const removable = store.layer && store.config.layers.includes(store.layer);
  return h('div', { class: 'macro-layers', role: 'group', 'aria-label': 'Layer' },
    h('span', { class: 'macro-field-label' }, 'Layer'),
    chip('', 'Base'),
    store.config.layers.map((name) => chip(name, name)),
    input || iconButton('plus', 'Add a layer', () => { addingLayer = true; emit('ui'); }),
    removable ? iconButton('trash', `Delete layer ${store.layer}`, () => {
      const name = store.layer;
      mutate((config) => {
        config.layers = config.layers.filter((l) => l !== name);
        config.profiles.forEach((p) => { p.bindings = p.bindings.filter((b) => (b.layer || '') !== name); });
      });
      store.layer = '';
      emit('ui');
    }) : null,
    store.config.layers.length ? null : h('span', { class: 'macro-note inline' }, 'Layers give controls a second job, like Fn.'));
}

function logView() {
  const plat = platform();
  if (!store.log.length) return h('p', { class: 'macro-empty' }, 'Press a control on the hub to see what it runs.');
  return h('ol', { class: 'macro-log' }, store.log.map((entry) => {
    const { label, moduleName } = entry.addr ? controlLabel(entry.addr, entry.control) : { label: 'Test', moduleName: '' };
    const time = new Date(entry.at).toLocaleTimeString([], { hour12: false });
    const binding = entry.addr ? effectiveBinding(entry.addr, entry.control).binding : null;
    return h('li', { class: entry.kind === 'error' ? 'error' : '' },
      h('span', { class: 'macro-log-time' }, time),
      h('span', { class: 'macro-log-what' }, moduleName ? `${moduleName} · ${label}` : label),
      entry.kind === 'error'
        ? h('span', { class: 'macro-log-detail' }, entry.message)
        : h('span', { class: 'macro-log-detail' }, `${entry.on ? TRIGGER_LABELS[entry.on] : 'Zone'} · ${entry.name || describeBinding(binding, plat)} · ${entry.profile}`));
  }));
}

function exportDialog() {
  const text = h('textarea', { class: 'macro-input macro-textarea macro-code', rows: 12, spellcheck: false }, JSON.stringify(store.config, null, 2));
  const message = h('p', { class: 'macro-note' });
  const overlay = h('div', { class: 'macro-picker-backdrop' });
  const close = () => overlay.remove();
  overlay.append(h('div', { class: 'macro-picker', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Import or export' },
    h('div', { class: 'macro-picker-head' }, h('h3', {}, 'Import or export'), iconButton('close', 'Close', close)),
    h('p', { class: 'macro-note' }, 'Copy this to keep or share your macros. To import, paste a copy over it.'),
    text, message,
    h('div', { class: 'macro-row' },
      h('button', {
        class: 'macro-btn subtle', type: 'button',
        onclick: async () => {
          try { await navigator.clipboard.writeText(text.value); message.textContent = 'Copied.'; } catch { text.select(); message.textContent = 'Press ⌘C / Ctrl+C to copy.'; }
        },
      }, icon('copy'), 'Copy'),
      h('button', {
        class: 'macro-btn primary', type: 'button',
        onclick: () => {
          try {
            const config = JSON.parse(text.value);
            if (!Array.isArray(config.profiles)) throw new Error('No profiles in it');
            replaceConfig(config);
            store.profileId = DEFAULT_PROFILE;
            store.selection = null;
            close();
          } catch (error) {
            message.textContent = `Could not import: ${error.message}`;
          }
        },
      }, 'Import'))));
  panel.append(overlay);
  text.focus();
}

function settingsView() {
  const settings = store.config.settings;
  const status = store.status;
  const plat = platform();
  const edit = (fn) => mutate((config) => fn(config.settings));
  return h('div', { class: 'macro-settings' },
    checkbox(status.enabled, (on) => api.setEnabled(on), 'Macros on'),
    checkbox(settings.closeToTray, (on) => edit((s) => { s.closeToTray = on; }),
      plat === 'macos' ? 'Closing the window keeps macros running in the menu bar' : 'Closing the window keeps macros running in the notification area'),
    checkbox(status.autostart, (on) => api.setAutostart(on).then(refreshStatus), 'Start at login (in the background)'),
    plat === 'macos'
      ? checkbox(settings.midiPassthrough, (on) => edit((s) => { s.midiPassthrough = on; }), 'Send controls without a macro to the “OpenMacropad” MIDI port')
      : field('MIDI output for MIDI actions', select(
        Object.fromEntries([['', 'None'], ...status.midiPorts.map((port) => [port, port])]), settings.midiOutPort,
        (port) => edit((s) => { s.midiOutPort = port; })), 'Windows has no virtual ports; loopMIDI makes one.'),
    h('div', { class: 'macro-row' },
      h('button', { class: 'macro-btn subtle', type: 'button', onclick: exportDialog }, 'Import or export…'),
      h('button', { class: 'macro-btn subtle', type: 'button', onclick: () => api.stopAll() }, icon('stop'), 'Stop running macros')));
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderStatus() {
  if (!ui.banners) return;
  ui.banners.replaceChildren(...banners());
  ui.front.replaceChildren(frontLine());
  ui.enabled.checked = store.status.enabled;
  ui.enabled.closest('.macro-switch').title = store.status.enabled ? 'Macros on' : 'Macros off';
  toggleBtn.classList.toggle('off', !store.status.enabled);
}

function renderLog() {
  if (ui.log) ui.log.replaceChildren(logView());
}

function renderMain() {
  if (!ui.main || !store.config) return;
  if (!store.config.profiles.some((p) => p.id === store.profileId)) store.profileId = 'default';
  preserveFocus(ui.scroll, () => {
    ui.main.replaceChildren(...[
      profileBar(),
      profileSettingsOpen ? profileSettings() : null,
      layerBar(),
      store.selection ? bindingEditor() : overview((selection) => select_(selection)),
    ].filter(Boolean));
    ui.settings.replaceChildren(settingsView());
  });
  if (scrollToEditor && store.selection) {
    ui.main.querySelector('.macro-binding')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  scrollToEditor = false;
  ui.undo.disabled = !canUndo();
  ui.redo.disabled = !canRedo();
}

function render(reason) {
  if (!panel) return;
  if (reason === 'status') { renderStatus(); return; }
  if (reason === 'log') { renderLog(); return; }
  if (reason === 'saved') {
    ui.banners.replaceChildren(...banners());
    return;
  }
  if (!open) return;
  renderStatus();
  renderMain();
  renderLog();
}

function select_(selection) {
  const { label, moduleName } = controlLabel(selection.addr, selection.control);
  store.selection = { ...selection, label, moduleName };
  profileSettingsOpen = false;
  scrollToEditor = true;
  emit('ui');
}

// ---------------------------------------------------------------------------
// Open and close
// ---------------------------------------------------------------------------

export async function openMacros(selection = null) {
  if (!panel) return;
  if (selection) select_(selection);
  if (open) return;
  if (state.flashMode) {
    await closeFlashMode();
    if (state.flashMode) return;
  }
  if (settingsOpen) setSettingsOpen(false);
  if (infoPaneOpen) setInfoPaneOpen(false);
  open = true;
  state.macrosMode = true;
  document.body.classList.add('macros-mode');
  panel.classList.add('open');
  panel.setAttribute('aria-hidden', 'false');
  panel.inert = false;
  toggleBtn.classList.add('active');
  toggleBtn.setAttribute('aria-expanded', 'true');
  setFlashPanelViewOffset(true);
  setMarkersShown(true);
  playUiClickSound('drawer', true);
  render();
  refreshStatus();
  clearInterval(poll);
  poll = setInterval(refreshStatus, STATUS_POLL_MS);
  ui.close.focus({ preventScroll: true });
}

export function closeMacros() {
  if (!open) return;
  cancelRecording();
  open = false;
  state.macrosMode = false;
  clearInterval(poll);
  poll = null;
  document.body.classList.remove('macros-mode');
  panel.classList.remove('open');
  panel.setAttribute('aria-hidden', 'true');
  if (panel.contains(document.activeElement)) toggleBtn.focus({ preventScroll: true });
  panel.inert = true;
  toggleBtn.classList.remove('active');
  toggleBtn.setAttribute('aria-expanded', 'false');
  setFlashPanelViewOffset(false);
  setMarkersShown(false);
  playUiClickSound('drawer', false);
}

// Without the Rust side there is nothing to edit
export function setMacrosAvailable(available) {
  if (toggleBtn) toggleBtn.hidden = !available;
  if (!available) closeMacros();
}

export function selectControl(control) {
  if (!open) return false;
  select_(control);
  return true;
}

function onKey(event) {
  if (!open || event.defaultPrevented || settingsOpen) return;
  if (panel.querySelector('.macro-picker-backdrop, .macro-add-menu')) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && document.activeElement.type !== 'checkbox';
  const mod = platform() === 'macos' ? event.metaKey : event.ctrlKey;
  if (mod && event.key.toLowerCase() === 'z' && !typing) {
    event.preventDefault();
    if (event.shiftKey) redo(); else undo();
    return;
  }
  if (event.key === 'Escape' && !typing) {
    event.preventDefault();
    if (store.selection) { store.selection = null; emit('ui'); } else closeMacros();
  }
}

export function setupMacroPanel(overlay, topControls) {
  toggleBtn = h('button', {
    class: 'top-icon-btn macro-toggle', id: 'macro-toggle', type: 'button', title: 'Macros',
    'aria-label': 'Macros', 'aria-expanded': 'false', 'aria-controls': 'macro-panel',
    onclick: () => (open ? closeMacros() : openMacros()),
  }, icon('macro'));
  topControls.append(toggleBtn);

  ui.enabled = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Macros on', onchange: (e) => api.setEnabled(e.target.checked) });
  ui.undo = iconButton('undo', 'Undo', undo);
  ui.redo = iconButton('redo', 'Redo', redo);
  ui.close = iconButton('close', 'Close (Esc)', closeMacros, { class: 'macro-icon-btn macro-close' });
  ui.banners = h('div', { class: 'macro-banners' });
  ui.front = h('div', {});
  ui.main = h('div', { class: 'macro-main' });
  ui.log = h('div', {});
  ui.settings = h('div', {});
  ui.scroll = h('div', { class: 'macro-scroll' },
    ui.banners, ui.front, ui.main,
    h('details', { class: 'macro-section' }, h('summary', {}, 'Activity'), ui.log),
    h('details', { class: 'macro-section' }, h('summary', {}, 'Macro settings'), ui.settings));
  panel = h('aside', { class: 'macro-panel', id: 'macro-panel', 'aria-label': 'Macros', 'aria-hidden': 'true' },
    h('header', { class: 'macro-header' },
      h('h2', { class: 'macro-title' }, 'Macros'),
      h('label', { class: 'macro-switch' }, ui.enabled, h('span', { class: 'macro-switch-track' })),
      h('div', { class: 'macro-header-tools' }, ui.undo, ui.redo, ui.close)),
    ui.scroll);
  panel.inert = true;
  overlay.append(panel);
  onStoreChange(render);
  document.addEventListener('keydown', onKey);
  // Flash mode takes the same slot
  window.addEventListener('macropad:flash-mode', closeMacros);
}
