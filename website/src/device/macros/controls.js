// The controls macros attach to, on the 3D modules: which bus address and
// firmware control ID a part is (Macropad N sits at address N, and IDs follow
// target.js), picking one with the pointer, and markers pinned over the ones
// that have a macro.
import * as THREE from 'three';
import { getCanvasRect } from '../../core/viewport.js';
import { addFrameHook } from '../../core/frame-hooks.js';
import { camera, renderer } from '../../core/scene.js';
import { pickAt } from '../../ui/hover.js';
import { hubAttachedIds } from '../../hub/layout.js';
import { currentModelId, loadedModels } from '../../models/carousel.js';
import { MODELS } from '../../models/manifest.js';
import { partStates } from '../../models/interactive-parts.js';
import { setControlPickHandler } from '../../interaction/gestures.js';
import { state } from '../../state.js';
import { controlMapForRecord } from '../target.js';

const KIND_LABELS = { key: 'Key', encoder: 'Encoder', pot: 'Pot', fader: 'Fader' };
const PULSE_MS = 650;
const TOP_SINK = 0.3;

// record -> [{ addr, control, kind, label, node, modelName }]
const recordControls = new WeakMap();
const nodeControls = new WeakMap();

export function addressForModelId(modelId) {
  const model = MODELS.find((entry) => entry.id === modelId);
  const match = model?.slug?.match(/^module-(\d+)$/);
  return match ? Number(match[1]) : null;
}

function kindForPart(type) {
  if (type === 'key' || type === 'button') return 'key';
  return type === 'encoder' || type === 'pot' || type === 'fader' ? type : null;
}

export function controlsForRecord(record) {
  if (recordControls.has(record)) return recordControls.get(record);
  const addr = addressForModelId(record.id);
  const model = MODELS.find((entry) => entry.id === record.id);
  const counts = {};
  const list = [];
  if (addr !== null) {
    controlMapForRecord(record).forEach((node, control) => {
      const kind = kindForPart(partStates.get(node)?.definition.type);
      if (!kind) return;
      counts[kind] = (counts[kind] || 0) + 1;
      const entry = { addr, control, kind, label: `${KIND_LABELS[kind]} ${counts[kind]}`, node, modelName: model?.name || `Address ${addr}` };
      list.push(entry);
      nodeControls.set(node, entry);
    });
  }
  recordControls.set(record, list);
  return list;
}

export function controlForNode(node) {
  if (nodeControls.has(node)) return nodeControls.get(node);
  for (const record of loadedModels.values()) {
    controlsForRecord(record);
    if (nodeControls.has(node)) return nodeControls.get(node);
  }
  return null;
}

export function recordForAddress(addr) {
  const model = MODELS.find((entry) => entry.slug === `module-${addr}`);
  return model ? loadedModels.get(model.id) || null : null;
}

export function controlsForAddress(addr) {
  const record = recordForAddress(addr);
  return record ? controlsForRecord(record) : [];
}

export function controlLabel(addr, control) {
  const entry = controlsForAddress(addr).find((c) => c.control === control);
  const model = MODELS.find((m) => m.slug === `module-${addr}`);
  return { label: entry?.label || `Control ${control + 1}`, moduleName: model?.name || `Address ${addr}`, kind: entry?.kind || null };
}

// The modules on screen: on the hub, every attached one; otherwise the one shown
export function visibleRecords() {
  if (state.hubConnected) {
    return [...hubAttachedIds].map((id) => loadedModels.get(id)).filter((record) => record?.holder?.visible);
  }
  const record = loadedModels.get(currentModelId);
  return record ? [record] : [];
}

// ---------------------------------------------------------------------------
// Picking
// ---------------------------------------------------------------------------

// onPick(control) returns true when it took the click (the editor is open)
export function setupControlPicking({ onPick, onContextPick }) {
  setControlPickHandler((hit) => {
    const control = controlForNode(hit.meta?.node);
    return control ? onPick(control) : false;
  });
  renderer.domElement.addEventListener('contextmenu', (event) => {
    const hit = pickAt(event.clientX, event.clientY);
    const control = hit && controlForNode(hit.meta?.node);
    if (!control) return;
    event.preventDefault();
    onContextPick(control);
  });
}

// ---------------------------------------------------------------------------
// Markers
// ---------------------------------------------------------------------------

const markerEls = new Map(); // "addr:control" -> element
const tops = new WeakMap();
const anchor = new THREE.Vector3();
const box = new THREE.Box3();
let layer = null;
let markersShown = false;
// Markers mid-pulse, which show even with the editor closed
const pulsing = new Set();
// Any marker showing after the last frame, so an idle viewer skips the walk
let markersOut = false;
// () => Map("addr:control" -> { text, inherited, selected })
let markerSource = () => new Map();

function keyOf(addr, control) {
  return `${addr}:${control}`;
}

// The centre of the part's top, in the part's own frame, measured once at
// rest: a key's origin sits at its pivot, not under its middle
function topAnchor(node) {
  if (!tops.has(node)) {
    box.setFromObject(node);
    // Sculpted keycaps peak at the back; a little below the peak is the
    // middle of the face you see
    const y = box.max.y - (box.max.y - box.min.y) * TOP_SINK;
    const top = new THREE.Vector3((box.min.x + box.max.x) / 2, y, (box.min.z + box.max.z) / 2);
    tops.set(node, node.worldToLocal(top));
  }
  return tops.get(node);
}

function markerFor(entry) {
  const key = keyOf(entry.addr, entry.control);
  let el = markerEls.get(key);
  if (!el) {
    el = document.createElement('div');
    el.className = 'macro-marker';
    el.innerHTML = '<span class="macro-marker-dot"></span><span class="macro-marker-text"></span>';
    layer.append(el);
    markerEls.set(key, el);
  }
  return el;
}

function positionMarkers() {
  if (!layer || (!markersShown && !pulsing.size && !markersOut)) return;
  const info = markersShown ? markerSource() : new Map();
  const rect = getCanvasRect(renderer.domElement);
  const seen = new Set();
  visibleRecords().forEach((record) => {
    controlsForRecord(record).forEach((entry) => {
      const key = keyOf(entry.addr, entry.control);
      const data = info.get(key);
      if (!data && !pulsing.has(key)) return;
      const el = markerFor(entry);
      seen.add(key);
      anchor.copy(topAnchor(entry.node));
      entry.node.localToWorld(anchor);
      anchor.project(camera);
      const x = rect.left + (anchor.x * 0.5 + 0.5) * rect.width;
      const y = rect.top + (-anchor.y * 0.5 + 0.5) * rect.height;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      el.hidden = anchor.z > 1;
      el.classList.toggle('bound', Boolean(data));
      el.classList.toggle('inherited', Boolean(data?.inherited));
      el.classList.toggle('selected', Boolean(data?.selected));
      const text = data?.text || '';
      if (el.title !== text) {
        el.querySelector('.macro-marker-text').textContent = text;
        el.title = text;
      }
    });
  });
  markerEls.forEach((el, key) => {
    if (!seen.has(key)) el.hidden = true;
  });
  markersOut = seen.size > 0;
}

export function setupMarkers(overlay, source) {
  layer = document.createElement('div');
  layer.className = 'macro-markers';
  layer.setAttribute('aria-hidden', 'true');
  overlay.append(layer);
  markerSource = source;
  addFrameHook(positionMarkers);
}

export function setMarkersShown(shown) {
  markersShown = shown;
  layer?.classList.toggle('editing', shown);
}

// A ring on the control when its macro runs, editor open or not
export function pulseControl(addr, control, error = false) {
  const record = recordForAddress(addr);
  if (!record || !visibleRecords().includes(record)) return;
  const entry = controlsForRecord(record).find((c) => c.control === control);
  if (!entry) return;
  const el = markerFor(entry);
  el.classList.remove('pulse', 'error');
  // Restart the animation
  void el.offsetWidth;
  el.classList.add('pulse');
  el.classList.toggle('error', error);
  const key = keyOf(addr, control);
  pulsing.add(key);
  clearTimeout(el.pulseTimer);
  el.pulseTimer = setTimeout(() => {
    el.classList.remove('pulse', 'error');
    pulsing.delete(key);
  }, PULSE_MS);
}
