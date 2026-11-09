// Flash progress shown on the model itself: the PCB lifts out of the case, a
// band of light sweeps across it as bytes are written, a shimmer checks it,
// and the keys ripple when it is done. Errors leave the board glowing red.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { motionReduced } from '../core/motion.js';
import { camera, controls, renderer } from '../core/scene.js';
import { getCanvasRect } from '../core/viewport.js';
import { meshMeta } from '../models/interactive-parts.js';

const LIFT = 0.62;
// The camera backs off a little so the lifted layers stay in frame
const ZOOM_OUT = 1.16;
const COLORS = {
  erase: 0x93c5fd,
  fill: 0x2dd4bf,
  edge: 0xe6fffb,
  verify: 0xffffff,
  error: 0xef4444,
  ripple: 0x2dd4bf,
};
const LABELS = { connect: 'Connecting', erase: 'Erasing', program: 'Writing', verify: 'Verifying', reset: 'Resetting' };

let fx = null;
let labelEl = null;
let zoomBase = null;
let zoomedOut = false;
let zoomTween = null;

function overlayMaterial(color, opacity, planes) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    clippingPlanes: planes,
    toneMapped: false,
  });
}

// PCB bounds in the PCB group's own frame, so the sweep follows it as it moves
function localBounds(group, meshes) {
  group.updateWorldMatrix(true, true);
  const inverse = group.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  meshes.forEach((mesh) => {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    box.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse));
  });
  return box;
}

export function createProgressLabel() {
  labelEl = document.createElement('div');
  labelEl.className = 'flash-board-label';
  labelEl.setAttribute('aria-hidden', 'true');
  labelEl.innerHTML = '<span class="flash-board-label-step"></span><span class="flash-board-label-value"></span>';
  return labelEl;
}

function setLabel(step, value) {
  if (!labelEl) return;
  labelEl.querySelector('.flash-board-label-step').textContent = step;
  labelEl.querySelector('.flash-board-label-value').textContent = value;
}

function placeLabel() {
  if (!fx || !labelEl) return;
  const { group, bounds } = fx;
  if (!bounds) return;
  // Below the board's front edge, where nothing above it can cover the label
  const point = new THREE.Vector3((bounds.min.x + bounds.max.x) / 2, bounds.min.y, bounds.max.z);
  point.applyMatrix4(group.matrixWorld).project(camera);
  const rect = getCanvasRect(renderer.domElement);
  const x = rect.left + (point.x * 0.5 + 0.5) * rect.width;
  const y = rect.top + (-point.y * 0.5 + 0.5) * rect.height;
  labelEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, 14px)`;
}

const axis = new THREE.Vector3();
const point = new THREE.Vector3();

function updatePlanes() {
  if (!fx) return;
  const frame = renderer.info.render.frame;
  if (fx.frame === frame) return;
  fx.frame = frame;
  const { group, bounds, planes } = fx;
  const matrix = group.matrixWorld;
  const width = bounds.max.x - bounds.min.x;
  const cy = (bounds.min.y + bounds.max.y) / 2;
  const cz = (bounds.min.z + bounds.max.z) / 2;
  axis.set(1, 0, 0).transformDirection(matrix);
  const at = (fraction) => point.set(bounds.min.x + fraction * width, cy, cz).applyMatrix4(matrix);
  // Fill keeps x < cut; the edge band keeps cut - band < x < cut
  const cut = fx.sweep.value * (1 + fx.band);
  planes.fill.setFromNormalAndCoplanarPoint(axis.clone().negate(), at(fx.fillFull ? 1.0001 : Math.min(cut, 1.0001)));
  planes.edgeHead.setFromNormalAndCoplanarPoint(axis.clone().negate(), at(cut));
  planes.edgeTail.setFromNormalAndCoplanarPoint(axis, at(cut - fx.band));
}

// Smooth the reported progress: the engine reports in chunks
function tick(_time, deltaMs) {
  if (!fx) return;
  const k = 1 - Math.exp(-(deltaMs / 1000) * 9);
  fx.sweep.value += (fx.sweep.target - fx.sweep.value) * k;
  if (Math.abs(fx.sweep.target - fx.sweep.value) < 0.0005) fx.sweep.value = fx.sweep.target;
  placeLabel();
}

// Backs the camera off along its line of sight (keeping the user's orbit), or
// returns it to where it was; repeated calls do not compound
function zoomCamera(out, duration) {
  if (out === zoomedOut) return;
  const from = camera.position.distanceTo(controls.target);
  if (out && zoomBase === null) zoomBase = from;
  if (zoomBase === null) return;
  zoomedOut = out;
  zoomTween?.kill();
  const proxy = { distance: from };
  zoomTween = gsap.to(proxy, {
    distance: out ? zoomBase * ZOOM_OUT : zoomBase,
    duration: motionReduced() ? 0 : duration,
    ease: 'power3.inOut',
    onUpdate: () => {
      const direction = camera.position.clone().sub(controls.target).normalize();
      camera.position.copy(controls.target).addScaledVector(direction, proxy.distance);
      controls.update();
    },
    onComplete: () => {
      if (!zoomedOut) zoomBase = null;
    },
  });
}

function setOverlay(name, { color, opacity, visible = true }) {
  const material = fx.materials[name];
  if (color !== undefined) material.color.setHex(color);
  gsap.to(material, { opacity: visible ? opacity : 0, duration: 0.25, overwrite: 'auto' });
}

// Starts the effect on the module on screen; target comes from target.js
export function beginFlashProgress(target) {
  // Retrying on the same board carries on from where the board already is
  const carried = fx?.target.id === target.id ? fx.lift.value : 0;
  endFlashProgress(!carried);
  const group = target.pcbGroup;
  const meshes = target.pcbMeshes;
  fx = {
    target,
    group,
    bounds: group && meshes.length ? localBounds(group, meshes) : null,
    sweep: { value: 0, target: 0 },
    band: 0.06,
    frame: -1,
    overlays: [],
    lift: { value: carried },
  };
  renderer.localClippingEnabled = true;
  const planes = { fill: new THREE.Plane(), edgeHead: new THREE.Plane(), edgeTail: new THREE.Plane() };
  fx.planes = planes;
  fx.materials = {
    fill: overlayMaterial(COLORS.fill, 0, [planes.fill]),
    edge: overlayMaterial(COLORS.edge, 0, [planes.edgeHead, planes.edgeTail]),
  };
  if (fx.bounds) {
    meshes.forEach((mesh) => {
      ['fill', 'edge'].forEach((name) => {
        const overlay = new THREE.Mesh(mesh.geometry, fx.materials[name]);
        overlay.name = `flash-${name}`;
        overlay.raycast = () => {};
        overlay.renderOrder = 5;
        overlay.onBeforeRender = updatePlanes;
        mesh.add(overlay);
        fx.overlays.push(overlay);
      });
    });
  }
  gsap.ticker.add(tick);
  zoomCamera(true, 0.75);
  labelEl?.classList.add('visible');
  setLabel(LABELS.connect, '');
  // Lift the board out of the case
  gsap.to(fx.lift, {
    value: LIFT,
    duration: motionReduced() ? 0 : 0.75,
    ease: 'power3.inOut',
    onUpdate: () => target.setExplode(fx?.lift.value ?? 0),
  });
}

// progress: { step, fraction, overall, done, total }
export function updateFlashProgress({ step, fraction, overall }) {
  if (!fx) return;
  const pct = Math.round(overall * 100);
  setLabel(LABELS[step] || step, `${pct}%`);
  if (step !== fx.step) {
    fx.step = step;
    if (step === 'erase') {
      fx.band = 0.16;
      setOverlay('fill', { visible: false });
      setOverlay('edge', { color: COLORS.erase, opacity: 0.7 });
      fx.sweep.value = 0;
    } else if (step === 'program') {
      fx.fillFull = false;
      fx.band = 0.06;
      fx.sweep.value = 0;
      setOverlay('fill', { color: COLORS.fill, opacity: 0.32 });
      setOverlay('edge', { color: COLORS.edge, opacity: 0.95 });
    } else if (step === 'verify') {
      // The fill stays complete while the shimmer passes over it
      fx.fillFull = true;
      fx.band = 0.05;
      fx.sweep.value = 0;
      fx.materials.fill.opacity = 0.32;
      setOverlay('edge', { color: COLORS.verify, opacity: 0.9 });
    } else if (step === 'reset') {
      setOverlay('edge', { visible: false });
    }
  }
  fx.sweep.target = step === 'reset' ? 1 : fraction;
}

function pulse(material, color, intensity, delay) {
  const base = { color: material.emissive.clone(), intensity: material.emissiveIntensity };
  const proxy = { value: 0 };
  gsap.to(proxy, {
    value: 1,
    delay,
    duration: 0.55,
    ease: 'sine.inOut',
    yoyo: true,
    repeat: 1,
    onStart: () => material.emissive.setHex(color),
    onUpdate: () => { material.emissiveIntensity = proxy.value * intensity; },
    onComplete: () => {
      material.emissive.copy(base.color);
      material.emissiveIntensity = base.intensity;
    },
  });
}

// Keys and knobs light up in firmware ID order
function ripple(target) {
  const ids = [...target.controlNodes.keys()].sort((a, b) => a - b);
  ids.forEach((id, index) => {
    const node = target.controlNodes.get(id);
    node.traverse((child) => {
      meshMeta.get(child)?.materials.forEach((material) => {
        if (material.emissive) pulse(material, COLORS.ripple, 0.55, index * 0.045);
      });
    });
  });
}

export function finishFlashProgress(ok) {
  if (!fx) return;
  const { target } = fx;
  Object.values(fx.materials).forEach((material) => gsap.killTweensOf(material));
  if (ok) {
    zoomCamera(false, 0.9);
    setLabel('Done', '✓');
    fx.fillFull = true;
    fx.sweep.target = fx.sweep.value = 1.2;
    gsap.to(fx.materials.fill, { opacity: 0.7, duration: 0.15 });
    gsap.to(fx.materials.fill, { opacity: 0, duration: 0.6, delay: 0.25 });
    gsap.to(fx.lift, {
      value: 0,
      delay: 0.35,
      duration: motionReduced() ? 0 : 0.8,
      ease: 'power3.inOut',
      onUpdate: () => target.setExplode(fx?.lift.value ?? 0),
      onComplete: () => {
        endFlashProgress(false);
        if (!motionReduced()) ripple(target);
      },
    });
    return;
  }
  setLabel('Failed', '!');
  fx.fillFull = true;
  fx.sweep.target = fx.sweep.value = 1.2;
  fx.materials.edge.opacity = 0;
  fx.materials.fill.color.setHex(COLORS.error);
  gsap.fromTo(fx.materials.fill, { opacity: 0.6 }, {
    opacity: 0.22,
    duration: 0.7,
    ease: 'sine.inOut',
    yoyo: true,
    repeat: motionReduced() ? 0 : -1,
  });
}

// Removes the overlays; with `instant` the board also snaps back into the case
export function endFlashProgress(instant = true) {
  if (!fx) return;
  const current = fx;
  fx = null;
  gsap.ticker.remove(tick);
  gsap.killTweensOf(current.lift);
  Object.values(current.materials).forEach((material) => {
    gsap.killTweensOf(material);
    material.dispose();
  });
  current.overlays.forEach((overlay) => overlay.removeFromParent());
  labelEl?.classList.remove('visible');
  zoomCamera(false, 0.55);
  if (instant && current.lift.value > 0) {
    const lift = { value: current.lift.value };
    gsap.to(lift, {
      value: 0,
      duration: motionReduced() ? 0 : 0.55,
      ease: 'power3.inOut',
      onUpdate: () => current.target.setExplode(lift.value),
    });
  }
}

export function flashProgressActive() {
  return Boolean(fx);
}
