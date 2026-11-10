// Persistent hardware details complement the transient detection popups.
import { devices, onDevicesChange } from './devices.js';
import { hubImage, hubJob, hubNeedsInstall, onHubJobChange, startHubFlash } from './hub-flash.js';
import { hubModulesText } from './hub-modules.js';
import { liveInputStatus, onLiveStatusChange } from './live-input.js';
import { closeFlashMode, flashing, openFlashMode } from './flash-mode.js';
import { modelForPreset, moduleName, presetByName, presetForDip } from './presets.js';
import { loadModel } from '../models/carousel.js';
import { setHubConnected } from '../hub/connect.js';
import { state } from '../state.js';
import { showError } from '../ui/loading.js';

export function createConnectionPanel(overlay, openHub) {
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.id = 'devices-toggle';
  toggle.className = 'top-icon-btn';
  toggle.title = 'Connected devices';
  toggle.setAttribute('aria-label', 'Connected devices');
  toggle.setAttribute('aria-controls', 'connection-panel');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/></svg><span class="device-count"></span>';
  document.getElementById('top-left-controls').append(toggle);
  const panel = document.createElement('section');
  panel.id = 'connection-panel';
  panel.className = 'connection-panel';
  panel.setAttribute('aria-label', 'Connected devices');
  panel.inert = true;
  panel.innerHTML = `
    <header><strong>Devices</strong><button type="button" class="device-close" aria-label="Close device details">×</button></header>
    <article><h3>Module <span class="module-source"></span></h3>
      <p class="module-status" role="status"></p><p class="module-detail"></p>
      <p class="module-live"></p>
      <div class="device-actions"><button type="button" class="device-show">Show module</button><button type="button" class="device-flash">Firmware</button></div>
    </article>
    <article><h3>Pico hub <span class="hub-source"></span></h3>
      <p class="hub-status" role="status"></p><p class="hub-detail"></p>
      <div class="device-actions"><button type="button" class="device-hub">Open hub</button><button type="button" class="device-install">Install firmware</button></div>
    </article>`;
  overlay.append(panel);
  const find = (name) => panel.querySelector('.' + name);
  const text = (name, value) => {
    const node = find(name);
    if (node.textContent !== value) node.textContent = value;
  };
  let refresh = null;
  let open = false;
  function setOpen(value) {
    open = value;
    panel.inert = !open;
    panel.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    clearInterval(refresh);
    if (open) {
      render();
      find('device-close').focus();
      // Model navigation and flash jobs can change live capability without a USB event.
      refresh = setInterval(render, 300);
    } else if (panel.contains(document.activeElement)) toggle.focus();
  }
  toggle.addEventListener('click', () => setOpen(!open));
  find('device-close').addEventListener('click', () => setOpen(false));
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); }
  });
  document.addEventListener('pointerdown', (event) => {
    if (open && !panel.contains(event.target) && !toggle.contains(event.target)) setOpen(false);
  });
  find('device-flash').addEventListener('click', () => { setOpen(false); openFlashMode(); });
  find('device-hub').addEventListener('click', () => { setOpen(false); openHub(); });
  find('device-install').addEventListener('click', () => startHubFlash());
  find('device-show').addEventListener('click', async () => {
    const model = modelForPreset(devices.module.target?.onChip?.preset);
    if (!model || flashing()) return;
    setOpen(false);
    try {
      if (state.flashMode) await closeFlashMode();
      if (state.hubConnected) setHubConnected(false);
      const deadline = performance.now() + 5000;
      while (state.hubTimeline && performance.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      if (state.hubTimeline || devices.module.state !== 'ready' ||
          devices.module.target?.onChip?.preset !== model.firmwarePreset) return;
      await loadModel(model.id);
    } catch (error) { showError(error); }
  });
  function render() {
    const board = devices.module;
    const ready = board.state === 'ready';
    const target = board.target;
    const running = presetByName(target?.onChip?.preset);
    const dip = presetForDip(target?.dip);
    const live = liveInputStatus();
    text('module-source', board.source?.kind === 'sim' ? 'Demo' : '');
    text('module-status', ready ? `${dip ? moduleName(dip) : 'Unknown module'} connected` : board.reason || 'Connect a module through ST-Link.');
    text('module-detail', ready
      ? `DIP ${target.dip} · ${running ? 'Running ' + moduleName(running) + ' v' + (target.onChip.version || 'unknown') : target.onChip === 'blank' ? 'No firmware installed' : 'Firmware unknown'}`
      : '');
    text('module-live', ready ? `Live input: ${live.state === 'on' ? 'Live' : live.text}` : '');
    find('device-show').hidden = !ready || !modelForPreset(target?.onChip?.preset);
    find('device-show').disabled = flashing() || Boolean(state.hubTimeline);
    find('device-flash').disabled = flashing();
    const hub = devices.hub;
    const updating = hubJob.state === 'running';
    text('hub-source', hub.source?.kind === 'sim' ? 'Demo' : '');
    text('hub-status', updating
      ? `${hubJob.step === 'reboot' ? 'Restarting into bootloader' : hubJob.step === 'verify' || hubJob.step === 'reset' ? 'Reconnecting' : 'Installing firmware'}… ${Math.round(hubJob.overall * 100)}%`
      : hubJob.state === 'failed' ? 'Update failed'
      : hubJob.state === 'done' ? hubJob.message
      : hub.state === 'bootsel' ? 'Bootloader mode · ready to install'
      : hub.state === 'running' ? `Connected · v${hub.version || 'unknown'}` : 'No hub connected');
    text('hub-detail', hubJob.state === 'failed' ? hubJob.message
      : hub.state === 'bootsel' ? 'Install hub firmware to start using this Pico.'
      : hub.state === 'running' ? (hubModulesText() ? `On the bus: ${hubModulesText()}.` : 'Waiting for the hub to list its modules. The hub view shows a preview layout.')
      : updating ? 'Keep the Pico plugged in while it restarts.' : 'Plug the Pico into USB. Hold BOOTSEL while plugging in to install firmware.');
    find('device-hub').disabled = hub.state !== 'running' || updating;
    find('device-install').hidden = !updating && hubJob.state !== 'failed' && !hubNeedsInstall();
    find('device-install').disabled = updating || !hubImage() || hub.state === 'none';
    text('device-install', hubJob.state === 'failed' ? 'Retry' : hub.state === 'bootsel' ? 'Install firmware' : 'Update firmware');
    const count = Number(ready) + Number(hub.state !== 'none' || updating);
    toggle.querySelector('.device-count').textContent = count || '';
    toggle.setAttribute('aria-label', `Connected devices: ${count}`);
  }
  onDevicesChange(render);
  onHubJobChange(render);
  onLiveStatusChange(render);
  render();
  return { toggle, open: () => setOpen(true) };
}
