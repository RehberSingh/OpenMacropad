// Flash mode: a side panel in the info pane's slot, with the module on screen
// beside it. The board's DIP picks the module unless the user overrides it.
import { gsap } from 'gsap';
import { playUiClickSound } from '../audio/ui.js';
import { closeAllColorArcs } from '../colors/arc-picker.js';
import { setColorDropdownOpen } from '../colors/dropdown.js';
import { setCameraPreset } from '../core/camera.js';
import { triggerHaptic } from '../core/util.js';
import { setHubConnected } from '../hub/connect.js';
import { activateModelRecord, currentModelId, loadModel, loadedModels } from '../models/carousel.js';
import { setRecordExploded } from '../models/explode.js';
import { state } from '../state.js';
import { infoPaneOpen, setFlashPanelViewOffset, setInfoPaneOpen } from '../ui/info-pane.js';
import { showError } from '../ui/loading.js';
import { setSettingsOpen, settingsOpen } from '../ui/settings.js';
import { devices, onDevicesChange } from './devices.js';
import {
  beginFlashProgress,
  endFlashProgress,
  finishFlashProgress,
  updateFlashProgress,
} from './flash-progress.js';
import { hubImage, hubJob, hubNeedsInstall, onHubJobChange, startHubFlash } from './hub-flash.js';
import { liveInputStatus, onLiveStatusChange, recentLiveEvents, setLiveInputPaused } from './live-input.js';
import { CONTROL_TYPES, PRESETS, modelForPreset, moduleName, presetByName, presetForDip } from './presets.js';
import { playFlashErrorSound, playFlashSuccessSound } from './sounds.js';
import { closestModel, finishSilhouetteArc, hideSilhouette, showSilhouette, silhouette } from './silhouette.js';
import { shownTarget } from './target.js';

const WEIGHTS = { connect: 0.05, erase: 0.2, program: 0.5, verify: 0.2, reset: 0.05 };
const STEP_ORDER = ['connect', 'erase', 'program', 'verify', 'reset'];
const HOLD_S = 0.9;
const LOG_LINES = 200;

let panel = null;
let ui = {};
let toggleBtn = null;
let silhouetteBadge = null;
let selection = 'auto';
let job = null; // { preset, step, fraction, overall, done, total, started }
let result = null; // { ok, preset, seconds, firstFlash } | { ok: false, step, message }
let infoWasOpen = false;
// A board connected during this visit to flash mode; unplugging it leaves
let boardSeen = false;
let showEpoch = 0;
let shownPresetName = null;
let renderQueued = false;
let holdTween = null;
const hold = { value: 0 };
const log = [];

const ICONS = {
  bolt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
};

function el(tag, className, html) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html !== undefined) node.innerHTML = html;
  return node;
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function onChipText(onChip) {
  if (onChip === 'blank') return 'Blank';
  if (!onChip || onChip === 'unknown') return 'Unknown';
  const preset = presetByName(onChip.preset);
  return `${preset ? moduleName(preset) : 'Unknown'} v${onChip.version}`;
}

// The engine's messages are "What failed: detail"; the panel shows the first part
function shortMessage(message) {
  return message.split(':')[0];
}

function board() {
  return devices.module;
}

function dipPreset() {
  const { state: boardState, target } = board();
  return boardState === 'ready' ? presetForDip(target.dip) : null;
}

export function resolvedPreset() {
  return selection === 'auto' ? dipPreset() : presetByName(selection);
}

// Flashing something other than what the DIP says needs a hold to confirm
function overriding() {
  if (selection === 'auto' || board().state !== 'ready') return false;
  return dipPreset()?.name !== selection;
}

function images() {
  return board().source?.images() || null;
}

function appendLog(line) {
  const time = new Date().toLocaleTimeString([], { hour12: false });
  log.push(`${time}  ${line}`);
  if (log.length > LOG_LINES) log.shift();
  if (ui.log) {
    ui.log.textContent = log.join('\n');
    ui.log.scrollTop = ui.log.scrollHeight;
  }
}

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

function buildPanel() {
  panel = el('aside', 'flash-panel');
  panel.id = 'flash-panel';
  panel.setAttribute('aria-label', 'Flash firmware');
  panel.setAttribute('aria-hidden', 'true');
  panel.inert = true;
  panel.innerHTML = `
    <header class="flash-header">
      <h2 class="flash-title">Flash</h2>
      <span class="flash-board" role="status"><span class="flash-dot"></span><span class="flash-board-text"></span></span>
      <button class="flash-close" type="button" aria-label="Exit flash mode" title="Exit (Esc)">${ICONS.close}</button>
    </header>
    <div class="flash-scroll">
      <div class="flash-module-row">
        <div class="flash-select-wrap">
          <select id="flash-module-select" class="flash-select" aria-label="Module"></select>
        </div>
        <div class="flash-dip" role="img" hidden></div>
      </div>
      <p class="flash-note" hidden></p>

      <div class="flash-images">
        <span class="flash-onchip" title="On the chip now">—</span>
        <svg class="flash-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
        <span class="flash-new">—</span>
      </div>

      <div class="flash-progress">
        <div class="flash-bar"><span class="flash-bar-fill"></span></div>
        <div class="flash-bar-meta" hidden><span class="flash-bar-step"></span><span class="flash-bar-bytes"></span></div>
      </div>

      <button class="flash-primary" type="button">
        <span class="flash-primary-hold" aria-hidden="true"></span>
        <span class="flash-primary-text">Flash</span>
      </button>
      <p class="flash-result" role="status" hidden></p>

      <section class="flash-live">
        <span class="flash-label">Live input</span>
        <span class="flash-live-state"><span class="flash-dot"></span></span>
        <div class="flash-live-events" aria-live="off" hidden></div>
      </section>

      <section class="flash-card flash-hub" hidden>
        <div class="flash-hub-ring">
          <svg viewBox="0 0 40 40" aria-hidden="true"><circle class="flash-hub-ring-track" cx="20" cy="20" r="17"/><circle class="flash-hub-ring-value" cx="20" cy="20" r="17" pathLength="100"/></svg>
          <span class="flash-hub-pct"></span>
        </div>
        <div class="flash-hub-text">
          <span class="flash-hub-title">Hub</span>
          <span class="flash-hub-detail"></span>
        </div>
        <button class="flash-secondary flash-hub-btn" type="button"></button>
      </section>

      <details class="flash-log">
        <summary>Log</summary>
        <pre class="flash-log-body"></pre>
      </details>
    </div>`;
  ui = {
    close: panel.querySelector('.flash-close'),
    board: panel.querySelector('.flash-board'),
    boardText: panel.querySelector('.flash-board-text'),
    select: panel.querySelector('#flash-module-select'),
    note: panel.querySelector('.flash-note'),
    dip: panel.querySelector('.flash-dip'),
    onChip: panel.querySelector('.flash-onchip'),
    image: panel.querySelector('.flash-new'),
    bar: panel.querySelector('.flash-bar'),
    barFill: panel.querySelector('.flash-bar-fill'),
    barMeta: panel.querySelector('.flash-bar-meta'),
    barStep: panel.querySelector('.flash-bar-step'),
    barBytes: panel.querySelector('.flash-bar-bytes'),
    primary: panel.querySelector('.flash-primary'),
    primaryText: panel.querySelector('.flash-primary-text'),
    result: panel.querySelector('.flash-result'),
    live: panel.querySelector('.flash-live-state'),
    liveEvents: panel.querySelector('.flash-live-events'),
    hub: panel.querySelector('.flash-hub'),
    hubDetail: panel.querySelector('.flash-hub-detail'),
    hubBtn: panel.querySelector('.flash-hub-btn'),
    hubRing: panel.querySelector('.flash-hub-ring-value'),
    hubPct: panel.querySelector('.flash-hub-pct'),
    log: panel.querySelector('.flash-log-body'),
  };
  ui.dip.innerHTML = [1, 2, 3, 4].map((n) => `<span class="flash-dip-switch" data-bit="${n - 1}"><span class="flash-dip-knob"></span></span>`).join('');

  ui.close.addEventListener('click', () => closeFlashMode());
  ui.select.addEventListener('change', () => {
    triggerHaptic(4);
    playUiClickSound('toggle', true);
    selection = ui.select.value;
    clearResult();
    showSelection();
    render();
  });
  ui.hubBtn.addEventListener('click', () => startHubFlash(appendLog));
  wirePrimary();
  return panel;
}

function buildToggle() {
  toggleBtn = el('button', 'top-icon-btn flash-toggle', `${ICONS.bolt}<span class="flash-toggle-badge" aria-hidden="true"></span>`);
  toggleBtn.id = 'flash-toggle';
  toggleBtn.type = 'button';
  toggleBtn.title = 'Flash firmware';
  toggleBtn.setAttribute('aria-label', 'Flash firmware');
  toggleBtn.setAttribute('aria-expanded', 'false');
  toggleBtn.setAttribute('aria-controls', 'flash-panel');
  toggleBtn.addEventListener('click', () => {
    triggerHaptic(5);
    if (state.flashMode) closeFlashMode();
    else openFlashMode();
  });
  toggleBtn.addEventListener('animationend', () => toggleBtn.classList.remove('received'));
  return toggleBtn;
}

function buildSilhouetteBadge() {
  silhouetteBadge = el('div', 'flash-silhouette-badge', 'Who’s that module?');
  silhouetteBadge.setAttribute('role', 'status');
  return silhouetteBadge;
}

// ---------------------------------------------------------------------------
// Flash button: click, or press and hold when overriding the DIP
// ---------------------------------------------------------------------------

function primaryEnabled() {
  return !job && board().state === 'ready' && Boolean(resolvedPreset()) && Boolean(images());
}

function startHold() {
  if (!primaryEnabled()) return;
  if (!overriding()) {
    startModuleFlash();
    return;
  }
  holdTween?.kill();
  holdTween = gsap.to(hold, {
    value: 1,
    duration: HOLD_S * (1 - hold.value),
    ease: 'none',
    onUpdate: () => ui.primary.style.setProperty('--hold', hold.value.toFixed(3)),
    onComplete: () => {
      hold.value = 0;
      ui.primary.style.setProperty('--hold', '0');
      startModuleFlash();
    },
  });
}

function cancelHold() {
  if (!holdTween || hold.value >= 1) return;
  holdTween.kill();
  holdTween = gsap.to(hold, {
    value: 0,
    duration: 0.2,
    ease: 'power2.out',
    onUpdate: () => ui.primary.style.setProperty('--hold', hold.value.toFixed(3)),
  });
}

function wirePrimary() {
  ui.primary.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    ui.primary.setPointerCapture(event.pointerId);
    startHold();
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => ui.primary.addEventListener(type, cancelHold));
  ui.primary.addEventListener('keydown', (event) => {
    if ((event.key !== 'Enter' && event.key !== ' ') || event.repeat) return;
    event.preventDefault();
    event.stopPropagation();
    startHold();
  });
  ui.primary.addEventListener('keyup', (event) => {
    if (event.key === 'Enter' || event.key === ' ') cancelHold();
  });
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

export function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
  });
}

const BOARD_TEXT = { none: 'No ST-Link', 'no-target': 'No board', multiple: 'Too many ST-Links', 'wrong-chip': 'Wrong chip', checking: 'Checking…' };
const STEP_TEXT = { connect: 'Connecting', erase: 'Erasing', program: 'Writing', verify: 'Verifying', reset: 'Resetting' };

function renderBoard() {
  const current = board();
  const ready = current.state === 'ready';
  ui.board.dataset.tone = { ready: 'ok', checking: 'busy', none: 'off' }[current.state] || 'warn';
  ui.boardText.textContent = ready ? current.target.chipName : BOARD_TEXT[current.state];
  ui.board.title = ready
    ? `ST-Link · UID ${current.target.uid} · ${current.target.flashKb} KB flash`
    : current.reason;
  toggleBtn.classList.toggle('has-board', ready);
}

function renderSelect() {
  const dip = board().state === 'ready' ? board().target.dip : null;
  const auto = dipPreset();
  const options = [['auto', auto ? `Auto · ${moduleName(auto)}` : 'Auto'], ...PRESETS.map((preset) => [preset.name, moduleName(preset)])];
  if (ui.select.options.length !== options.length) {
    ui.select.replaceChildren(...options.map(([value]) => new Option('', value)));
  }
  options.forEach(([, text], index) => {
    if (ui.select.options[index].textContent !== text) ui.select.options[index].textContent = text;
  });
  ui.select.value = selection;
  ui.select.disabled = Boolean(job);
  const preset = resolvedPreset();
  ui.select.title = preset ? preset.detail : 'Picked from the DIP switch';

  let note = '';
  if (overriding()) note = auto ? `DIP says ${moduleName(auto)}` : `DIP says ${dip}`;
  else if (selection === 'auto' && dip !== null && !auto) note = `DIP ${dip} isn’t a module`;
  ui.note.hidden = !note;
  ui.note.textContent = note;
  ui.note.dataset.tone = 'warn';

  ui.dip.hidden = dip === null;
  if (dip !== null) {
    ui.dip.querySelectorAll('.flash-dip-switch').forEach((sw) => sw.classList.toggle('on', Boolean(dip & (1 << Number(sw.dataset.bit)))));
    ui.dip.title = `DIP switch: ${dip}`;
    ui.dip.setAttribute('aria-label', ui.dip.title);
  }
}

function renderImages() {
  const current = board();
  ui.onChip.textContent = current.state === 'ready' ? onChipText(current.target.onChip) : '—';
  const preset = resolvedPreset();
  const image = preset && images()?.modules[preset.name];
  ui.image.textContent = image ? `${moduleName(preset)} v${image.version}` : preset ? moduleName(preset) : '—';
  ui.image.title = image ? `To flash · ${formatKb(image.size)}` : 'To flash';
}

function renderProgress() {
  const overall = job ? job.overall : result?.ok ? 1 : result ? result.overall ?? 0 : 0;
  ui.barFill.style.transform = `scaleX(${overall.toFixed(4)})`;
  ui.bar.dataset.tone = result && !result.ok ? 'error' : result?.ok ? 'ok' : '';
  ui.bar.parentElement.hidden = !job && !result;
  ui.barMeta.hidden = !job;
  if (job) {
    ui.barStep.textContent = `${STEP_TEXT[job.step]} ${Math.round(job.overall * 100)}%`;
    ui.barBytes.textContent = job.done ? `${formatKb(job.done)} / ${formatKb(job.total)}` : '';
  }
}

// Why Flash is unavailable, for its tooltip
function primaryReason() {
  const current = board();
  if (current.state === 'none') return 'Connect an ST-Link with a module on it';
  if (current.state !== 'ready') return current.reason;
  if (!resolvedPreset()) return 'Choose a module';
  return '';
}

function renderPrimary() {
  let text = 'Flash';
  if (job) text = `${Math.round(job.overall * 100)}%`;
  else if (overriding()) text = 'Hold to flash';
  else if (result && !result.ok) text = 'Retry';
  ui.primaryText.textContent = text;
  const enabled = primaryEnabled();
  ui.primary.disabled = !enabled;
  ui.primary.title = enabled ? (overriding() ? 'Press and hold to flash' : 'Flash (Enter)') : primaryReason();
  ui.primary.classList.toggle('is-hold', enabled && overriding());
  ui.primary.classList.toggle('is-busy', Boolean(job));
  ui.close.disabled = Boolean(job);
  ui.close.title = job ? 'Wait for flashing to finish' : 'Exit (Esc)';

  ui.result.hidden = !result || (result.ok && !result.firstFlash);
  if (result) {
    ui.result.dataset.tone = result.ok ? 'ok' : 'error';
    ui.result.textContent = result.ok ? 'Power-cycle the module' : shortMessage(result.message);
    ui.result.title = result.ok ? 'A blank chip stays in its bootloader until it is power-cycled once' : result.message;
  }
}

function eventText(event) {
  const name = { key: 'Key', encoder: 'Enc', pot: 'Pot', fader: 'Fader', button: 'Key' }[event.kind] || 'Control';
  if (event.type === CONTROL_TYPES.KEY || event.type === CONTROL_TYPES.ENC_PUSH) return `${name} ${event.controlId} ${event.value ? '↓' : '↑'}`;
  if (event.type === CONTROL_TYPES.ENC) return `${name} ${event.controlId} ${event.value > 0 ? '+' : ''}${event.value}`;
  return `${name} ${event.controlId} = ${event.value}`;
}

function renderLive() {
  const status = liveInputStatus();
  ui.live.dataset.tone = { on: 'ok', paused: 'busy', off: 'off', none: 'off' }[status.state] || 'warn';
  ui.live.title = status.text;
  const events = status.state === 'on' ? recentLiveEvents() : [];
  ui.liveEvents.replaceChildren(...events.map((event, index) => {
    const chip = el('span', `flash-live-chip${index === 0 ? ' fresh' : ''}`);
    chip.textContent = eventText(event);
    return chip;
  }));
  ui.liveEvents.hidden = !events.length;
}

function renderHub() {
  const hub = devices.hub;
  const image = hubImage();
  ui.hub.hidden = hub.state === 'none' && hubJob.state !== 'running';
  if (ui.hub.hidden) return;
  const running = hubJob.state === 'running';
  ui.hubDetail.textContent = hub.state === 'bootsel' ? 'BOOTSEL' : `v${hub.version ?? '?'}`;
  ui.hub.title = hub.state === 'bootsel' ? 'Pico in BOOTSEL mode' : `Hub firmware v${hub.version ?? '?'}`;
  if (running) ui.hubBtn.textContent = `${Math.round(hubJob.overall * 100)}%`;
  else if (hubJob.state === 'failed') ui.hubBtn.textContent = 'Retry';
  else ui.hubBtn.textContent = hub.state === 'bootsel' ? 'Install' : hubNeedsInstall() ? 'Update' : 'Up to date';
  ui.hubBtn.title = hubJob.state === 'failed' ? hubJob.message : image && hubNeedsInstall() ? `Install hub v${image.version}` : '';
  ui.hubBtn.disabled = running || !hubNeedsInstall();
  ui.hub.dataset.state = hubJob.state;
  ui.hubRing.style.strokeDashoffset = String(100 - Math.round((running || hubJob.state === 'done' ? hubJob.overall : 0) * 100));
  ui.hubPct.innerHTML = hubJob.state === 'done' ? ICONS.check : '';
}

export function render() {
  if (!panel) return;
  renderBoard();
  renderSelect();
  renderImages();
  renderProgress();
  renderPrimary();
  renderLive();
  renderHub();
  const shadow = state.flashMode ? silhouette() : null;
  silhouetteBadge.classList.toggle('visible', Boolean(shadow));
  silhouetteBadge.title = shadow ? `${moduleName(shadow.preset)} has no 3D model yet` : '';
}

// ---------------------------------------------------------------------------
// Showing the selected module
// ---------------------------------------------------------------------------

async function showSelection() {
  const preset = resolvedPreset();
  // Leaving the hub moves every module; openFlashMode runs this once it settles
  if (!state.flashMode || !preset || preset.name === shownPresetName || state.hubTimeline) return;
  const epoch = ++showEpoch;
  shownPresetName = preset.name;
  endFlashProgress(true);
  finishSilhouetteArc();
  const model = modelForPreset(preset.name);
  try {
    if (model) {
      // Moving off a silhouette reveals it: in place when it was this model
      if (silhouette() && silhouette().record.id !== model.id) await loadModel(model.id);
      if (silhouette()) await hideSilhouette();
      else await loadModel(model.id);
    } else {
      await showSilhouette(preset);
    }
  } catch (error) {
    showError(error);
  }
  if (epoch === showEpoch) requestRender();
}

function clearResult() {
  if (!result) return;
  result = null;
  endFlashProgress(true);
}

// ---------------------------------------------------------------------------
// Flashing
// ---------------------------------------------------------------------------

async function startModuleFlash() {
  if (!primaryEnabled()) return;
  const preset = resolvedPreset();
  const current = board();
  if (preset.name !== shownPresetName) await showSelection();
  const image = images().modules[preset.name];
  clearResult();
  job = { preset, step: 'connect', fraction: 0, overall: 0, done: 0, total: image.size, started: performance.now() };
  setLiveInputPaused(true);
  triggerHaptic(10);
  playUiClickSound('toggle', true);
  appendLog(`Flash ${moduleName(preset)} v${image.version} → ${current.target.chipName} UID ${current.target.uid}`);
  beginFlashProgress(shownTarget());
  render();
  try {
    const outcome = await current.source.flashModule(preset.name, {
      onProgress: ({ step, fraction, done, total }) => {
        if (!job) return;
        const before = STEP_ORDER.slice(0, STEP_ORDER.indexOf(step)).reduce((sum, name) => sum + WEIGHTS[name], 0);
        Object.assign(job, { step, fraction, done: done || 0, total: total || job.total, overall: Math.min(1, before + WEIGHTS[step] * fraction) });
        updateFlashProgress(job);
        requestRender();
      },
      onLog: appendLog,
    });
    result = { ok: true, preset, version: image.version, seconds: (performance.now() - job.started) / 1000, firstFlash: outcome?.firstFlash };
    appendLog(`Done in ${result.seconds.toFixed(1)} s`);
    finishFlashProgress(true);
    playFlashSuccessSound();
    triggerHaptic(12);
  } catch (error) {
    result = { ok: false, step: error.step || job.step, message: error.message, overall: job.overall };
    appendLog(`Failed: ${error.message}`);
    finishFlashProgress(false);
    playFlashErrorSound();
    triggerHaptic(20);
  } finally {
    job = null;
    setLiveInputPaused(false);
    render();
    if (boardUnplugged()) closeFlashMode();
  }
}

export function flashing() {
  return Boolean(job);
}

// ---------------------------------------------------------------------------
// Entering and leaving
// ---------------------------------------------------------------------------

function waitForHubIdle() {
  return new Promise((resolve) => {
    const started = performance.now();
    const check = () => {
      if ((!state.hubTimeline && !state.hubConnected) || performance.now() - started > 4000) resolve();
      else gsap.delayedCall(0.05, check);
    };
    check();
  });
}

export async function openFlashMode() {
  if (state.flashMode || !panel) return;
  if (settingsOpen) setSettingsOpen(false);
  selection = 'auto';
  const fromHub = state.hubConnected;
  if (fromHub) {
    // Focus the board's module first: leaving the hub then lifts it straight
    // into view while the others pull away, with no second slide afterwards
    const preset = resolvedPreset();
    const model = preset && (modelForPreset(preset.name) || closestModel(preset));
    const record = model && loadedModels.get(model.id);
    if (record && record.id !== currentModelId) activateModelRecord(record);
    setHubConnected(false);
  }
  infoWasOpen = infoPaneOpen;
  if (infoPaneOpen) setInfoPaneOpen(false);
  closeAllColorArcs();
  setColorDropdownOpen(false);
  const record = loadedModels.get(currentModelId);
  if (record?.isExploded || (record?.explodeProgress || 0) > 0.005) setRecordExploded(record, false, true);

  state.flashMode = true;
  boardSeen = board().state === 'ready';
  shownPresetName = shownTarget()?.preset?.name || null;
  document.body.classList.add('flash-mode');
  panel.classList.add('open');
  panel.setAttribute('aria-hidden', 'false');
  panel.inert = false;
  toggleBtn.classList.add('active');
  toggleBtn.setAttribute('aria-expanded', 'true');
  // The panel slides in while the hub lets go; leaving the hub frames the camera
  setFlashPanelViewOffset(true);
  if (!fromHub) setCameraPreset('hero', true);
  playUiClickSound('drawer', true);
  render();
  (ui.primary.disabled ? ui.select : ui.primary).focus({ preventScroll: true });
  if (fromHub) await waitForHubIdle();
  await showSelection();
}

export async function closeFlashMode() {
  if (!state.flashMode || job) {
    if (job) {
      ui.primary.classList.remove('nudge');
      void ui.primary.offsetWidth;
      ui.primary.classList.add('nudge');
    }
    return;
  }
  holdTween?.kill();
  hold.value = 0;
  ui.primary.style.setProperty('--hold', '0');
  showEpoch++;
  shownPresetName = null;
  result = null;
  endFlashProgress(true);
  state.flashMode = false;
  document.body.classList.remove('flash-mode');
  document.body.classList.add('flash-exit');
  gsap.delayedCall(0.4, () => document.body.classList.remove('flash-exit'));
  panel.classList.remove('open');
  panel.setAttribute('aria-hidden', 'true');
  if (panel.contains(document.activeElement)) toggleBtn.focus({ preventScroll: true });
  panel.inert = true;
  toggleBtn.classList.remove('active');
  toggleBtn.setAttribute('aria-expanded', 'false');
  setFlashPanelViewOffset(false);
  playUiClickSound('drawer', false);
  silhouetteBadge.classList.remove('visible');
  await hideSilhouette();
  if (infoWasOpen && !state.flashMode) setInfoPaneOpen(true);
  infoWasOpen = false;
}

function boardUnplugged() {
  return state.flashMode && boardSeen && (board().state === 'none' || board().state === 'no-target');
}

function onKey(event) {
  if (!state.flashMode || event.defaultPrevented || settingsOpen) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeFlashMode();
    return;
  }
  if (event.key !== 'Enter' || event.repeat) return;
  const focus = document.activeElement;
  if (focus?.closest?.('button, a, input, select, textarea, summary')) return;
  event.preventDefault();
  if (overriding()) ui.primary.focus({ preventScroll: true });
  else startModuleFlash();
}

// Runs once from device/index.js
export function setupFlashMode(overlay) {
  const topControls = document.getElementById('top-left-controls');
  topControls?.append(buildToggle());
  overlay.append(buildPanel(), buildSilhouetteBadge());
  window.addEventListener('keydown', onKey);
  onDevicesChange(() => {
    if (state.flashMode && board().state === 'ready') boardSeen = true;
    // Unplugged: straight back to the viewer (after a running flash has failed)
    if (boardUnplugged() && !job) {
      closeFlashMode();
      return;
    }
    if (state.flashMode && selection === 'auto') showSelection();
    requestRender();
  });
  onLiveStatusChange(requestRender);
  onHubJobChange(requestRender);
  render();
}

export function flashToggleButton() {
  return toggleBtn;
}
