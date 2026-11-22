// AR: put modules on a real table through the phone's camera and join them
// however you like. Modules come from a carousel along the bottom: drag one up
// onto the table, or tap it to add it beside the last. With WebXR (Android
// Chrome) the table sits on a surface the phone finds; elsewhere (iOS Safari)
// a virtual table is drawn over the live camera feed. Opens over the viewer,
// which stops drawing while it is up; the AR scene borrows its renderer.
import { Color } from 'three';
import { playUiClickSound } from '../audio/ui.js';
import { closeAllColorArcs } from '../colors/arc-picker.js';
import { setColorDropdownOpen } from '../colors/dropdown.js';
import { container } from '../core/dom.js';
import { invalidateShadows, renderer, scene } from '../core/scene.js';
import { motionReduced } from '../core/motion.js';
import { escapeHtml, triggerHaptic } from '../core/util.js';
import { setHubConnected } from '../hub/connect.js';
import { loadedModels } from '../models/carousel.js';
import { MODELS } from '../models/manifest.js';
import { ensureModelReady } from '../models/preload.js';
import { state } from '../state.js';
import { playAlign, playLift, playRefuse, playRemove, playSeat } from '../studio/cues.js';
import { loadCatalog } from '../studio/stage/assets.js';
import { glyph } from '../studio/ui/glyph.js';
import { Toasts } from '../studio/ui/toasts.js';
import { onDebugModeChange } from '../ui/debug.js';
import { setInfoPaneOpen } from '../ui/info-pane.js';
import { bounds, fits, groupCount, joins, nextSpot, resolve, SNAP_M } from './board.js';
import { ArStage } from './stage.js';

const LAYOUT_KEY = 'macropad-ar-layout';
// The hub polls at most sixteen modules
const MAX_MODULES = 16;
// A finger lifts a module this far above itself so it stays in sight
const TOUCH_REACH = 56;
const DRAG_START_PX = 8;
const CLOSE_MS = 320;

let root;
let stage = null;
let toasts;
let xrSupported = false;
let session = null;
let stream = null;
let pieces = [];
let nextKey = 1;
let carry = null;
let pending = null;
let closeTimer = 0;
let designRows = [];
let linkCount = 0;
let surface = 'searching';
const pointers = new Map();
let pinch = null;
let viewDrag = null;
let restored = false;
const saved = { clearColor: new Color(), clearAlpha: 0 };

const $ = (selector) => root.querySelector(selector);
const entryFor = (id) => MODELS.find((model) => model.id === id);
const pieceOf = (key) => pieces.find((p) => p.key === key);
const others = (key) => pieces.filter((p) => p.key !== key);
const pointFrom = (e) => ({ x: e.clientX, y: e.clientY - (e.pointerType === 'touch' ? TOUCH_REACH : 0) });

// ------------------------------------------------------------------ layout
function saveLayout() {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(pieces.map(({ id, x, z, rot }) => ({ id, x, z, rot }))));
  } catch {
    // A convenience: the layout is rebuilt next time if it can't be kept
  }
}

function readLayout() {
  try {
    const list = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '[]');
    return Array.isArray(list) ? list.filter((p) => entryFor(p?.id) && Number.isFinite(p.x) && Number.isFinite(p.z)) : [];
  } catch {
    return [];
  }
}

function makePiece(record, at = { x: 0, z: 0 }, rot = 0) {
  return { key: `m${nextKey++}`, id: record.id, x: at.x, z: at.z, rot: rot | 0, w: record.flat.size.x, d: record.flat.size.z };
}

async function restoreLayout() {
  if (restored) return;
  restored = true;
  for (const item of readLayout().slice(0, MAX_MODULES)) {
    try {
      const record = await ensureModelReady(item.id);
      const piece = makePiece(record, item, item.rot);
      if (!fits(piece, pieces)) continue;
      pieces.push(piece);
      stage.add(piece, record);
    } catch {
      // A module that no longer loads is left out
    }
  }
  refresh();
}

// Joins, the status line and the buttons after any change
function refresh({ quiet = false } = {}) {
  const links = joins(pieces);
  stage.setJoins(links);
  if (!quiet && links.length > linkCount) triggerHaptic(12);
  linkCount = links.length;
  const box = bounds(pieces);
  stage.fitShadow(box);
  if (box && !carry && !stage.inView(box)) stage.frame(box);
  $('#ar-clear').disabled = pieces.length === 0;
  root.classList.toggle('has-modules', pieces.length > 0);
  syncStatus(links);
  saveLayout();
}

function syncStatus(links = joins(pieces)) {
  let text;
  let tone = '';
  if (!stage.surfaceLocked) {
    text = surface === 'found' ? 'Surface found · hold steady' : 'Move your phone slowly over a table or floor';
    tone = 'busy';
  } else if (!pieces.length) {
    text = 'Drag a module onto the table';
  } else {
    const groups = groupCount(pieces, links);
    const count = `${pieces.length} module${pieces.length === 1 ? '' : 's'}`;
    if (pieces.length === 1) text = count;
    else if (groups === 1) [text, tone] = [`${count} · all joined`, 'ok'];
    else text = `${count} · ${groups} groups`;
  }
  $('#ar-status-text').textContent = text;
  $('#ar-status').dataset.tone = tone;
  root.classList.toggle('searching', !stage.surfaceLocked);
}

// ---------------------------------------------------------------- carousel
function rowsFor(entry, index) {
  if (entry.rows) return entry.rows;
  return designRows.find((d) => d.number === index + 1)?.rows ?? designRows.find((d) => d.name === entry.name)?.rows ?? null;
}

function buildCarousel() {
  const list = $('#ar-carousel');
  list.replaceChildren(
    ...MODELS.map((entry, index) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'ar-card';
      card.dataset.id = entry.id;
      card.setAttribute('role', 'listitem');
      card.setAttribute('aria-label', `${entry.name}, ${entry.detail}. Tap to add, or drag onto the table.`);
      const rows = rowsFor(entry, index);
      card.innerHTML = `
        <span class="ar-card-art">${rows ? glyph(rows) : ''}</span>
        <span class="ar-card-name">${escapeHtml(entry.name)}</span>
        <span class="ar-card-detail">${escapeHtml(entry.detail || '')}</span>`;
      card.classList.toggle('loading', !loadedModels.has(entry.id));
      return card;
    }),
  );
}

function syncCardAvailability() {
  root.querySelectorAll('.ar-card').forEach((card) => card.classList.toggle('loading', !loadedModels.has(card.dataset.id)));
}

// ----------------------------------------------------------------- carrying
function trayTop() {
  return $('.ar-tray').getBoundingClientRect().top;
}

// The XR table settles on the found surface the first time it's needed
function ensureSurface() {
  if (stage.surfaceLocked) return true;
  if (stage.lockSurface()) return true;
  toasts.show('Point at a table or the floor first');
  return false;
}

async function beginNewCarry(id, e) {
  const entry = entryFor(id);
  if (!entry) return;
  if (pieces.length >= MAX_MODULES) {
    toasts.show(`The hub takes up to ${MAX_MODULES} modules`);
    return;
  }
  carry = { pointerId: e.pointerId, id, fresh: true, piece: null, verdict: null, overTray: true, snapTo: null, grab: { x: 0, z: 0 } };
  root.classList.add('carrying');
  showChip(entry, e);
  playLift('key', 0);
  triggerHaptic(6);
  try {
    const record = await ensureModelReady(id);
    if (!carry || carry.id !== id) return;
    carry.record = record;
    syncCardAvailability();
    moveCarry(carry.lastEvent ?? e);
  } catch {
    cancelCarry();
    toasts.show(`${entry.name} could not be loaded`, { tone: 'bad' });
  }
}

function beginMoveCarry(key, e, startPoint) {
  const piece = pieceOf(key);
  if (!piece) return;
  const grabAt = startPoint && stage.tablePoint(startPoint.x, startPoint.y);
  carry = {
    pointerId: e.pointerId,
    id: piece.id,
    key,
    fresh: false,
    origin: { ...piece },
    piece: { ...piece },
    verdict: { valid: true, snapped: false },
    overTray: false,
    snapTo: null,
    grab: grabAt ? { x: grabAt.x - piece.x, z: grabAt.z - piece.z } : { x: 0, z: 0 },
  };
  stage.select(null);
  syncSelection();
  stage.carry(key);
  root.classList.add('carrying', 'moving');
  playLift('key', 0);
  triggerHaptic(6);
}

function moveCarry(e) {
  if (!carry) return;
  carry.lastEvent = { clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType, pointerId: e.pointerId };
  const overTray = e.clientY > trayTop();
  carry.overTray = overTray;
  root.classList.toggle('over-tray', overTray);
  moveChip(e);
  const point = pointFrom(e);
  const at = !overTray && stage.tablePoint(point.x, point.y);

  if (carry.fresh) {
    const visible = Boolean(at) && Boolean(carry.record);
    $('#ar-drag-chip').hidden = visible;
    const instance = carry.piece && stage.instances.get(carry.piece.key);
    if (!visible) {
      if (instance) instance.holder.visible = false;
      stage.hideFootprint();
      return;
    }
    if (!carry.piece) {
      if (!ensureSurface()) return;
      carry.piece = makePiece(carry.record, at);
      stage.add(carry.piece, carry.record, { carried: true });
    } else if (instance) {
      instance.holder.visible = true;
    }
    stage.carry(carry.piece.key);
  }

  if (!at) {
    if (!carry.fresh && overTray) stage.showFootprint(carry.piece, 'remove');
    return;
  }
  const held = { ...carry.piece, x: at.x - carry.grab.x, z: at.z - carry.grab.z };
  const verdict = resolve(held, others(carry.piece.key));
  carry.verdict = verdict;
  carry.piece = { ...held, x: verdict.x, z: verdict.z };
  stage.place(carry.piece);
  stage.showFootprint(carry.piece, verdict.valid ? (verdict.snapped ? 'snapped' : 'free') : 'invalid');
  if (verdict.snapped && verdict.to !== carry.snapTo) {
    playAlign(0);
    triggerHaptic(4);
  }
  carry.snapTo = verdict.snapped ? verdict.to : null;
}

function endCarry() {
  if (!carry) return;
  const done = carry;
  carry = null;
  root.classList.remove('carrying', 'moving', 'over-tray');
  $('#ar-drag-chip').hidden = true;
  stage.hideFootprint();
  const placed = done.piece && stage.instances.has(done.piece.key);

  if (done.fresh) {
    if (!placed) return;
    if (done.overTray || !done.verdict?.valid) {
      stage.remove(done.piece.key);
      if (!done.overTray) playRefuse(0);
      return;
    }
    pieces.push(done.piece);
    stage.drop(done.piece);
    refresh();
    return;
  }

  if (done.overTray) {
    removePieces([done.key]);
    return;
  }
  if (!done.verdict?.valid) {
    stage.drop(done.origin);
    playRefuse(0);
    triggerHaptic(18);
    return;
  }
  Object.assign(pieceOf(done.key), { x: done.piece.x, z: done.piece.z });
  stage.drop(done.piece);
  refresh();
}

function cancelCarry() {
  if (!carry) return;
  const done = carry;
  carry = null;
  root.classList.remove('carrying', 'moving', 'over-tray');
  $('#ar-drag-chip').hidden = true;
  stage.hideFootprint();
  if (done.fresh && done.piece) stage.remove(done.piece.key);
  else if (!done.fresh) stage.drop(done.origin);
}

function showChip(entry, e) {
  const chip = $('#ar-drag-chip');
  chip.textContent = entry.name;
  chip.hidden = false;
  moveChip(e);
}
function moveChip(e) {
  $('#ar-drag-chip').style.translate = `calc(${e.clientX}px - 50%) calc(${e.clientY - TOUCH_REACH}px - 100%)`;
}

// --------------------------------------------------------------- tap to add
async function addByTap(id) {
  const entry = entryFor(id);
  if (!entry) return;
  if (pieces.length >= MAX_MODULES) {
    toasts.show(`The hub takes up to ${MAX_MODULES} modules`);
    return;
  }
  if (!ensureSurface()) return;
  let record;
  try {
    record = await ensureModelReady(id);
  } catch {
    toasts.show(`${entry.name} could not be loaded`, { tone: 'bad' });
    return;
  }
  syncCardAvailability();
  if (!state.arOpen) return;
  const centre = stage.mode === 'camera'
    ? { x: stage.orbit.target.x, z: stage.orbit.target.z }
    : stage.tablePoint(window.innerWidth / 2, window.innerHeight * 0.45) ?? { x: 0, z: 0 };
  const piece = makePiece(record);
  Object.assign(piece, nextSpot(piece, pieces, centre));
  pieces.push(piece);
  stage.add(piece, record, { from: { x: piece.x, z: piece.z } });
  playLift('key', 0);
  triggerHaptic(6);
  refresh();
}

// ---------------------------------------------------------------- selection
function syncSelection() {
  const piece = stage.selected && pieceOf(stage.selected);
  const bar = $('#ar-selection');
  bar.hidden = !piece;
  root.classList.toggle('has-selection', Boolean(piece));
  if (!piece) return;
  const entry = entryFor(piece.id);
  $('#ar-selection-name').textContent = entry?.name ?? 'Module';
  $('#ar-selection-detail').textContent = entry?.detail ?? '';
}

function select(key) {
  stage.select(key);
  syncSelection();
}

function rotateSelected() {
  const piece = stage.selected && pieceOf(stage.selected);
  if (!piece) return;
  const turned = { ...piece, rot: (piece.rot + 1) % 4 };
  const verdict = fits(turned, pieces) ? { x: turned.x, z: turned.z, valid: true } : resolve(turned, pieces, SNAP_M * 1.5);
  if (!verdict.valid) {
    playRefuse(0);
    triggerHaptic(18);
    toasts.show('No room to turn it here');
    return;
  }
  Object.assign(piece, { rot: turned.rot, x: verdict.x, z: verdict.z });
  stage.place(piece);
  playUiClickSound('toggle', true);
  triggerHaptic(5);
  refresh();
}

function removePieces(keys, message) {
  const gone = pieces.filter((p) => keys.includes(p.key));
  if (!gone.length) return;
  pieces = pieces.filter((p) => !keys.includes(p.key));
  gone.forEach((p) => stage.remove(p.key));
  syncSelection();
  playRemove(0);
  triggerHaptic(10);
  refresh({ quiet: true });
  const name = gone.length === 1 ? entryFor(gone[0].id)?.name ?? 'module' : `${gone.length} modules`;
  toasts.show(message ?? `Removed ${name}`, { action: 'Undo', onAction: () => restorePieces(gone) });
}

function restorePieces(list) {
  for (const piece of list) {
    const record = loadedModels.get(piece.id);
    if (!record || pieces.length >= MAX_MODULES || !fits(piece, pieces)) continue;
    pieces.push(piece);
    stage.add(piece, record);
  }
  refresh();
}

// ----------------------------------------------------------------- gestures
function onTouchDown(e) {
  if (!state.arOpen || carry) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  e.currentTarget.setPointerCapture?.(e.pointerId);
  if (pointers.size === 2) {
    pending = null;
    viewDrag = null;
    const [a, b] = [...pointers.values()];
    pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), angle: Math.atan2(b.y - a.y, b.x - a.x), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    return;
  }
  if (pointers.size > 2) return;
  const key = stage.pick(e.clientX, e.clientY);
  pending = { key, pointerId: e.pointerId, x: e.clientX, y: e.clientY, point: pointFrom(e) };
}

function onTouchMove(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pointers.size >= 2) {
    stage.orbitGoal = null;
    const [a, b] = [...pointers.values()];
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const twist = Math.atan2(Math.sin(angle - pinch.angle), Math.cos(angle - pinch.angle));
    if (stage.mode === 'camera') {
      const orbit = stage.orbit;
      orbit.distance = Math.min(2.4, Math.max(0.18, orbit.distance * (pinch.distance / Math.max(distance, 1))));
      orbit.yaw += twist;
      // Two fingers moving together slide the view across the table
      const perPixel = (2 * orbit.distance * Math.tan((stage.camera.fov * Math.PI) / 360)) / window.innerHeight;
      const dx = (mid.x - pinch.mid.x) * perPixel;
      const dy = (mid.y - pinch.mid.y) * perPixel / Math.max(Math.sin(orbit.pitch), 0.3);
      orbit.target.x -= dx * Math.cos(orbit.yaw) + dy * Math.sin(orbit.yaw);
      orbit.target.z -= -dx * Math.sin(orbit.yaw) + dy * Math.cos(orbit.yaw);
    } else {
      stage.table.rotation.y -= twist;
    }
    Object.assign(pinch, { distance, angle, mid });
    return;
  }
  if (pending && pending.pointerId === e.pointerId) {
    if (Math.hypot(e.clientX - pending.x, e.clientY - pending.y) < DRAG_START_PX) return;
    if (pending.key) {
      const { key, point } = pending;
      pending = null;
      beginMoveCarry(key, e, point);
      moveCarry(e);
    } else {
      viewDrag = { x: pending.x, y: pending.y };
      pending = null;
    }
  }
  if (viewDrag && stage.mode === 'camera') {
    stage.orbitGoal = null;
    const orbit = stage.orbit;
    orbit.yaw -= (e.clientX - viewDrag.x) * 0.008;
    orbit.pitch = Math.min(1.45, Math.max(0.25, orbit.pitch + (e.clientY - viewDrag.y) * 0.006));
    viewDrag = { x: e.clientX, y: e.clientY };
  }
}

function onTouchUp(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (pending && pending.pointerId === e.pointerId) {
    const { key } = pending;
    pending = null;
    if (e.type === 'pointercancel') return;
    // A tap picks a module, or puts it down again
    const next = key && key !== stage.selected ? key : null;
    if (next || stage.selected) playUiClickSound('toggle', Boolean(next));
    if (next) triggerHaptic(5);
    select(next);
    if (!next && !stage.surfaceLocked) ensureSurface();
  }
  if (!pointers.size) viewDrag = null;
}

function onCardDown(e) {
  const card = e.target.closest('.ar-card');
  if (!card || carry || (e.pointerType === 'mouse' && e.button !== 0)) return;
  pending = { card, id: card.dataset.id, pointerId: e.pointerId, x: e.clientX, y: e.clientY, fromTray: true };
}

function onWindowMove(e) {
  if (carry && e.pointerId === carry.pointerId) {
    moveCarry(e);
    return;
  }
  if (!pending?.fromTray || pending.pointerId !== e.pointerId) return;
  const dx = e.clientX - pending.x;
  const dy = e.clientY - pending.y;
  // Up out of the carousel picks the module up; sideways scrolls it
  const lifting = -dy > DRAG_START_PX && -dy > Math.abs(dx) * 0.8;
  const mouseDrag = e.pointerType === 'mouse' && Math.hypot(dx, dy) > DRAG_START_PX;
  if (lifting || mouseDrag) {
    const { id } = pending;
    pending = null;
    beginNewCarry(id, e);
  } else if (Math.abs(dx) > DRAG_START_PX * 1.5) {
    pending = null;
  }
}

function onWindowUp(e) {
  if (carry && e.pointerId === carry.pointerId) {
    if (e.type === 'pointercancel') cancelCarry();
    else endCarry();
    return;
  }
  if (pending?.fromTray && pending.pointerId === e.pointerId) {
    const { id } = pending;
    pending = null;
    if (e.type !== 'pointercancel') addByTap(id);
  }
}

// ------------------------------------------------------------------ opening
async function startCamera() {
  const video = $('#ar-video');
  if (!navigator.mediaDevices?.getUserMedia) {
    return window.isSecureContext ? 'This browser has no camera access' : 'The camera needs a secure (https) page';
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
    if (!state.arOpen) {
      stopCamera();
      return null;
    }
    video.srcObject = stream;
    await video.play().catch(() => {});
    root.classList.add('camera-live');
    return null;
  } catch (error) {
    return error?.name === 'NotAllowedError' ? 'Camera access was blocked' : 'The camera could not start';
  }
}

function stopCamera() {
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  const video = root && $('#ar-video');
  if (video) video.srcObject = null;
  root?.classList.remove('camera-live');
}

function requestXR() {
  return navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['hit-test'],
    optionalFeatures: ['dom-overlay'],
    domOverlay: { root },
  });
}

export async function openAR() {
  if (state.arOpen || state.studioOpen) return;
  // Asked for first, while the tap still counts as the user's gesture
  const xrRequest = xrSupported ? requestXR().catch(() => null) : null;
  if (state.hubConnected) setHubConnected(false);
  closeAllColorArcs();
  setColorDropdownOpen(false);
  setInfoPaneOpen(false);
  clearTimeout(closeTimer);
  state.arOpen = true;
  window.dispatchEvent(new Event('macropad:ar-change'));
  stage ??= createStage();
  stage.reduceMotion = motionReduced();
  renderer.getClearColor(saved.clearColor);
  saved.clearAlpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.needsUpdate = true;
  root.hidden = false;
  requestAnimationFrame(() => document.body.classList.add('ar-open'));
  playUiClickSound('drawer', true);
  buildCarousel();
  surface = 'searching';

  session = xrRequest ? await xrRequest : null;
  if (session && !session.domOverlayState) {
    // No interface over the camera without a DOM overlay: use the camera feed instead
    await session.end().catch(() => {});
    session = null;
  }
  if (!state.arOpen) {
    await session?.end().catch(() => {});
    return;
  }
  if (session) {
    root.classList.add('xr');
    session.addEventListener('end', onSessionEnd);
    try {
      await stage.startXR(session);
      $('#ar-rescan').hidden = false;
      renderer.setAnimationLoop((time, frame) => stage.update(frame));
    } catch {
      session.removeEventListener('end', onSessionEnd);
      await session.end().catch(() => {});
      session = null;
      root.classList.remove('xr');
    }
  }
  if (!session) {
    stage.setMode('camera');
    $('#ar-rescan').hidden = true;
    $('#ar-canvas').append(renderer.domElement);
    stage.resize(window.innerWidth, window.innerHeight);
    renderer.setAnimationLoop(() => stage.update());
    startCamera().then((problem) => {
      if (problem && state.arOpen) toasts.show(`${problem} · building on a virtual table`, { timeout: 5200 });
    });
    if (pieces.length) stage.frame(bounds(pieces), { instant: true });
  }
  syncStatus();
  await restoreLayout();
  $('#ar-close').focus({ preventScroll: true });
}

function onSessionEnd() {
  session?.removeEventListener('end', onSessionEnd);
  session = null;
  stage?.stopXR();
  closeAR();
}

export function closeAR() {
  if (!state.arOpen) return;
  cancelCarry();
  pending = null;
  pinch = null;
  viewDrag = null;
  pointers.clear();
  select(null);
  if (session) {
    // The session's end event comes back here once XR has let go
    session.end().catch(() => onSessionEnd());
    return;
  }
  renderer.setAnimationLoop(null);
  stopCamera();
  if (renderer.domElement.parentElement !== container) container.append(renderer.domElement);
  renderer.setClearColor(saved.clearColor, saved.clearAlpha);
  invalidateShadows();
  root.classList.remove('xr');
  state.arOpen = false;
  window.dispatchEvent(new Event('macropad:ar-change'));
  document.body.classList.remove('ar-open');
  playUiClickSound('drawer', false);
  closeTimer = setTimeout(() => (root.hidden = true), CLOSE_MS);
  document.getElementById('ar-toggle')?.focus({ preventScroll: true });
}

function createStage() {
  const created = new ArStage(renderer, scene.environment);
  created.onSurface = (next) => {
    surface = next;
    if (next === 'locked') {
      triggerHaptic(10);
      playUiClickSound('toggle', true);
    }
    syncStatus();
  };
  created.onSeat = (key) => {
    const piece = pieceOf(key);
    if (piece) playSeat('key', 0, 1);
  };
  return created;
}

// ------------------------------------------------------------------- setup
function syncToggle() {
  const toggle = document.getElementById('ar-toggle');
  if (!toggle) return;
  const touch = window.matchMedia?.('(pointer: coarse)').matches;
  toggle.hidden = !(xrSupported || touch || state.debugMode);
}

// Runs once from main.js
export function setupAR() {
  root = document.getElementById('ar');
  const toggle = document.getElementById('ar-toggle');
  if (!root || !toggle) return;
  // The desktop app has no camera to put modules in front of
  if (__DESKTOP_APP__) {
    toggle.remove();
    return;
  }
  toasts = new Toasts($('#ar-toasts'));
  syncToggle();
  window.matchMedia?.('(pointer: coarse)').addEventListener?.('change', syncToggle);
  onDebugModeChange(syncToggle);
  navigator.xr?.isSessionSupported?.('immersive-ar').then((ok) => {
    xrSupported = Boolean(ok);
    syncToggle();
  }).catch(() => {});
  loadCatalog().then((catalog) => (designRows = catalog.modules)).catch(() => {});

  toggle.addEventListener('click', () => {
    triggerHaptic(5);
    openAR();
  });
  $('#ar-close').addEventListener('click', () => {
    triggerHaptic(5);
    closeAR();
  });
  $('#ar-rescan').addEventListener('click', () => {
    triggerHaptic(5);
    select(null);
    stage?.rescan();
  });
  $('#ar-clear').addEventListener('click', () => {
    if (!pieces.length) return;
    select(null);
    removePieces(pieces.map((p) => p.key), 'Cleared the table');
  });
  $('#ar-rotate').addEventListener('click', rotateSelected);
  $('#ar-remove').addEventListener('click', () => stage?.selected && removePieces([stage.selected]));
  $('#ar-deselect').addEventListener('click', () => select(null));

  const touch = $('#ar-touch');
  touch.addEventListener('pointerdown', onTouchDown);
  touch.addEventListener('pointermove', onTouchMove);
  touch.addEventListener('pointerup', onTouchUp);
  touch.addEventListener('pointercancel', onTouchUp);
  touch.addEventListener('wheel', (e) => {
    if (stage?.mode !== 'camera') return;
    e.preventDefault();
    stage.orbitGoal = null;
    stage.orbit.distance = Math.min(2.4, Math.max(0.18, stage.orbit.distance * Math.exp(e.deltaY * 0.0015)));
  }, { passive: false });

  $('#ar-carousel').addEventListener('pointerdown', onCardDown);
  // Keyboard and screen readers add with a click; pointers come through onWindowUp
  $('#ar-carousel').addEventListener('click', (e) => {
    const card = e.target.closest('.ar-card');
    if (card && e.detail === 0) addByTap(card.dataset.id);
  });
  window.addEventListener('pointermove', onWindowMove);
  window.addEventListener('pointerup', onWindowUp);
  window.addEventListener('pointercancel', onWindowUp);
  // A module being carried out of the carousel must not scroll it
  root.addEventListener('touchmove', (e) => {
    if (carry) e.preventDefault();
  }, { passive: false });

  window.addEventListener('resize', () => {
    if (state.arOpen && stage?.mode === 'camera') stage.resize(window.innerWidth, window.innerHeight);
  });
  window.addEventListener('macropad:setting-change', (e) => {
    if (e.detail === 'reduceMotion' && stage) stage.reduceMotion = motionReduced();
  });
  document.addEventListener('keydown', (e) => {
    if (!state.arOpen) return;
    if (e.key === 'Escape') {
      if (carry) cancelCarry();
      else if (stage?.selected) select(null);
      else closeAR();
      e.preventDefault();
      e.stopImmediatePropagation();
    } else if ((e.key === 'r' || e.key === 'R') && stage?.selected) {
      rotateSelected();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && stage?.selected) {
      removePieces([stage.selected]);
    }
  }, true);

  if (import.meta.env.DEV) {
    window.__ar = { get stage() { return stage; }, get pieces() { return pieces; }, open: openAR, close: closeAR };
  }
}
