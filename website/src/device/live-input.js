// Mirrors real controls on the models: the ST-Link board's reports (plan §8.4)
// move the module on screen, and the hub's MIDI (plan §11) moves the module at
// that bus address. Both drive the same parts the pointer gestures do.
import { gsap } from 'gsap';
import { playEncoderDetentSound, playFaderSlideGrain, playPotentiometerGrain } from '../audio/controls.js';
import { DEG2RAD } from '../core/util.js';
import { hubAttachedIds } from '../hub/layout.js';
import { controlRange, setControlOffset } from '../interaction/control-values.js';
import { pressKey, releaseKey } from '../interaction/gestures.js';
import { currentModelId, loadedModels } from '../models/carousel.js';
import { partStates } from '../models/interactive-parts.js';
import { state } from '../state.js';
import { devices, onDevicesChange, onHubInput, onLiveInput } from './devices.js';
import { modelForAddress } from './hub-modules.js';
import { CONTROL_TYPES, moduleName, presetByName } from './presets.js';
import { controlMapForRecord, shownTarget } from './target.js';

// EC11E18244AU: 36 detents per turn (ADR 0002)
const ENCODER_DETENT = 10 * DEG2RAD;
const RECENT = 6;
// Relative encoder CCs are binary offset (firmware/pico/config/midi_config.h)
const MIDI_ENC_CENTER = 64;

const listeners = new Set();
const recent = [];
const tweens = new WeakMap();
let paused = false;
let boardLive = false;
const drivenNodes = new Set();
const pendingSounds = new Set();
const hubControlMaps = new WeakMap();

// A lost connection must never leave a key held down on screen.
function clearLiveInput() {
  for (const node of drivenNodes) {
    const part = partStates.get(node);
    tweens.get(node)?.kill();
    if (!part) continue;
    if (part.isPressed) releaseKey(node, part);
  }
  drivenNodes.clear();
  pendingSounds.forEach((tween) => tween.kill());
  pendingSounds.clear();
  recent.length = 0;
}
function refreshLiveInput() {
  const on = liveInputStatus().state === 'on';
  if ((boardLive && !on) || !state.liveInput) clearLiveInput();
  boardLive = on;
  notify();
}

// What the panel shows: 'on' | 'off' | 'unsupported' | 'mismatch' | 'paused' | 'none'
export function liveInputStatus() {
  const board = devices.module;
  if (!state.liveInput) return { state: 'off', text: 'Off in Settings' };
  if (board.state !== 'ready') return { state: 'none', text: 'Connect a board' };
  if (!board.target.liveState) return { state: 'unsupported', text: 'Not supported by this firmware' };
  if (paused) return { state: 'paused', text: 'Paused while flashing' };
  if (shownTarget()?.kind === 'silhouette') return { state: 'unsupported', text: 'No 3D model to move' };
  const running = board.target.onChip?.preset;
  if (!running) return { state: 'unsupported', text: 'No module firmware yet' };
  const shown = shownTarget()?.preset;
  if (shown?.name !== running) {
    const preset = presetByName(running);
    return { state: 'mismatch', text: `The board runs ${preset ? moduleName(preset) : 'other firmware'}` };
  }
  return { state: 'on', text: 'On' };
}

export function recentLiveEvents() {
  return recent;
}

export function onLiveStatusChange(listener) {
  listeners.add(listener);
}

function notify() {
  listeners.forEach((listener) => listener());
}

// Flashing resets the board; reports start again once it is back
export function setLiveInputPaused(value) {
  paused = Boolean(value);
  refreshLiveInput();
}

function tweenOffset(node, part, to, duration) {
  const proxy = { value: part.controlOffset || 0 };
  tweens.get(node)?.kill();
  tweens.set(node, gsap.to(proxy, {
    value: to,
    duration,
    ease: 'power2.out',
    onUpdate: () => setControlOffset(node, part, proxy.value),
  }));
}

function absoluteOffset(part, value) {
  const [min, max] = controlRange(part.definition);
  const t = Math.max(0, Math.min(127, value)) / 127;
  // Knobs turn clockwise as the value rises; three.js +Y turns them anticlockwise
  return part.definition.type === 'pot' ? max - t * (max - min) : min + t * (max - min);
}

// Moves one control; false when the report does not fit the part
function drive(node, part, event) {
  drivenNodes.add(node);
  const type = part.definition.type;

  if (event.type === CONTROL_TYPES.KEY && (type === 'key' || type === 'button')) {
    if (event.value) pressKey(node, part);
    else releaseKey(node, part);
  } else if (event.type === CONTROL_TYPES.ENC && type === 'encoder') {
    const delta = Math.max(-127, Math.min(127, event.value | 0));
    const steps = Math.min(Math.abs(delta), 4);
    for (let i = 0; i < steps; i++) {
      const sound = gsap.delayedCall(i * 0.03, () => {
        pendingSounds.delete(sound);
        playEncoderDetentSound(part.definition, Math.sign(delta), node);
      });
      pendingSounds.add(sound);
    }
    tweenOffset(node, part, (part.controlOffset || 0) - delta * ENCODER_DETENT, Math.min(0.08 * Math.abs(delta), 0.35));
  } else if ((event.type === CONTROL_TYPES.POT && type === 'pot') || (event.type === CONTROL_TYPES.FADER && type === 'fader')) {
    const to = absoluteOffset(part, event.value);
    const from = part.controlOffset || 0;
    if (type === 'pot') playPotentiometerGrain(part.definition, to - from, node);
    else playFaderSlideGrain(Math.min(Math.abs(to - from) / 0.004, 3), node, part.definition);
    tweenOffset(node, part, to, 0.14);
  } else {
    return false;
  }
  return true;
}

function apply(event) {
  const status = liveInputStatus();
  if (status.state !== 'on') return;
  const node = shownTarget().controlNodes.get(event.controlId);
  const part = node && partStates.get(node);
  if (!part || !drive(node, part, event)) return;

  recent.unshift({ ...event, kind: part.definition.type, at: performance.now() });
  recent.length = Math.min(recent.length, RECENT);
  notify();
}

// The model a hub report moves: in the hub view, Macropad N while it is on
// the bus; outside it, the module on screen when that is Macropad N
function hubRecord(addr) {
  const model = modelForAddress(addr);
  const record = model && loadedModels.get(model.id);
  if (!record) return null;
  if (state.hubConnected) return hubAttachedIds.has(record.id) ? record : null;
  return record.id === currentModelId && shownTarget()?.kind === 'model' ? record : null;
}

// A MIDI note or CC as the bus report it came from: the part says which type
function hubEvent(input, type) {
  const { controlId, value } = input;
  if (input.kind === 'note') return { controlId, type: type === 'encoder' ? CONTROL_TYPES.ENC_PUSH : CONTROL_TYPES.KEY, value };
  if (type === 'encoder') return { controlId, type: CONTROL_TYPES.ENC, value: value - MIDI_ENC_CENTER };
  if (type === 'pot') return { controlId, type: CONTROL_TYPES.POT, value };
  if (type === 'fader') return { controlId, type: CONTROL_TYPES.FADER, value };
  return null;
}

function applyHub(input) {
  if (!state.liveInput || paused) return;
  const record = hubRecord(input.addr);
  if (!record) return;
  if (!hubControlMaps.has(record)) hubControlMaps.set(record, controlMapForRecord(record));
  const node = hubControlMaps.get(record).get(input.controlId);
  const part = node && partStates.get(node);
  const event = part && hubEvent(input, part.definition.type);
  if (event) drive(node, part, event);
}

// Runs once from device/index.js
export function setupLiveInput() {
  onLiveInput(apply);
  onHubInput(applyHub);
  let session = devices.module.session;
  let hubRunning = devices.hub.state === 'running';
  onDevicesChange(() => {
    // Losing the board or the hub lets go of every key it held down
    if (session !== devices.module.session || (hubRunning && devices.hub.state !== 'running')) clearLiveInput();
    session = devices.module.session;
    hubRunning = devices.hub.state === 'running';
    refreshLiveInput();
  });
  window.addEventListener('macropad:model-change', () => { clearLiveInput(); notify(); });
  window.addEventListener('macropad:setting-change', (event) => {
    if (event.detail === 'liveInput') refreshLiveInput();
  });
}
