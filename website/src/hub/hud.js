import { getCanvasRect } from '../core/viewport.js';
// Hub HTML overlays: module labels, USB tray, connection status pill.
import * as THREE from 'three';
import {
  hubEmptyEl,
  hubLabelsEl,
  hubToggleActionEl,
  hubToggleBtn,
  hubToggleStatusEl,
  hubTrayEl,
} from '../core/dom.js';
import { camera, renderer } from '../core/scene.js';
import { triggerHaptic } from '../core/util.js';
import { setHubModuleAttached } from './attach.js';
import { hubAttachedIds, hubRecords } from './layout.js';
import { hubBay } from './stage.js';
import { loadedModels } from '../models/carousel.js';
import { MODELS } from '../models/manifest.js';
import { state } from '../state.js';

export const hubLabelEls = new Map();
const hubChipEls = new Map();
const hubLabelAnchor = new THREE.Vector3();
const hubLabelEdge = new THREE.Vector3();

export function renderHubLabels() {
  if (!hubLabelsEl) return;
  hubLabelsEl.innerHTML = '';
  hubLabelEls.clear();
  MODELS.forEach((model) => {
    const el = document.createElement('div');
    el.className = 'hub-label';
    el.innerHTML =
      `<span class="hub-label-name"><span class="hub-label-dot"></span>${model.name}</span>` +
      // Wrap between items ("4 keys · 1 fader"), never inside one
      `<span class="hub-label-detail">${model.detail.split(' · ').map((item) => item.replaceAll(' ', '\u00a0')).join(' · ')}</span>`;
    hubLabelsEl.appendChild(el);
    hubLabelEls.set(model.id, el);
  });
}

export function updateHubLabelPositions() {
  if ((!state.hubConnected && !state.hubTimeline) || !state.hubLayout) return;
  const rect = getCanvasRect(renderer.domElement);
  hubLabelEls.forEach((el, id) => {
    const record = loadedModels.get(id);
    const slot = state.hubLayout.slots.get(id);
    if (!record?.holder.visible || !slot) return;
    // Anchor on the front bottom edge (or the top of the back edge), expressed in
    // model space so it follows the module's tilt
    const behind = slot.labelBehind;
    hubLabelAnchor
      .set(0, behind ? record.flat.height : 0, (behind ? -0.5 : 0.5) * record.flat.size.z)
      .sub(record.flat.rootPosition);
    hubLabelEdge.copy(hubLabelAnchor).setX(hubLabelAnchor.x + record.flat.size.x * 0.5);
    record.root.localToWorld(hubLabelAnchor);
    record.root.localToWorld(hubLabelEdge);
    hubLabelAnchor.project(camera);
    hubLabelEdge.project(camera);
    const x = rect.left + (hubLabelAnchor.x * 0.5 + 0.5) * rect.width;
    const y = rect.top + (-hubLabelAnchor.y * 0.5 + 0.5) * rect.height;
    const shift = behind ? 'calc(-100% - 10px)' : '10px';
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, ${shift})`;
    // Long details wrap under their own module instead of running into the next
    const width = `${Math.round(Math.abs(hubLabelEdge.x - hubLabelAnchor.x) * rect.width)}px`;
    if (el.style.getPropertyValue('--slot-width') !== width) el.style.setProperty('--slot-width', width);
  });
  if (hubEmptyEl && hubBay.visible) {
    hubLabelAnchor.set(0, 0, state.hubLayout.bay.z).project(camera);
    const x = rect.left + (hubLabelAnchor.x * 0.5 + 0.5) * rect.width;
    const y = rect.top + (-hubLabelAnchor.y * 0.5 + 0.5) * rect.height;
    hubEmptyEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
  }
}

const HUB_CHIP_ICON =
  '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1.5v7M1.5 5h7" /></svg>';

export function renderHubTray() {
  if (!hubTrayEl) return;
  hubTrayEl.innerHTML = '<span class="hub-tray-label">Demo bus</span>';
  hubChipEls.clear();
  MODELS.forEach((model) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hub-chip';
    btn.innerHTML =
      '<span class="hub-chip-dot" aria-hidden="true"></span>' +
      `<span class="hub-chip-name">${model.name}</span>` +
      `<span class="hub-chip-icon">${HUB_CHIP_ICON}</span>`;
    btn.addEventListener('click', () => {
      triggerHaptic(5);
      setHubModuleAttached(model.id, !hubAttachedIds.has(model.id));
    });
    hubTrayEl.appendChild(btn);
    hubChipEls.set(model.id, btn);
  });
  syncHubAttachUI();
}

export function syncHubAttachUI() {
  hubChipEls.forEach((btn, id) => {
    const attached = hubAttachedIds.has(id);
    const name = MODELS.find((model) => model.id === id)?.name || id;
    btn.classList.toggle('attached', attached);
    btn.setAttribute('aria-pressed', attached ? 'true' : 'false');
    btn.disabled = !loadedModels.has(id);
    btn.title = `${attached ? 'Unplug' : 'Plug in'} ${name}`;
  });
  hubLabelEls.forEach((el, id) => {
    el.classList.toggle('detached', !hubAttachedIds.has(id));
  });
  updateHubToggleUI();
}

export function updateHubToggleUI() {
  if (!hubToggleBtn) return;
  const desktop = document.body.classList.contains('desktop-app');
  hubToggleBtn.disabled = !state.modelsReady || (desktop && !state.hubAvailable);
  const action = state.hubConnected ? 'Close hub' : 'Open hub';
  hubToggleBtn.classList.toggle('connected', state.hubConnected);
  hubToggleBtn.setAttribute('aria-pressed', String(state.hubConnected));
  hubToggleBtn.setAttribute('aria-label', desktop ? action : `${action} demo`);
  hubToggleBtn.title = desktop && !state.hubAvailable ? 'Install Pico hub firmware from Devices' : `${action}${desktop ? '' : ' demo'} (P)`;
  if (hubToggleStatusEl) {
    hubToggleStatusEl.textContent = desktop ? state.hubDeviceStatus
      : state.hubConnected ? `Demo · ${hubRecords().length} modules` : 'Demo';
  }
  if (hubToggleActionEl) hubToggleActionEl.textContent = action;
}
