// Desktop app hardware features: detecting boards, the flash notification,
// flash mode, live input, Settings > Hardware and the Debug-mode simulator.
// Loaded only inside the Tauri shell (platform.js).
import '../styles/flash.css';
import { onDebugModeChange } from '../ui/debug.js';
import { addSettingsSection } from '../ui/settings.js';
import { state } from '../state.js';
import { addDeviceSource, devices, onDevicesChange } from './devices.js';
import { closeFlashMode, flashToggleButton, openFlashMode, render, setupFlashMode } from './flash-mode.js';
import { createProgressLabel } from './flash-progress.js';
import { hubImage, hubJob, hubNeedsInstall, onHubJobChange, resetHubJob, startHubFlash } from './hub-flash.js';
import { setupLiveInput } from './live-input.js';
import { moduleName, presetForDip } from './presets.js';
import { createSimPanel } from './sim-panel.js';
import { createSimulator } from './sim.js';
import { createToast, dismissToast, refreshToastPlacement, showToast, toastShowing, updateToast } from './toast.js';

const HARDWARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/></svg>';

let sim = null;
let simPanel = null;
let seenModuleSession = 0;
let hubToastShown = false;

function buildSettingsSection() {
  const tab = document.createElement('button');
  tab.className = 'settings-tab';
  tab.id = 'settings-tab-hardware';
  tab.type = 'button';
  tab.setAttribute('role', 'tab');
  tab.dataset.section = 'hardware';
  tab.setAttribute('aria-selected', 'false');
  tab.setAttribute('aria-controls', 'settings-panel-hardware');
  tab.tabIndex = -1;
  tab.innerHTML = `${HARDWARE_ICON}Hardware`;

  const panel = document.createElement('section');
  panel.className = 'settings-panel';
  panel.id = 'settings-panel-hardware';
  panel.setAttribute('role', 'tabpanel');
  panel.dataset.section = 'hardware';
  panel.setAttribute('aria-labelledby', 'settings-tab-hardware');
  panel.innerHTML = `
    <h3 class="settings-panel-title">Hardware</h3>
    <div class="settings-row">
      <label class="settings-row-title" for="setting-auto-flash-mode">Open flash mode automatically</label>
      <input id="setting-auto-flash-mode" class="settings-switch" type="checkbox" role="switch" data-setting="autoFlashMode" data-help="Skip the popup when a board is connected." />
    </div>
    <div class="settings-row">
      <label class="settings-row-title" for="setting-popup-at-bottom">Popup at the bottom</label>
      <input id="setting-popup-at-bottom" class="settings-switch" type="checkbox" role="switch" data-setting="popupAtBottom" data-help="Show the board popup above the module controls instead of at the top." checked />
    </div>
    <div class="settings-row">
      <label class="settings-row-title" for="setting-live-input">Live input</label>
      <input id="setting-live-input" class="settings-switch" type="checkbox" role="switch" data-setting="liveInput" data-help="The board's controls move the model." checked />
    </div>`;
  addSettingsSection(tab, panel);
  panel.querySelector('#setting-live-input').addEventListener('change', render);
  panel.querySelector('#setting-popup-at-bottom').addEventListener('change', refreshToastPlacement);
}

// A new board session means it was just plugged in (or replugged)
function onModuleChange() {
  const board = devices.module;
  if (board.state !== 'ready') {
    dismissToast('module');
    return;
  }
  if (board.session === seenModuleSession) {
    if (toastShowing('module')) updateToast('module', moduleToast());
    return;
  }
  seenModuleSession = board.session;
  if (state.flashMode) return;
  if (state.autoFlashMode) {
    openFlashMode();
    return;
  }
  showToast('module', moduleToast());
}

function moduleToast() {
  const { target, source } = devices.module;
  const preset = presetForDip(target.dip);
  const image = preset && source.images().modules[preset.name];
  return {
    title: preset ? moduleName(preset) : 'Unknown module',
    tooltip: preset ? `${preset.detail} · DIP ${target.dip}${image ? ` · v${image.version}` : ''}` : `DIP ${target.dip} isn’t a module`,
    action: 'Flash',
    onAction: () => {
      dismissToast('module');
      openFlashMode();
    },
  };
}

function hubToastOptions() {
  const image = hubImage();
  if (hubJob.state === 'running') {
    return { title: 'Installing hub', tooltip: `Hub v${image?.version ?? ''}`, action: null, progress: hubJob.overall, sticky: true };
  }
  if (hubJob.state === 'done') return { title: 'Hub installed', tooltip: `Hub v${image?.version ?? ''}`, action: null, progress: 1, tone: 'success', sticky: false, hold: 3500 };
  if (hubJob.state === 'failed') return { title: 'Hub install failed', tooltip: hubJob.message, action: 'Retry', progress: null, tone: 'error', sticky: false };
  const bootsel = devices.hub.state === 'bootsel';
  return {
    title: bootsel ? 'Hub' : 'Hub update',
    tooltip: bootsel ? `Pico in BOOTSEL mode · install v${image.version}` : `v${devices.hub.version} → v${image.version}`,
    action: bootsel ? 'Install' : 'Update',
    progress: null,
    tone: null,
    sticky: false,
    onAction: () => startHubFlash(),
  };
}

function onHubChange() {
  if (devices.hub.state === 'none') {
    hubToastShown = false;
    if (hubJob.state !== 'running') {
      dismissToast('hub');
      resetHubJob();
    }
    return;
  }
  if (!hubToastShown && hubNeedsInstall()) {
    hubToastShown = true;
    showToast('hub', hubToastOptions());
  }
}

function runScenario(name) {
  sim.reset();
  if (name === 'happy') sim.plugProbe({ dip: 2, onChip: { preset: 'keys16', version: '0.1.0' } });
  else if (name === 'wrong-chip') sim.plugProbe({ chip: 'g071' });
  else if (name === 'override') {
    sim.plugProbe({ dip: 2, onChip: 'blank' });
    setTimeout(async () => {
      await openFlashMode();
      const select = document.getElementById('flash-module-select');
      select.value = 'keys8_pot4_enc4';
      select.dispatchEvent(new Event('change'));
    }, 400);
  } else if (name === 'fail-verify') {
    sim.options.outcome = 'fail-verify';
    sim.plugProbe({ dip: 1, onChip: 'blank' });
  } else if (name === 'flaky') sim.flaky();
  else if (name === 'hub-update') sim.plugPico('running', '0.0.9');
  simPanel.sync();
}

function setSimulatorVisible(enabled) {
  simPanel.card.hidden = !enabled;
  if (!enabled) {
    simPanel.card.open = false;
    if (state.flashMode && devices.module.source === sim.source) closeFlashMode();
    sim.reset();
  }
  if (window.__macropad) {
    if (enabled) window.__macropad.sim = Object.assign(sim, { runScenario });
    else delete window.__macropad.sim;
  }
}

// Debug mode's simulator stacks above the model control panel, bottom left
function mountDebugDock(overlay) {
  const dock = document.createElement('div');
  dock.className = 'debug-dock';
  const controls = document.getElementById('accessible-controls');
  overlay.append(dock);
  if (controls) dock.append(controls);
  dock.prepend(simPanel.card);
}

// Runs once from platform.js inside the desktop app
export function setupDevice() {
  const overlay = document.getElementById('ui-overlay');
  document.body.classList.add('desktop-app');
  buildSettingsSection();
  setupFlashMode(overlay);
  overlay.append(createProgressLabel(), createToast(flashToggleButton()));
  setupLiveInput();

  sim = createSimulator();
  addDeviceSource(sim.source);
  simPanel = createSimPanel(sim, { onScenario: runScenario });
  mountDebugDock(overlay);
  onDebugModeChange(setSimulatorVisible);
  setSimulatorVisible(state.debugMode);

  onDevicesChange(() => {
    onModuleChange();
    onHubChange();
    simPanel.sync();
  });
  onHubJobChange(() => {
    if (devices.hub.state === 'none' && hubJob.state !== 'running') return;
    if (toastShowing('hub')) updateToast('hub', hubToastOptions());
    else if (hubJob.state === 'running' || hubJob.state === 'done' || hubJob.state === 'failed') showToast('hub', { ...hubToastOptions(), onAction: () => startHubFlash() });
  });
}
