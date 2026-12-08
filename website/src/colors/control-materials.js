// Settings > Colors on the models: keycap, knob (and fader cap) and knob
// indicator colours per module, saved by module ID (control-colors.js).
import * as THREE from 'three';
import { gsap } from 'gsap';
import { loadedModels } from '../models/carousel.js';
import { BAMBU_PLA_MATTE_COLORS, getColorByName } from './filaments.js';
import {
  CONTROL_COLORS_KEY,
  CONTROL_PARTS,
  copyControlColorsToAll,
  moduleControlColors,
  parseControlColors,
  resetModuleControlColors,
  setModuleControlColor,
} from './control-colors.js';

let saved = null;

function savedColors() {
  if (!saved) {
    try {
      saved = parseControlColors(localStorage.getItem(CONTROL_COLORS_KEY), BAMBU_PLA_MATTE_COLORS.map((c) => c.name));
    } catch {
      saved = {};
    }
  }
  return saved;
}

function store(next) {
  saved = next;
  try {
    localStorage.setItem(CONTROL_COLORS_KEY, JSON.stringify(saved));
  } catch {
    // Private windows and blocked storage keep them for this visit only
  }
  window.dispatchEvent(new CustomEvent('macropad:control-colors-change'));
}

export const controlColorsFor = (id) => moduleControlColors(savedColors(), id);
export const controlColorsChanged = (id) => Boolean(savedColors()[id]);

// Each material's own colour, kept the first time it is tinted: the default
// puts it back exactly, so a module never changed looks as it always has
const baseColors = new WeakMap();

function partMaterials(record, part) {
  if (part === 'keycaps') return record.keycapMaterials || [];
  if (part === 'knobs') return [...(record.knobMaterials || []), ...(record.faderMaterials || [])];
  return record.indicatorMaterials || [];
}

const DEFAULTS = Object.fromEntries(CONTROL_PARTS.map((part) => [part.id, part.default]));

export function applyRecordControlColors(record, animate = false) {
  if (!record) return;
  const colors = controlColorsFor(record.id);
  for (const part of CONTROL_PARTS.map((p) => p.id)) {
    const name = colors[part];
    for (const material of partMaterials(record, part)) {
      if (!material?.color) continue;
      if (!baseColors.has(material)) baseColors.set(material, material.color.clone());
      const target = name === DEFAULTS[part] ? baseColors.get(material) : new THREE.Color(getColorByName(name).hex);
      gsap.killTweensOf(material.color);
      if (animate) {
        gsap.to(material.color, { r: target.r, g: target.g, b: target.b, duration: 0.28, ease: 'power2.out' });
      } else {
        material.color.copy(target);
      }
    }
  }
}

function refresh(ids, animate = true) {
  for (const id of ids) applyRecordControlColors(loadedModels.get(id), animate);
}

export function setControlColor(id, part, name) {
  store(setModuleControlColor(savedColors(), id, part, name));
  refresh([id]);
}

export function resetControlColors(id) {
  store(resetModuleControlColors(savedColors(), id));
  refresh([id]);
}

export function useControlColorsEverywhere(id, ids) {
  store(copyControlColorsToAll(savedColors(), id, ids));
  refresh(ids);
}

// For Undo after a reset or "Use on every module"
export const controlColorsSnapshot = () => structuredClone(savedColors());

export function restoreControlColors(snapshot, ids) {
  store(structuredClone(snapshot));
  refresh(ids);
}
