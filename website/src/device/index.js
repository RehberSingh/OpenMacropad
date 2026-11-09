// Desktop app hardware features: detecting boards, the flash notification,
// flash mode, live input, Settings > Hardware and the Debug-mode simulator.
// Loaded only inside the Tauri shell (platform.js).
import '../styles/flash.css';
import { gsap } from 'gsap';
import { onDebugModeChange } from '../ui/debug.js';
import { addSettingsSection } from '../ui/settings.js';
import { state } from '../state.js';
import { addDeviceSource, devices, onDevicesChange } from './devices.js';
import { closeFlashMode, flashToggleButton, openFlashMode, render, setupFlashMode } from './flash-mode.js';
import { createConnectionPanel } from './connection-panel.js';
import { createProgressLabel } from './flash-progress.js';
import { updateHubToggleUI } from '../hub/hud.js';
import { setHubConnected } from '../hub/connect.js';
import { createHubFirmware, renderHubFirmware } from './hub-firmware.js';
import { hubJob, onHubJobChange, resetHubJob } from './hub-flash.js';
import { setupLiveInput } from './live-input.js';
import { moduleName, presetForDip } from './presets.js';
import { createSimPanel } from './sim-panel.js';
import { createSimulator } from './sim.js';
import { createHardwareSource } from './hardware.js';
import { createToast, dismissToast, refreshToastPlacement, showToast, toastShowing, updateToast } from './toast.js';

const HARDWARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/></svg>';

let sim = null;
let simPanel = null;
let seenModuleSession = 0;
let picoSeen = false;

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
      <label class="settings-row-title" for="setting-auto-connect-hub">Open hub view automatically</label>
      <input id="setting-auto-connect-hub" class="settings-switch" type="checkbox" role="switch" data-setting="autoConnectHub" data-help="Open the hub view when a Pico is plugged in." />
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

// The hub view needs a Pico: its pill shows only while one is plugged in, and
// unplugging it leaves the hub view (unless an update is restarting it)
function onHubChange() {
  const present = devices.hub.state !== 'none' || hubJob.state === 'running';
  state.hubAvailable = present;
  state.hubDeviceStatus = hubJob.state === 'running' ? 'Updating…'
    : devices.hub.state === 'bootsel' ? 'Bootloader mode'
    : devices.hub.state === 'running' ? 'Connected · preview layout' : 'No hub connected';
  updateHubToggleUI();
  document.body.classList.toggle('pico-present', present);
  if (present && !picoSeen) {
    // A Pico restarting during an update stays "present", so this is a new plug
    picoSeen = true;
    onPicoPlugged();
  } else if (!present) {
    picoSeen = false;
    dismissToast('hub');
    resetHubJob();
    if (state.hubConnected) setHubConnected(false);
  }
  renderHubFirmware();
}

// The hub view needs every model loaded; a Pico plugged in at startup waits
function connectHub() {
  if (!state.hubAvailable || state.hubConnected) return;
  if (!state.modelsReady || state.hubTimeline) {
    gsap.delayedCall(0.25, connectHub);
    return;
  }
  setHubConnected(true);
}

async function connectHubFromPopup() {
  dismissToast('hub');
  if (state.flashMode) await closeFlashMode();
  if (!state.flashMode) connectHub();
}

// Same popup as a board: straight into the hub view when that is turned on,
// unless flash mode is open, where it only offers to connect.
// TODO(design): improve the design and UX of the Pico flow: this popup, auto
// connect, and the hub firmware pill (hub-firmware.js). It reuses the board
// popup as a first pass; the hub deserves its own look and a clearer story for
// BOOTSEL, updates and what "connected" means.
function onPicoPlugged() {
  const tooltip = devices.hub.state === 'bootsel' ? 'Pico in BOOTSEL mode' : `Hub firmware v${devices.hub.version}`;
  if (state.autoConnectHub && !state.flashMode) {
    connectHub();
    showToast('hub', { title: 'Hub connected', tooltip, action: null, hold: 3000 });
    return;
  }
  showToast('hub', { title: 'Hub', tooltip, action: 'Connect', onAction: connectHubFromPopup });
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
  else if (name === 'hub-update') {
    sim.plugPico('running', '0.0.9');
    connectHub();
  }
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
  overlay.append(createProgressLabel(), createToast(flashToggleButton()), createHubFirmware());
  setupLiveInput();
  createConnectionPanel(overlay, connectHubFromPopup);

  sim = createSimulator();
  addDeviceSource(sim.source);
  // Real boards and Picos; they win over the simulator whenever they report anything
  createHardwareSource()
    .then((source) => source && addDeviceSource(source))
    .catch((error) => console.warn('[OpenMacropad] Hardware unavailable:', error));
  simPanel = createSimPanel(sim, { onScenario: runScenario });
  mountDebugDock(overlay);
  onDebugModeChange(setSimulatorVisible);
  setSimulatorVisible(state.debugMode);

  onDevicesChange(() => {
    onModuleChange();
    onHubChange();
    simPanel.sync();
  });
  onHubJobChange(renderHubFirmware);
  onHubChange();
}
