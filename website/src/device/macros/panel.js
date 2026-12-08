// The Macros panel: in the flash panel's slot, beside the modules. It shows
// the profile and layer being edited, the app in front, and either an
// overview or the editor for the control picked on a module.
import { playUiClickSound } from '../../audio/ui.js';
import { state } from '../../state.js';
import { onDebugModeChange } from '../../ui/debug.js';
import { infoPaneOpen, setFlashPanelViewOffset, setInfoPaneOpen } from '../../ui/info-pane.js';
import { setSettingsOpen, settingsOpen } from '../../ui/settings.js';
import { onHubInput } from '../devices.js';
import { closeFlashMode } from '../flash-mode.js';
import { cancelRecording, isRecording } from './action-list.js';
import { iconFor, openAppPicker } from './app-picker.js';
import { bindingEditor, keyControlsOf, overview } from './binding-editor.js';
import { TRIGGER_LABELS, describeBinding } from './catalog.js';
import { controlLabel, setMarkersShown, visibleRecords, addressForModelId } from './controls.js';
import {
  checkbox, deleteButton, field, h, icon, iconButton, preserveFocus, removeWithUndo, select, textInput,
} from './dom.js';
import {
  DEFAULT_PROFILE, api, canRedo, canUndo, effectiveBinding, emit, mutate, newId, onStoreChange,
  platform, profile, profileForApp, profileName, redo, refreshStatus, replaceConfig, store, undo,
} from './store.js';
import { DEMO_MACROPADS, setDemoMacros } from './demo.js';
import { marketplaceBack, marketplaceView, syncMarketplacePane } from './marketplace.js';
import { mixerLearning, mixerTakesPick, mixerView, stopMixer } from './mixer.js';
import { templateBindings, templateForApp } from './templates.js';

const STATUS_POLL_MS = 1500;

let panel = null;
let toggleBtn = null;
let ui = {};
let open = false;
let poll = null;
let profileSettingsOpen = false;
let addingLayer = false;
// The new layer's name while it is typed, and whether its field still needs focus
let layerDraft = '';
let focusLayerInput = false;
let scrollToEditor = false;
// Deleting every macro takes a second click within this long
const WIPE_CONFIRM_MS = 4000;
let wipeArmed = false;
let wipeTimer = null;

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
  if (store.saveError) {
    list.push(h('div', { class: 'macro-banner error' }, icon('warn'), h('div', {}, h('strong', {}, 'Not saved'), h('p', {}, store.saveError))));
  }
  return list;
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

// One tab per profile: "All apps" first, then each app with its icon. The
// selected tab's gear opens its settings; + adds an app.
function appTabs() {
  const tabs = store.config.profiles.map((p) => {
    const selected = p.id === store.profileId;
    const app = p.apps[0];
    const src = app?.path ? iconFor(app.path) : null;
    return h('button', {
      class: `macro-app-tab${selected ? ' selected' : ''}${p.enabled ? '' : ' off'}`, type: 'button', role: 'tab',
      'aria-selected': String(selected), title: p.enabled ? '' : 'Turned off',
      onclick: () => {
        if (selected && p.id !== DEFAULT_PROFILE) profileSettingsOpen = !profileSettingsOpen;
        else profileSettingsOpen = false;
        store.profileId = p.id;
        emit('ui');
      },
    },
    p.id === DEFAULT_PROFILE ? icon('macro') : src ? h('img', { class: 'macro-app-icon', src, alt: '' }) : icon('app'),
    h('span', {}, profileName(p)),
    selected && p.id !== DEFAULT_PROFILE ? h('span', { class: `macro-tab-gear${profileSettingsOpen ? ' on' : ''}`, title: 'Settings' }, icon('gear')) : null);
  });
  const last = store.lastApp;
  const suggest = last && !profileForApp(last) ? h('button', {
    class: 'macro-app-tab suggest', type: 'button',
    title: `Give ${last.name} its own macros`,
    onclick: () => createProfile({ name: last.name, mac: platform() === 'macos' ? last.id : '', win: platform() === 'windows' ? last.id : '', path: last.path }),
  }, icon('plus'), h('span', {}, last.name)) : null;
  return h('div', { class: 'macro-app-tabs', role: 'tablist', 'aria-label': 'Which apps' },
    tabs,
    suggest,
    h('button', {
      class: 'macro-app-tab add', type: 'button', title: 'Macros for another app', 'aria-label': 'Add an app',
      onclick: () => openAppPicker({ title: 'Macros for which app?', onPick: createProfile }),
    }, icon('plus'), suggest ? null : h('span', {}, 'App')));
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
    isDefault ? null : field('Name', textInput(p.name, (name) => edit((x) => { x.name = name; }, 'pname'), { 'data-focus-key': 'pname', maxlength: 40 })),
    isDefault ? null : [
      h('div', { class: 'macro-field-label' }, 'Apps'),
      ...p.apps.map((app, i) => h('div', { class: 'macro-profile-app' },
        appLabel(app),
        textInput(app.mac, (v) => edit((x) => { x.apps[i].mac = v.trim(); }, `mac${i}`), { placeholder: 'macOS bundle ID', 'aria-label': 'macOS bundle ID', 'data-focus-key': `mac${i}` }),
        textInput(app.win, (v) => edit((x) => { x.apps[i].win = v.trim(); }, `win${i}`), { placeholder: 'Windows program (.exe)', 'aria-label': 'Windows program', 'data-focus-key': `win${i}` }),
        deleteButton(`Remove ${app.name || 'this app'}`, (event) => removeWithUndo({
          node: event.currentTarget.closest('.macro-profile-app'),
          message: `Removed ${app.name || 'the app'} from ${p.name}`,
          run: () => edit((x) => { x.apps.splice(i, 1); }),
          onUndo: undo,
        }), { disabled: p.apps.length === 1 }))),
      h('p', { class: 'macro-note' }, `Fill in both to use these macros on ${plat === 'macos' ? 'Windows' : 'a Mac'} too.`),
      h('button', { class: 'macro-btn subtle', type: 'button', onclick: () => openAppPicker({ title: 'Add an app', onPick: (app) => edit((x) => { x.apps.push(app); }) }) }, icon('plus'), 'Add another app'),
      field('Only when the window title contains', textInput(p.titleContains, (v) => edit((x) => { x.titleContains = v; }, 'title'), { placeholder: 'e.g. YouTube (leave empty for any window)', 'data-focus-key': 'title' }),
        'For one site in a browser, or one document. Needs the Accessibility permission on macOS.'),
      checkbox(p.enabled, (on) => edit((x) => { x.enabled = on; }), 'On'),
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
        onclick: () => openAppPicker({
          title: `Copy ${p.name}’s macros to…`,
          onPick: (app) => {
            const id = newId();
            mutate((config) => { config.profiles.push({ ...JSON.parse(JSON.stringify(p)), id, name: app.name, apps: [app] }); });
            store.profileId = id;
            profileSettingsOpen = false;
            emit('ui');
          },
        }),
      }, icon('copy'), 'Copy to another app'),
      isDefault ? null : h('button', {
        class: 'macro-btn danger', type: 'button',
        onclick: () => removeWithUndo({
          message: `Removed ${p.name} and its macros`,
          run: () => {
            mutate((config) => { config.profiles = config.profiles.filter((x) => x.id !== p.id); });
            store.profileId = DEFAULT_PROFILE;
            profileSettingsOpen = false;
            emit('ui');
          },
          // Undo brings the app back and shows it
          onUndo: () => { undo(); store.profileId = p.id; emit('ui'); },
        }),
      }, icon('trash'), `Remove ${p.name}`)));
}

function layerBar() {
  const active = new Set(store.status.layers);
  const chip = (name, label) => h('button', {
    class: `macro-chip${store.layer === name ? ' selected' : ''}${active.has(name) ? ' live' : ''}`, type: 'button',
    'aria-pressed': String(store.layer === name),
    title: active.has(name) ? 'On now' : '',
    onclick: () => { store.layer = name; emit('ui'); },
  }, label);
  const input = addingLayer ? textInput(layerDraft, (value) => { layerDraft = value; }, {
    placeholder: 'Layer name', class: 'macro-input macro-layer-input', maxlength: 20, 'data-focus-key': 'layerName',
  }) : null;
  if (input) {
    const finish = (keep) => {
      if (!addingLayer) return;
      const name = keep ? layerDraft.trim() : '';
      addingLayer = false;
      layerDraft = '';
      if (name && !store.config.layers.includes(name)) mutate((config) => { config.layers.push(name); });
      if (name) store.layer = name;
      emit('ui');
    };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') finish(true);
      else if (event.key === 'Escape') {
        event.stopPropagation();
        finish(false);
      }
    });
    // Clicking away keeps a typed name, or drops an empty field; a redraw
    // puts the same field back, still focused
    input.addEventListener('blur', () => setTimeout(() => {
      if (input.isConnected && document.activeElement !== input) finish(true);
    }));
  }
  const removable = store.layer && store.config.layers.includes(store.layer);
  return h('div', { class: 'macro-layers', role: 'group', 'aria-label': 'Layer' },
    h('span', { class: 'macro-field-label' }, icon('layers'), 'Layer'),
    chip('', 'Base'),
    store.config.layers.map((name) => chip(name, name)),
    input || h('button', {
      class: 'macro-chip dashed', type: 'button', title: 'Add a layer (like Fn)',
      onclick: () => { addingLayer = true; focusLayerInput = true; emit('ui'); },
    }, icon('plus'), !store.config.layers.length ? 'Layer' : null),
    removable ? deleteButton(`Delete layer ${store.layer}`, () => {
      const name = store.layer;
      removeWithUndo({
        message: `Deleted layer ${name} and its macros`,
        run: () => {
          mutate((config) => {
            config.layers = config.layers.filter((l) => l !== name);
            config.profiles.forEach((p) => { p.bindings = p.bindings.filter((b) => (b.layer || '') !== name); });
          });
          store.layer = '';
          emit('ui');
        },
        onUndo: () => { undo(); store.layer = name; emit('ui'); },
      });
    }) : null);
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

const POPUP_POSITIONS = {
  auto: 'Where the system shows its own',
  topRight: 'Top right',
  topCenter: 'Top center',
  center: 'Center',
  bottomCenter: 'Bottom center',
};

function popupSettings() {
  const hud = { enabled: true, actions: true, position: 'auto', ...(store.config.settings.hud || {}) };
  const edit = (fn) => mutate((config) => { config.settings.hud = { ...hud, ...(config.settings.hud || {}) }; fn(config.settings.hud); });
  return h('div', { class: 'macro-settings-group' },
    h('div', { class: 'macro-add-group' }, 'Pop-up'),
    checkbox(hud.enabled, (on) => edit((s) => { s.enabled = on; }), 'Show a pop-up when a control changes something'),
    hud.enabled ? checkbox(hud.actions, (on) => edit((s) => { s.actions = on; }), 'Also for windows, apps, layers and the like (not only levels)') : null,
    hud.enabled ? h('div', { class: 'macro-row' },
      field('Where', select(POPUP_POSITIONS, hud.position, (position) => edit((s) => { s.position = position; }))),
      h('button', { class: 'macro-btn subtle small', type: 'button', onclick: () => api.hudPreview(hud) }, 'Preview')) : null);
}

function viewTabs() {
  const tab = (view, label) => h('button', {
    class: `macro-view-tab${store.view === view ? ' selected' : ''}`, type: 'button', role: 'tab',
    'aria-selected': String(store.view === view),
    onclick: () => { store.view = view; emit('ui'); },
  }, label);
  return h('div', { class: 'macro-view-tabs', role: 'tablist', 'aria-label': 'View' },
    tab('controls', 'Controls'), tab('mixer', 'Mixer'), tab('marketplace', 'Marketplace'));
}

// Debug mode only: every control's macro in every app and layer goes, with
// the demo switched off (undo brings it all back); the apps and layers stay
function developerSettings() {
  const count = store.config.profiles.reduce((sum, p) => sum + p.bindings.length, 0);
  return h('div', { class: 'macro-settings-group' },
    h('div', { class: 'macro-add-group' }, 'Developer'),
    h('div', { class: 'macro-row' },
      h('button', {
        class: `macro-btn ${wipeArmed ? 'macro-wipe-armed' : 'danger'} macro-wipe`, type: 'button', disabled: !count,
        onclick: () => {
          clearTimeout(wipeTimer);
          if (!wipeArmed) {
            wipeArmed = true;
            wipeTimer = setTimeout(() => { wipeArmed = false; emit('ui'); }, WIPE_CONFIRM_MS);
            emit('ui');
            return;
          }
          wipeArmed = false;
          store.selection = null;
          removeWithUndo({
            message: `Deleted ${count === 1 ? '1 macro' : `${count} macros`}`,
            // The packs and the demo go too, so the demo switch reads off and
            // turning it on puts the demo macros back
            run: () => mutate((config) => {
              config.profiles.forEach((p) => { p.bindings = []; });
              config.packs = [];
              config.settings.demoMacros = false;
            }),
            onUndo: undo,
          });
        },
      }, icon('trash'), wipeArmed ? `Click again to delete ${count}` : 'Delete every macro'),
      h('span', { class: 'macro-note' }, count === 1 ? '1 macro in all apps and layers' : `${count} macros in all apps and layers`)));
}

function settingsView() {
  const settings = store.config.settings;
  const status = store.status;
  const plat = platform();
  const edit = (fn) => mutate((config) => fn(config.settings));
  return h('div', { class: 'macro-settings' },
    checkbox(status.enabled, (on) => api.setEnabled(on), 'Macros on'),
    checkbox(settings.ignoreEncoderClick !== false, (on) => edit((s) => { s.ignoreEncoderClick = on; }), 'Ignore encoder clicks'),
    checkbox(settings.demoMacros !== false, (on) => mutate((config) => setDemoMacros(config, on, { platform: plat, newId })),
      `Demo macros on Macropads ${DEMO_MACROPADS[0]}–${DEMO_MACROPADS.at(-1)}`),
    checkbox(settings.closeToTray, (on) => edit((s) => { s.closeToTray = on; }),
      plat === 'macos' ? 'Closing the window keeps macros running in the menu bar' : 'Closing the window keeps macros running in the notification area'),
    checkbox(status.autostart, (on) => api.setAutostart(on).then(refreshStatus), 'Start at login (in the background)'),
    plat === 'macos'
      ? checkbox(settings.midiPassthrough, (on) => edit((s) => { s.midiPassthrough = on; }), 'Send controls without a macro to the “OpenMacropad” MIDI port')
      : field('MIDI output for MIDI actions', select(
        Object.fromEntries([['', 'None'], ...status.midiPorts.map((port) => [port, port])]), settings.midiOutPort,
        (port) => edit((s) => { s.midiOutPort = port; })), 'Windows has no virtual ports; loopMIDI makes one.'),
    h('div', { class: 'macro-row' },
      h('button', {
        class: 'macro-btn subtle', type: 'button', title: 'A second set of macros, switched on by a key (like Fn)',
        onclick: () => {
          addingLayer = true;
          focusLayerInput = true;
          emit('ui');
          ui.main.querySelector('.macro-layers')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        },
      }, icon('plus'), 'Add a layer'),
      h('button', { class: 'macro-btn subtle', type: 'button', onclick: exportDialog }, 'Import or export…'),
      h('button', { class: 'macro-btn subtle', type: 'button', onclick: () => api.stopAll() }, icon('stop'), 'Stop running macros')),
    popupSettings(),
    state.debugMode ? developerSettings() : null);
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderStatus() {
  if (!ui.banners) return;
  ui.banners.replaceChildren(...banners());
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
    const mixer = store.view === 'mixer';
    if (!mixer) stopMixer();
    // Packs are for the whole setup, not one app or layer
    ui.main.replaceChildren(...(store.view === 'marketplace' ? [viewTabs(), marketplaceView()] : [
      viewTabs(),
      appTabs(),
      profileSettingsOpen && store.profileId !== DEFAULT_PROFILE ? profileSettings() : null,
      layerBar(),
      mixer ? mixerView() : store.selection ? bindingEditor() : overview((selection) => select_(selection)),
    ]).filter(Boolean));
    ui.settings.replaceChildren(settingsView());
  });
  syncMarketplacePane();
  if (focusLayerInput) {
    focusLayerInput = false;
    ui.main.querySelector('.macro-layer-input')?.focus({ preventScroll: true });
  }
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
  store.view = 'controls';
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
  stopMixer();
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
  if (store.view === 'mixer' && mixerTakesPick(control)) return true;
  select_(control);
  return true;
}

function onKey(event) {
  if (!open || event.defaultPrevented || settingsOpen) return;
  if (panel.querySelector('.macro-picker-backdrop')) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && document.activeElement.type !== 'checkbox';
  const mod = platform() === 'macos' ? event.metaKey : event.ctrlKey;
  if (mod && event.key.toLowerCase() === 'z' && !typing) {
    event.preventDefault();
    if (event.shiftKey) redo(); else undo();
    return;
  }
  if (event.key === 'Escape' && !typing) {
    event.preventDefault();
    if (marketplaceBack()) return;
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
  ui.main = h('div', { class: 'macro-main' });
  ui.log = h('div', {});
  ui.settings = h('div', {});
  ui.scroll = h('div', { class: 'macro-scroll' },
    ui.banners, ui.main,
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
  // Pressing or turning a physical control on the hub selects it in the editor
  onHubInput((input) => {
    if (!open || store.view !== 'controls' || isRecording() || mixerLearning()) return;
    if (input.kind === 'note' && input.value === 0) return;
    const known = controlLabel(input.addr, input.controlId).kind;
    const kind = known || (input.kind === 'note' ? 'key' : Math.abs(input.value - 64) <= 3 ? 'encoder' : 'fader');
    if (kind === 'encoder' && input.kind === 'note' && store.config?.settings?.ignoreEncoderClick !== false) return;
    if (store.selection?.addr === input.addr && store.selection?.control === input.controlId) return;
    select_({ addr: input.addr, control: input.controlId, kind });
  });
  // The developer tools come and go with debug mode
  onDebugModeChange(() => { if (open) emit('ui'); });
  // Flash mode takes the same slot
  window.addEventListener('macropad:flash-mode', closeMacros);
}
