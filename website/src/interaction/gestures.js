// Pointer gestures: key presses, encoder / pot turns, fader drags, background taps.
import * as THREE from 'three';
import { gsap } from 'gsap';
import {
  playControlTouchSound,
  playEncoderDetentSound,
  playEndStopSound,
  playFaderSlideGrain,
  playPotentiometerGrain,
} from '../audio/controls.js';
import { setControlOffset } from './control-values.js';
import { ensureAudioContext } from '../audio/engine.js';
import { playSwitchSound } from '../audio/switch.js';
import { playHoot } from '../audio/owl.js';
import { resetCameraView } from '../core/camera.js';
import { controls, renderer } from '../core/scene.js';
import {
  DEG2RAD,
  axisFromMotion,
  mmToMeters,
  projectNodeToScreen,
  screenDirection,
  triggerHaptic,
} from '../core/util.js';
import { highlightExplodedLayer } from '../models/callouts.js';
import { stepModel } from '../models/carousel.js';
import { meshMeta, partStates } from '../models/interactive-parts.js';
import { state } from '../state.js';
import {
  hideTooltip,
  pickAt,
  queueHover,
  setHovered,
  setNodeHighlight,
  showTooltip,
} from '../ui/hover.js';

export const gestures = new Map();
const touchPointers = new Map();
const orbitTouchIds = new Set();
let forwardingTouches = false;

function forwardTouch(type, pointer) {
  if (type === 'pointerdown') orbitTouchIds.add(pointer.pointerId);
  else orbitTouchIds.delete(pointer.pointerId);
  renderer.domElement.dispatchEvent(new PointerEvent(type, {
    bubbles: true, pointerType: 'touch', pointerId: pointer.pointerId,
    clientX: pointer.clientX, clientY: pointer.clientY, buttons: type === 'pointercancel' ? 0 : 1,
  }));
}

function resetOrbitTouches() {
  forwardingTouches = true;
  try {
    for (const id of [...orbitTouchIds]) {
      const pointer = touchPointers.get(id);
      if (pointer) forwardTouch('pointercancel', pointer);
    }
    orbitTouchIds.clear();
  }
  finally { forwardingTouches = false; }
}


// ---------------------------------------------------------------------------
// Interaction
// ---------------------------------------------------------------------------

function isClickySwitch(definition) {
  return definition?.switchVariant === 'blue' || definition?.switchFeel === 'clicky';
}

function executeKeyReturn(node, state) {
  const { axis } = axisFromMotion(state.definition.motion);
  const isClicky = isClickySwitch(state.definition);

  if (state.activeTimeline) {
    state.activeTimeline.kill();
    state.activeTimeline = null;
  }
  gsap.killTweensOf(node.position);

  triggerHaptic(4);
  playSwitchSound(state.definition, 'up', node);

  const hoveredNode = state.hoveredMesh ? meshMeta.get(state.hoveredMesh)?.node : null;
  setNodeHighlight(node, hoveredNode === node ? 0.24 : 0);

  gsap.to(node.position, {
    [axis]: state.basePosition[axis],
    duration: isClicky ? 0.11 : 0.14,
    ease: isClicky ? 'back.out(2.6)' : 'power3.out',
  });
}

export function pressKey(node, state) {
  const { axis, sign } = axisFromMotion(state.definition.motion);
  const travel = mmToMeters(state.definition.motion?.travel_mm, 3.5);
  const isClicky = isClickySwitch(state.definition);

  if (state.activeTimeline) {
    state.activeTimeline.kill();
    state.activeTimeline = null;
  }
  gsap.killTweensOf(node.position);

  state.isPressed = true;
  state.pressComplete = false;
  state.releaseQueued = false;

  setNodeHighlight(node, 0.42);
  triggerHaptic(isClicky ? 8 : 6);
  playSwitchSound(state.definition, 'down', node);
  // Only the ook (owl) keycap hoots, each socket on its own note
  if (state.definition.owl) playHoot(state.definition.row, state.definition.col, (state.definition.col - 1.5) * 0.019);

  const tl = gsap.timeline({
    onComplete: () => {
      state.pressComplete = true;
      state.activeTimeline = null;
      if (state.releaseQueued || !state.isPressed) {
        state.releaseQueued = false;
        executeKeyReturn(node, state);
      }
    },
  });

  if (isClicky) {
    // Outemu Blue (Clicky): build up to actuation barrier (1.7mm), then snap sharply to 3.5mm
    tl.to(node.position, {
      [axis]: state.basePosition[axis] + sign * (travel * 0.48),
      duration: 0.024,
      ease: 'power1.in',
    }).to(node.position, {
      [axis]: state.basePosition[axis] + sign * travel,
      duration: 0.022,
      ease: 'power4.out',
    });
  } else {
    // Outemu Purple (Tactile): immediate rounded tactile bump at top, then smooth bottom-out
    tl.to(node.position, {
      [axis]: state.basePosition[axis] + sign * (travel * 0.36),
      duration: 0.018,
      ease: 'sine.inOut',
    }).to(node.position, {
      [axis]: state.basePosition[axis] + sign * travel,
      duration: 0.038,
      ease: 'power2.out',
    });
  }

  state.activeTimeline = tl;
}

export function releaseKey(node, state) {
  state.isPressed = false;
  if (state.pressComplete) {
    executeKeyReturn(node, state);
  } else {
    // Quick click/tap: let the key complete its full 3.5mm stroke before returning
    state.releaseQueued = true;
  }
}

function startGesture(mesh, meta, event) {
  const state = partStates.get(meta.node);
  if (!state) return;

  const type = meta.definition.type;
  const common = {
    pointerId: event.pointerId,
    node: meta.node,
    state,
    type,
  };

  if (type === 'key' || type === 'button') {
    pressKey(meta.node, state);
    gestures.set(event.pointerId, { ...common, kind: 'key' });
    return;
  }

  if (type === 'encoder' || type === 'pot') {
    ensureAudioContext();
    playControlTouchSound(type, 'down', meta.node, meta.definition);
    const center = projectNodeToScreen(meta.node);
    const angle = Math.atan2(event.clientY - center.y, event.clientX - center.x);
    gestures.set(event.pointerId, {
      ...common,
      kind: 'knob',
      center,
      lastAngle: angle,
      offset: state.controlOffset || 0,
      lastDetentIndex: Math.round((state.controlOffset || 0) / (12 * DEG2RAD)),
      atLimit: 0,
    });
    return;
  }

  if (type === 'fader') {
    ensureAudioContext();
    playControlTouchSound(type, 'down', meta.node, meta.definition);
    const { axis } = axisFromMotion(meta.definition.motion);
    const localAxis = new THREE.Vector3(
      axis === 'x' ? 1 : 0,
      axis === 'y' ? 1 : 0,
      axis === 'z' ? 1 : 0,
    );
    const { dir, worldPerPixel } = screenDirection(meta.node, localAxis);
    gestures.set(event.pointerId, {
      ...common,
      kind: 'fader',
      startX: event.clientX,
      startY: event.clientY,
      dir,
      worldPerPixel,
      maxOffset: mmToMeters(meta.definition.motion?.travel_mm, 60) / 2,
      startOffset: state.controlOffset || 0,
      lastOffset: state.controlOffset || 0,
      atLimit: 0,
    });
  }
}

function updateGesture(event) {
  const gesture = gestures.get(event.pointerId);
  if (!gesture) return;

  const { node, state } = gesture;

  if (gesture.kind === 'knob') {
    const radius = Math.hypot(event.clientX - gesture.center.x, event.clientY - gesture.center.y);
    if (radius < 10) {
      gesture.lastAngle = null;
      return;
    }
    const angle = Math.atan2(
      event.clientY - gesture.center.y,
      event.clientX - gesture.center.x,
    );
    if (gesture.lastAngle === null) {
      gesture.lastAngle = angle;
      return;
    }
    let delta = angle - gesture.lastAngle;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    gesture.lastAngle = angle;

    // Screen-space angle grows clockwise; three.js +Y rotation is CCW seen
    // from above, so subtract to make the knob follow the pointer.
    gesture.offset -= delta;

    let offset = gesture.offset;
    const motion = gesture.state.definition.motion || {};
    const limits = motion.limit_deg;

    // Encoders and pots share the same direct, smooth pointer tracking.
    // Pots clamp at their mechanical range; encoders keep turning forever.
    if (gesture.type === 'pot' && Array.isArray(limits)) {
      const range = (limits[1] - limits[0]) * DEG2RAD;
      const halfRange = range / 2;
      const hitLimit =
        offset <= -halfRange ? -1 : offset >= halfRange ? 1 : 0;
      if (hitLimit !== 0 && hitLimit !== gesture.atLimit) {
        playEndStopSound('pot', node, state.definition);
      }
      gesture.atLimit = hitLimit;
      offset = THREE.MathUtils.clamp(offset, -halfRange, halfRange);
      gesture.offset = offset;
      if (hitLimit === 0 && Math.abs(delta) > 0.0035) {
        playPotentiometerGrain(state.definition, delta, node);
      }
    }

    if (gesture.type === 'encoder') {
      const detentStep = 12 * DEG2RAD;
      const detentIndex = Math.round(offset / detentStep);
      if (detentIndex !== gesture.lastDetentIndex) {
        const stepDir = detentIndex > gesture.lastDetentIndex ? 1 : -1;
        gesture.lastDetentIndex = detentIndex;
        playEncoderDetentSound(state.definition, stepDir, node);
      }
    }

    setControlOffset(node, state, offset);
    return;
  }

  if (gesture.kind === 'fader') {
    const { axis, sign } = axisFromMotion(state.definition.motion);
    const along =
      (event.clientX - gesture.startX) * gesture.dir.x +
      (event.clientY - gesture.startY) * gesture.dir.y;
    const rawOffset = gesture.startOffset + along * gesture.worldPerPixel;
    const hitLimit =
      rawOffset <= -gesture.maxOffset
        ? -1
        : rawOffset >= gesture.maxOffset
          ? 1
          : 0;
    if (hitLimit !== 0 && hitLimit !== gesture.atLimit) {
      playEndStopSound('fader', node, state.definition);
    }
    gesture.atLimit = hitLimit;

    const offset = THREE.MathUtils.clamp(
      rawOffset,
      -gesture.maxOffset,
      gesture.maxOffset,
    );
    const stepDelta = Math.abs(offset - (gesture.lastOffset || 0));
    gesture.lastOffset = offset;
    if (stepDelta > 0.00018) {
      playFaderSlideGrain(stepDelta / 0.004, node, state.definition);
    }

    setControlOffset(node, state, offset);
  }
}

function finishGesture(event) {
  const gesture = gestures.get(event.pointerId);
  if (!gesture) return;

  if (gesture.kind === 'key') {
    releaseKey(gesture.node, gesture.state);
  } else if (gesture.kind === 'knob' || gesture.kind === 'fader') {
    playControlTouchSound(
      gesture.type,
      'up',
      gesture.node,
      gesture.state?.definition,
    );
  }

  gestures.delete(event.pointerId);
  if (!gestures.size) controls.enabled = true;

  try {
    renderer.domElement.releasePointerCapture(event.pointerId);
  } catch {
    // Pointer capture may already have been released.
  }

  if (!gestures.size) {
    if (event.pointerType === 'mouse') {
      const hit = pickAt(event.clientX, event.clientY);
      setHovered(hit ? hit.mesh : null, true);
      if (hit) showTooltip(hit.mesh, event);
      else hideTooltip();
    } else {
      setHovered(null, false);
      hideTooltip();
    }
  }
}

export function cancelAllGestures({ keepTouches = false } = {}) {
  gestures.forEach((gesture) => {
    if (gesture.kind === 'key') releaseKey(gesture.node, gesture.state);
  });
  gestures.clear();
  if (!keepTouches) {
    resetOrbitTouches();
    touchPointers.clear();
  }
  bgTouchStart = null;
  controls.enabled = true;
  setHovered(null, false);
  hideTooltip();
}

// Something else may claim a click on a control before it becomes a gesture
// (the desktop app's macro editor picks controls this way)
let pickHandler = null;

// handler(hit, event) returns true when it took the click
export function setControlPickHandler(handler) {
  pickHandler = handler;
}

let lastBgTapTime = 0;
let lastBgTapX = 0;
let lastBgTapY = 0;
let bgTouchStart = null;

function onPointerDown(event) {
  if (forwardingTouches) return;
  if (event.target !== renderer.domElement) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;

  if (event.pointerType === 'touch') {
    touchPointers.set(event.pointerId, event);
    if (touchPointers.size > 1) {
      // OrbitControls missed any touch owned by a part: restart its complete
      // pointer sequence at the current coordinates before handing over.
      cancelAllGestures({ keepTouches: true });
      resetOrbitTouches();
      forwardingTouches = true;
      try { touchPointers.forEach((pointer) => forwardTouch('pointerdown', pointer)); }
      finally { forwardingTouches = false; }
      event.stopImmediatePropagation();
      return;
    }
  }
  const hit = pickAt(event.clientX, event.clientY);
  if (hit && pickHandler?.(hit, event)) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (!hit) {
    if (event.pointerType === 'touch') orbitTouchIds.add(event.pointerId);
    highlightExplodedLayer(null);
    bgTouchStart = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      x: event.clientX,
      y: event.clientY,
      time: performance.now(),
    };

    const now = performance.now();
    const dx = event.clientX - lastBgTapX;
    const dy = event.clientY - lastBgTapY;
    if (now - lastBgTapTime < 320 && dx * dx + dy * dy < 576) {
      lastBgTapTime = 0;
      bgTouchStart = null;
      resetCameraView(true);
    } else {
      lastBgTapTime = now;
      lastBgTapX = event.clientX;
      lastBgTapY = event.clientY;
    }
    return;
  }

  bgTouchStart = null;
  lastBgTapTime = 0;

  event.preventDefault();
  event.stopPropagation();

  controls.enabled = false;
  try {
    renderer.domElement.setPointerCapture(event.pointerId);
  } catch {
    // Ignore browsers that do not allow capture here.
  }

  hideTooltip();
  if (event.pointerType === 'mouse') {
    setHovered(hit.mesh, true);
  }
  startGesture(hit.mesh, hit.meta, event);
}

function onPointerMove(event) {
  if (forwardingTouches) return;
  if (touchPointers.has(event.pointerId)) touchPointers.set(event.pointerId, event);
  if (gestures.has(event.pointerId)) {
    updateGesture(event);
    return;
  }

  if (event.pointerType === 'mouse' && event.target === renderer.domElement) {
    queueHover(event);
  }
}

function onPointerUp(event) {
  if (forwardingTouches) return;
  touchPointers.delete(event.pointerId);
  orbitTouchIds.delete(event.pointerId);
  if (bgTouchStart && bgTouchStart.pointerId === event.pointerId) {
    const dx = event.clientX - bgTouchStart.x;
    const dy = event.clientY - bgTouchStart.y;
    const dt = performance.now() - bgTouchStart.time;
    bgTouchStart = null;

    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    // Fast horizontal flick/swipe on empty background
    if (dt < 420 && absX > 44 && absX > absY * 1.5) {
      const dir = dx > 0 ? -1 : 1;
      triggerHaptic(6);
      stepModel(dir);
    }
  }

  finishGesture(event);
}

function onPointerCancel(event) {
  if (forwardingTouches) return;
  touchPointers.delete(event.pointerId);
  orbitTouchIds.delete(event.pointerId);
  bgTouchStart = null;
  lastBgTapTime = 0;
  finishGesture(event);
}

// Runs once from main.js, in the original load order
export function setupGestures() {
  window.addEventListener('pointerdown', onPointerDown, true);

  window.addEventListener('pointermove', onPointerMove);

  window.addEventListener('pointerup', onPointerUp);

  window.addEventListener('pointercancel', onPointerCancel);

  window.addEventListener('blur', cancelAllGestures);
}
