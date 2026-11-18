// Hub tabletop: table, resting shadows, empty bay, stowing unplugged modules.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { contactShadow, drawBeneathModels, renderer, scene } from '../core/scene.js';
import { isDarkMode } from '../core/theme.js';
import { hubAttachedIds, killHubTweens } from './layout.js';
import { currentModelId, loadedModels } from '../models/carousel.js';
import { state } from '../state.js';

export const singleShadowFade = { value: 1 };

// Soft rounded-rect shadow for a case resting flat on the table. The rect is
// drawn off-canvas so only its blurred shadow lands in the texture.
const RESTING_SHADOW_INSET = 40;
function createRestingShadowTexture() {
  const size = 256;
  const inset = RESTING_SHADOW_INSET;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.shadowColor = 'rgba(24, 24, 27, 0.55)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetX = size * 2;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(inset - size * 2, inset, size - inset * 2, size - inset * 2, 20);
  } else {
    ctx.rect(inset - size * 2, inset, size - inset * 2, size - inset * 2);
  }
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createTableFadeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, '#ffffff');
  gradient.addColorStop(0.5, '#e0e0e0');
  gradient.addColorStop(1, '#000000');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
}

const restingShadowTexture = createRestingShadowTexture();
const restingShadowScale = 1 / (1 - (2 * RESTING_SHADOW_INSET) / 256);

const HUB_TABLE_COLOR = { light: 0xdcd8ce, dark: 0x2a2a31 };
const HUB_TABLE_OPACITY = { light: 0.55, dark: 0.62 };
export const hubTableFade = { value: 0 };
const hubTableThemeOpacity = { value: HUB_TABLE_OPACITY.light };

// Faint tabletop surface under the joined modules
export const hubTable = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  drawBeneathModels(
    new THREE.MeshBasicMaterial({
      color: HUB_TABLE_COLOR.light,
      alphaMap: createTableFadeTexture(),
      opacity: 0,
    }),
  ),
);

export function applyHubTableOpacity() {
  hubTable.material.opacity = hubTableFade.value * hubTableThemeOpacity.value;
}

export function syncHubTableTheme(animate = false) {
  const color = isDarkMode ? HUB_TABLE_COLOR.dark : HUB_TABLE_COLOR.light;
  const targetOpacity = isDarkMode ? HUB_TABLE_OPACITY.dark : HUB_TABLE_OPACITY.light;
  hubTable.material.color.setHex(color);
  if (animate && hubTable.visible) {
    gsap.to(hubTableThemeOpacity, {
      value: targetOpacity,
      duration: 0.45,
      overwrite: true,
      onUpdate: applyHubTableOpacity,
    });
  } else {
    gsap.killTweensOf(hubTableThemeOpacity);
    hubTableThemeOpacity.value = targetOpacity;
    applyHubTableOpacity();
  }
}

function ensureHubShadow(record) {
  if (record.hubShadow) return record.hubShadow;
  const shadow = new THREE.Mesh(
    contactShadow.geometry,
    drawBeneathModels(
      new THREE.MeshBasicMaterial({
        map: restingShadowTexture,
        opacity: 0,
      }),
    ),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.renderOrder = -2;
  shadow.visible = false;
  scene.add(shadow);
  record.hubShadow = shadow;
  record.hubShadowFade = { value: 0 };
  return shadow;
}

export function placeHubShadow(record, slot) {
  const shadow = ensureHubShadow(record);
  shadow.visible = true;
  shadow.scale.set(
    record.flat.size.x * restingShadowScale,
    record.flat.size.z * restingShadowScale,
    1,
  );
  shadow.position.set(slot.position.x, 0.0002, slot.position.z);
}

export function hubTableScale(layout) {
  return { x: layout.size.x * 1.6 + 0.12, y: layout.size.z * 1.6 + 0.12 };
}

export function layHubTable() {
  const { x, y } = hubTableScale(state.hubLayout);
  gsap.killTweensOf(hubTable.scale);
  hubTable.scale.set(x, y, 1);
  syncHubTableTheme(false);
  hubTable.visible = true;
}

// Dashed bay on the table marking where modules go while none are plugged in
const hubBayFade = { value: 0 };
export const hubBay = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  drawBeneathModels(new THREE.MeshBasicMaterial({ opacity: 0 })),
);
const HUB_BAY_MARGIN_M = 0.004;

function drawHubBayTexture(width, depth) {
  const ppm = 512 / Math.max(width, depth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * ppm);
  canvas.height = Math.round(depth * ppm);
  const ctx = canvas.getContext('2d');
  const line = 0.0007 * ppm;
  const inset = line;
  const w = canvas.width - inset * 2;
  const h = canvas.height - inset * 2;
  const radius = 0.005 * ppm;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(inset, inset, w, h, radius);
  else ctx.rect(inset, inset, w, h);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.fill();
  ctx.setLineDash([0.004 * ppm, 0.0028 * ppm]);
  ctx.lineWidth = line;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  return texture;
}

function layHubBay() {
  if (!state.hubLayout) return;
  const width = state.hubLayout.bay.width + HUB_BAY_MARGIN_M;
  const depth = state.hubLayout.bay.depth + HUB_BAY_MARGIN_M;
  const key = `${width.toFixed(5)}x${depth.toFixed(5)}`;
  if (hubBay.userData.key !== key) {
    hubBay.material.map?.dispose();
    hubBay.material.map = drawHubBayTexture(width, depth);
    hubBay.material.needsUpdate = true;
    hubBay.userData.key = key;
  }
  hubBay.scale.set(width, depth, 1);
  hubBay.position.set(0, 0.0003, state.hubLayout.bay.z);
}

// Empty-hub state: the Pi is connected but reports no modules
export function setHubEmptyShown(shown) {
  document.body.classList.toggle('hub-empty', shown);
  if (shown) layHubBay();
  gsap.to(hubBayFade, {
    value: shown ? 1 : 0,
    duration: shown ? 0.6 : 0.25,
    ease: 'power2.out',
    overwrite: true,
  });
}

export function updateHubBay(t) {
  hubBay.visible = hubBayFade.value > 0.001;
  if (!hubBay.visible) return;
  // Slow breathing while it waits for a module
  hubBay.material.opacity = hubBayFade.value * (0.62 + 0.26 * Math.sin(t * 2.2));
  hubBay.material.color.setHex(isDarkMode ? 0xffffff : 0x18181b);
}

// Return unplugged modules to their floating pose, hidden, so a later plug-in
// or disconnect starts from a clean state even if their animation was cut short
export function stowDetachedHubRecords() {
  loadedModels.forEach((record) => {
    // A module still crumbling away stows itself once its dust has settled
    if (hubAttachedIds.has(record.id) || record.snap) return;
    // Outside the hub the module in focus is the one on show
    if (record.id === currentModelId && !state.hubConnected) return;
    stowHubRecord(record);
  });
}

export function stowHubRecord(record) {
  killHubTweens(record);
  record.holder.visible = false;
  record.holder.position.set(0, 0, 0);
  record.holder.scale.set(1, 1, 1);
  record.root.position.copy(record.baseRootPosition);
  record.root.rotation.set(record.baseRootRotX, 0, record.baseRootRotZ);
  if (record.hubShadow) {
    gsap.killTweensOf(record.hubShadowFade);
    record.hubShadowFade.value = 0;
    record.hubShadow.visible = false;
  }
}

// Runs once from main.js, in the original load order
export function setupHubStage() {
  hubTable.rotation.x = -Math.PI / 2;

  hubTable.position.y = -0.0001;

  hubTable.renderOrder = -3;

  hubTable.visible = false;

  scene.add(hubTable);

  syncHubTableTheme(false);
  window.addEventListener('macropad:theme-change', (e) => {
    syncHubTableTheme(Boolean(e.detail?.animate));
  });

  hubBay.rotation.x = -Math.PI / 2;

  hubBay.renderOrder = -2;

  hubBay.visible = false;

  scene.add(hubBay);
}
