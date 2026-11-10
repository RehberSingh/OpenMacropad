// Raspberry Pi hub: which modules are attached, slot layout, rest pose, hub camera.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { camera } from '../core/scene.js';
import { DEG2RAD } from '../core/util.js';
import { currentModelId, loadedModels } from '../models/carousel.js';
import { MODELS } from '../models/manifest.js';
import { state } from '../state.js';

// ---------------------------------------------------------------------------
// Raspberry Pi hub overview (connected modules snapped together on a tabletop)
// ---------------------------------------------------------------------------

// Hairline seam between magnetically joined cases so the joints still read
const HUB_SEAM_M = 0.0004;
export const HUB_SLIDE_M = 0.06;
export const HUB_JOIN_DURATION = 0.5;
export const HUB_JOIN_STAGGER = 0.2;
// Most modules in a single landscape row
const HUB_MAX_ROW = 6;
// Back edge of each module rests this far off the table, like keyboard feet
const HUB_TILT_RISE_M = 0.02;
const X_AXIS = new THREE.Vector3(1, 0, 0);

// Resting pose for a module on the table: tilted about its front bottom edge so
// the back edge is raised by HUB_TILT_RISE_M
export function hubRestPose(record) {
  if (record.hubRestPose) return record.hubRestPose;
  const { size, rootPosition } = record.flat;
  const angle = Math.asin(Math.min(HUB_TILT_RISE_M / size.z, 1));
  const pivot = new THREE.Vector3(0, 0, size.z * 0.5);
  const position = rootPosition.clone().sub(pivot).applyAxisAngle(X_AXIS, angle).add(pivot);
  record.hubRestPose = { angle, position };
  return record.hubRestPose;
}
// Modules the hub reports as plugged in. On real hardware the Raspberry Pi sends
// these attach / detach events over USB CDC; for now the tray simulates them.
export const hubAttachedIds = new Set();

export function hubRecords() {
  return MODELS.map((model) => loadedModels.get(model.id)).filter(
    (record) => record && hubAttachedIds.has(record.id),
  );
}

export function computeHubLayout() {
  const records = hubRecords();
  // With nothing plugged in the hub still frames one module-sized bay
  const cells = records.length
    ? records
    : [loadedModels.get(currentModelId)].filter(Boolean);
  const count = Math.max(records.length, 1);
  const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
  // One row on landscape screens; two rows (back and front) on portrait phones
  // or once a single row would shrink modules too far for their labels
  const cols = (aspect < 1 && count > 2) || count > HUB_MAX_ROW ? Math.ceil(count / 2) : count;
  const rows = Math.ceil(count / cols);
  const cellW = Math.max(...cells.map((record) => record.flat.size.x));
  const cellD = Math.max(...cells.map((record) => record.flat.size.z));
  const height = Math.max(...cells.map((record) => record.flat.height));
  const tilt = Math.asin(Math.min(HUB_TILT_RISE_M / cellD, 1));
  // Rows continue one slope, like one backplane: each back row starts where the
  // bottom of the row in front of it ends
  const step = cellD + HUB_SEAM_M;
  const slope = (rows - 1) * step + cellD;
  // Depth along the table and top height of the whole tilted assembly
  const run = slope * Math.cos(tilt) + height * Math.sin(tilt);
  const rise = slope * Math.sin(tilt) + height * Math.cos(tilt);
  // Front row's front bottom edge, placed so the assembly stays centred
  const frontEdgeZ = (slope * Math.cos(tilt) - height * Math.sin(tilt)) * 0.5;

  const slots = new Map();
  records.forEach((record, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const rowCount = Math.min(cols, records.length - row * cols);
    const fromFront = rows - 1 - row;
    slots.set(record.id, {
      position: new THREE.Vector3(
        (col - (rowCount - 1) / 2) * (cellW + HUB_SEAM_M),
        fromFront * step * Math.sin(tilt),
        frontEdgeZ - fromFront * step * Math.cos(tilt) - cellD * 0.5,
      ),
      // Back-row labels go behind the module so they never sit on the front row
      labelBehind: rows > 1 && row < rows - 1,
    });
  });

  const size = new THREE.Vector3(cols * cellW + (cols - 1) * HUB_SEAM_M, rise, run);

  return {
    cols,
    cellW,
    cellD,
    slots,
    size,
    maxDim: Math.max(size.x, size.y, size.z),
    empty: records.length === 0,
    // Footprint a single module's case leaves on the table, centred like a slot
    bay: { width: cellW, depth: cellD * Math.cos(tilt), z: -height * Math.sin(tilt) * 0.5 },
  };
}

export function computeHubCameraState(view = 'hero') {
  const { size } = state.hubLayout;
  const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
  const halfV = (camera.fov * DEG2RAD) / 2;
  const halfH = Math.atan(Math.tan(halfV) * aspect);

  let direction;
  if (view === 'top') {
    direction = new THREE.Vector3(0.0, 1.0, 0.16);
  } else if (view === 'side') {
    direction = new THREE.Vector3(1.0, 0.42, 0.3);
  } else {
    // Head-on, looking down onto the desk at roughly 48 degrees
    direction = new THREE.Vector3(0, 0.9, 0.78);
  }
  direction.normalize();

  // Screen extents of the assembly as seen from this direction
  const width = view === 'side' ? size.z : size.x;
  const run = view === 'side' ? size.x : size.z;
  const elevationCos = Math.sqrt(1 - direction.y * direction.y);
  const height = run * direction.y + size.y * elevationCos;
  const fitDistance = Math.max(
    (height * 0.5) / Math.tan(halfV),
    (width * 0.5) / Math.tan(halfH),
  );
  const distance = fitDistance * 1.3 + size.y;
  const target = new THREE.Vector3(0, size.y * 0.5, 0);

  const position = target.clone().addScaledVector(direction, distance);
  return { distance, target, position };
}

// Module whose slot sits nearest the middle of the assembly
export function hubCentreRecord(records) {
  return records.reduce((best, record) => {
    const d = state.hubLayout.slots.get(record.id).position.lengthSq();
    return !best || d < best.d ? { record, d } : best;
  }, null)?.record;
}

export function killHubTweens(record) {
  gsap.killTweensOf(record.holder.position);
  gsap.killTweensOf(record.holder.scale);
  gsap.killTweensOf(record.root.position);
  gsap.killTweensOf(record.root.rotation);
}

// Unsnap (the disconnect Thanos snap turned off in settings): the module pulls off its
// magnets outward and shrinks away on the hub timeline. Returns how long until
// it is gone.
export function unsnapHubModule(record, outward) {
  const { holder } = record;
  const { x, z } = holder.position;
  killHubTweens(record);
  state.hubTimeline.to(holder.position, {
    x: x + outward.x * HUB_SLIDE_M,
    z: z + outward.z * HUB_SLIDE_M,
    duration: 0.4,
    ease: 'power2.out',
  }, 0);
  state.hubTimeline.to(holder.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.2, ease: 'power2.in' }, 0.2);
  if (record.hubShadowFade) {
    gsap.killTweensOf(record.hubShadowFade);
    state.hubTimeline.to(record.hubShadowFade, { value: 0, duration: 0.25 }, 0.15);
  }
  return 0.4;
}

// Direction a module slides along the table to reach its slot, pointing away
// from the module it snaps onto
export function hubJoinDirection(slot, anchorSlot) {
  const dx = slot.position.x - anchorSlot.position.x;
  const dz = slot.position.z - anchorSlot.position.z;
  if (Math.abs(dx) >= Math.abs(dz) && Math.abs(dx) > 1e-6) {
    return new THREE.Vector3(Math.sign(dx), 0, 0);
  }
  return new THREE.Vector3(0, 0, Math.sign(dz) || 1);
}

// Whether a slot has modules to its left and right in the same row
export function hubRowNeighbours(id, layout) {
  const slot = layout.slots.get(id);
  let left = false;
  let right = false;
  layout.slots.forEach((other, otherId) => {
    if (otherId === id || Math.abs(other.position.z - slot.position.z) > 1e-6) return;
    if (other.position.x < slot.position.x) left = true;
    else right = true;
  });
  return { left, right };
}

// Direction a module is plugged in from or pulled out toward: out the open end
// of its row, or straight out of the row (away from any other row) when it
// sits between two neighbours
export function hubPlugDirection(id, layout) {
  const { left, right } = hubRowNeighbours(id, layout);
  if (left !== right) return new THREE.Vector3(left ? 1 : -1, 0, 0);
  return new THREE.Vector3(0, 0, layout.slots.get(id).labelBehind ? -1 : 1);
}
