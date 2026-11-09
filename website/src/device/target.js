// The module on screen as flashing and live input see it, with its PCB and its
// controls keyed by firmware control ID. A silhouette stands for a preset with
// no model: it can show flash progress, but its controls are not that preset's.
import * as THREE from 'three';
import { currentModelId, loadedModels } from '../models/carousel.js';
import { applyRecordExplodeProgress } from '../models/explode.js';
import { partStates } from '../models/interactive-parts.js';
import { presetForModel } from './presets.js';
import { silhouette } from './silhouette.js';

const ROW_TOLERANCE_M = 0.008;
const cache = new WeakMap();

function sortRowMajor(entries) {
  const sorted = [...entries].sort((a, b) => a.position.z - b.position.z);
  const rows = [];
  sorted.forEach((entry) => {
    const row = rows.at(-1);
    if (row && Math.abs(entry.position.z - row[0].position.z) < ROW_TOLERANCE_M) row.push(entry);
    else rows.push([entry]);
  });
  return rows.flatMap((row) => row.sort((a, b) => a.position.x - b.position.x));
}

// Firmware IDs follow physical position (D21): keys first, then pots or faders,
// then encoders, each row-major from the top-left as seen from the front. In
// the model's own frame the top row is furthest from the viewer (lowest z).
export function controlMapForRecord(record) {
  const inverse = record.root.matrixWorld.clone().invert();
  const entries = [...record.interactiveNodes.values()].map((node) => {
    const position = node.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse);
    return { node, type: partStates.get(node)?.definition.type, position };
  });
  const groups = [
    entries.filter((entry) => entry.type === 'key' || entry.type === 'button'),
    entries.filter((entry) => entry.type === 'pot' || entry.type === 'fader'),
    entries.filter((entry) => entry.type === 'encoder'),
  ];
  const map = new Map();
  groups.flatMap(sortRowMajor).forEach((entry, id) => map.set(id, entry.node));
  return map;
}

export function shownTarget() {
  const record = loadedModels.get(currentModelId);
  if (!record) return null;
  const shadow = silhouette();
  if (shadow?.record === record) {
    return {
      kind: 'silhouette',
      id: `silhouette:${record.id}`,
      preset: shadow.preset,
      pcbGroup: record.explodeGroups?.pcb || null,
      pcbMeshes: (record.layerEntries?.pcb || []).map((entry) => entry.mesh),
      setExplode: (progress) => applyRecordExplodeProgress(record, progress),
      controlNodes: new Map(),
    };
  }
  if (!cache.has(record)) {
    cache.set(record, {
      kind: 'model',
      id: record.id,
      record,
      preset: presetForModel(record.id),
      pcbGroup: record.explodeGroups?.pcb || null,
      pcbMeshes: (record.layerEntries?.pcb || []).map((entry) => entry.mesh),
      setExplode: (progress) => applyRecordExplodeProgress(record, progress),
      controlNodes: controlMapForRecord(record),
    });
  }
  return cache.get(record);
}
