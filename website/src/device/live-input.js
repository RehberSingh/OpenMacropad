// Mirrors the connected board on the model: key presses, encoder turns, pot and
// fader moves arrive as firmware reports (plan §8.4) and drive the same parts
// the pointer gestures do.
import { gsap } from 'gsap';
import { playEncoderDetentSound, playFaderSlideGrain, playPotentiometerGrain } from '../audio/controls.js';
import { playSwitchSound } from '../audio/switch.js';
import { DEG2RAD } from '../core/util.js';
import { controlRange, setControlOffset } from '../interaction/control-values.js';
import { pressKey, releaseKey } from '../interaction/gestures.js';
import { partStates } from '../models/interactive-parts.js';
import { state } from '../state.js';
import { devices, onDevicesChange, onLiveInput } from './devices.js';
import { CONTROL_TYPES, moduleName, presetByName } from './presets.js';
import { shownTarget } from './target.js';

// EC11E18244AU: 36 detents per turn (ADR 0002)
const ENCODER_DETENT = 10 * DEG2RAD;
const PUSH_TRAVEL_M = 0.0012;
const RECENT = 6;

const listeners = new Set();
const recent = [];
const tweens = new WeakMap();
let paused = false;
const drivenNodes = new Set();
const pendingSounds = new Set();

// A lost connection must never leave a key held down on screen.
function clearLiveInput() {
  for (const node of drivenNodes) {
    const part = partStates.get(node);
    tweens.get(node)?.kill();
    if (!part) continue;
    if (part.isPressed) releaseKey(node, part);
    if (part.definition.type === 'encoder') {
      gsap.killTweensOf(node.position, 'y');
      node.position.y = part.basePosition.y;
    }
  }
  drivenNodes.clear();
  pendingSounds.forEach((tween) => tween.kill());
  pendingSounds.clear();
  recent.length = 0;
}
function refreshLiveInput() {
  if (liveInputStatus().state !== 'on') clearLiveInput();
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

function pushEncoder(node, part, pressed) {
  const base = part.basePosition.y;
  gsap.killTweensOf(node.position, 'y');
  gsap.to(node.position, {
    y: pressed ? base - PUSH_TRAVEL_M : base,
    duration: pressed ? 0.05 : 0.12,
    ease: pressed ? 'power2.out' : 'back.out(2)',
  });
  playSwitchSound(part.definition, pressed ? 'down' : 'up', node);
}

function absoluteOffset(part, value) {
  const [min, max] = controlRange(part.definition);
  const t = Math.max(0, Math.min(127, value)) / 127;
  // Knobs turn clockwise as the value rises; three.js +Y turns them anticlockwise
  return part.definition.type === 'pot' ? max - t * (max - min) : min + t * (max - min);
}

function apply(event) {
  const status = liveInputStatus();
  if (status.state !== 'on') return;
  const node = shownTarget().controlNodes.get(event.controlId);
  const part = node && partStates.get(node);
  if (!part) return;
  drivenNodes.add(node);
  const type = part.definition.type;

  if (event.type === CONTROL_TYPES.KEY && (type === 'key' || type === 'button')) {
    if (event.value) pressKey(node, part);
    else releaseKey(node, part);
  } else if (event.type === CONTROL_TYPES.ENC_PUSH && type === 'encoder') {
    pushEncoder(node, part, Boolean(event.value));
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
    return;
  }

  recent.unshift({ ...event, kind: type, at: performance.now() });
  recent.length = Math.min(recent.length, RECENT);
  notify();
}

// Runs once from device/index.js
export function setupLiveInput() {
  onLiveInput(apply);
  let session = devices.module.session;
  onDevicesChange(() => {
    if (session !== devices.module.session) clearLiveInput();
    session = devices.module.session;
    refreshLiveInput();
  });
  window.addEventListener('macropad:model-change', () => { clearLiveInput(); notify(); });
  window.addEventListener('macropad:setting-change', (event) => {
    if (event.detail === 'liveInput') refreshLiveInput();
  });
}
