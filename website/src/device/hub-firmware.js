// Hub firmware in the hub view: once the user connects to the Pico, a small
// pill under the hub button offers to install or update its firmware.
// TODO(design): see onPicoPlugged in index.js; the Pico flow needs a design pass.
import { state } from '../state.js';
import { devices } from './devices.js';
import { hubImage, hubJob, hubNeedsInstall, resetHubJob, startHubFlash } from './hub-flash.js';

const DONE_HOLD_S = 2.5;
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

let el = null;
let text = null;
let button = null;
let ring = null;
let mark = null;
let doneCall = null;

export function createHubFirmware() {
  el = document.createElement('div');
  el.className = 'hub-firmware';
  el.innerHTML = `
    <span class="hub-firmware-ring">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle class="hub-firmware-ring-track" cx="12" cy="12" r="9"/><circle class="hub-firmware-ring-value" cx="12" cy="12" r="9" pathLength="100"/></svg>
      <span class="hub-firmware-mark"></span>
    </span>
    <span class="hub-firmware-text" role="status"></span>
    <button type="button" class="hub-firmware-btn"></button>`;
  text = el.querySelector('.hub-firmware-text');
  button = el.querySelector('.hub-firmware-btn');
  ring = el.querySelector('.hub-firmware-ring-value');
  mark = el.querySelector('.hub-firmware-mark');
  button.addEventListener('click', () => startHubFlash());
  // The hub view toggles body.hub-mode; follow it without touching hub code
  new MutationObserver(renderHubFirmware).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  return el;
}

export function renderHubFirmware() {
  if (!el) return;
  const image = hubImage();
  const running = hubJob.state === 'running';
  const visible = state.hubConnected && (running || (devices.hub.state !== 'none' && (hubNeedsInstall() || hubJob.state !== 'idle')));
  el.classList.toggle('visible', visible);
  el.dataset.state = hubJob.state;
  if (!visible) return;

  const bootsel = devices.hub.state === 'bootsel';
  if (running) text.textContent = `${hubJob.step === 'reboot' ? 'Restarting' : hubJob.step === 'verify' || hubJob.step === 'reset' ? 'Reconnecting' : 'Installing'} ${Math.round(hubJob.overall * 100)}%`;
  else if (hubJob.state === 'done') text.textContent = `v${image?.version ?? ''}`;
  else if (hubJob.state === 'failed') text.textContent = 'Update failed';
  else text.textContent = bootsel ? 'Bootloader mode' : `v${devices.hub.version} → v${image.version}`;
  el.title = hubJob.state === 'failed' ? hubJob.message : bootsel ? 'Pico in BOOTSEL mode' : 'Hub firmware';

  button.hidden = running || hubJob.state === 'done';
  button.disabled = devices.hub.state === 'none';
  button.textContent = hubJob.state === 'failed' ? 'Retry' : bootsel ? 'Install' : 'Update';
  ring.style.strokeDashoffset = String(100 - Math.round((running || hubJob.state === 'done' ? hubJob.overall : 0) * 100));
  mark.innerHTML = hubJob.state === 'done' ? CHECK : '';

  // A finished update shows its version briefly, then the pill leaves
  if (hubJob.state === 'done' && !doneCall) {
    doneCall = setTimeout(() => {
      doneCall = null;
      if (hubJob.state === 'done') resetHubJob();
    }, DONE_HOLD_S * 1000);
  }
}
