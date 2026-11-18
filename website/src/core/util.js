import { getCanvasRect } from './viewport.js';
// Small shared helpers: unit conversion, screen projection, haptics.
import * as THREE from 'three';
import { camera, renderer } from './scene.js';
import { MODELS } from '../models/manifest.js';

export const DEG2RAD = Math.PI / 180;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function axisFromMotion(motion) {
  let axis = motion?.axis || '-y';
  if (axis === 'up') axis = 'y';
  if (axis === '-up') axis = '-y';
  const sign = axis.startsWith('-') ? -1 : 1;
  return { axis: axis.replace(/^[+-]/, '') || 'y', sign };
}

export function mmToMeters(value, fallback) {
  const mm = Number.isFinite(value) ? value : fallback;
  return mm / 1000;
}

function modelLabel(modelId) {
  const model = MODELS.find((entry) => entry.id === modelId);
  return model ? model.name : modelId;
}

export function projectNodeToScreen(node) {
  const world = new THREE.Vector3();
  node.getWorldPosition(world);
  world.project(camera);
  const rect = getCanvasRect(renderer.domElement);
  return {
    x: rect.left + (world.x * 0.5 + 0.5) * rect.width,
    y: rect.top + (-world.y * 0.5 + 0.5) * rect.height,
  };
}

export function screenDirection(node, localAxis) {
  const rect = getCanvasRect(renderer.domElement);
  const world = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  node.getWorldPosition(world);
  node.getWorldQuaternion(quaternion);

  const axisWorld = localAxis.clone().applyQuaternion(quaternion);
  const from = world.clone().project(camera);
  const to = world.clone().addScaledVector(axisWorld, 0.01).project(camera);
  const dir = new THREE.Vector2(
    ((to.x - from.x) * rect.width) / 2,
    (-(to.y - from.y) * rect.height) / 2,
  );

  if (dir.lengthSq() < 1e-9) dir.set(1, 0);
  dir.normalize();

  const distance = camera.position.distanceTo(world);
  const worldPerPixel =
    (2 * distance * Math.tan((camera.fov * DEG2RAD) / 2)) /
    Math.max(rect.height, 1);

  return { dir, axisWorld, world, worldPerPixel };
}

export function triggerHaptic(durationMs = 6) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(durationMs);
    } catch {
      // Ignore on unsupported browsers / policies
    }
  }
}

// Text safe to put in markup; module names can be typed by people
export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
