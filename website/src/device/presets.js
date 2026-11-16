// STM32 module presets (firmware plan §4.2, ADR 0006) and their control layout.
import { MODELS } from '../models/manifest.js';
import { PRESETS } from './preset-layouts.js';

export { PRESETS, presetControls } from './preset-layouts.js';

// Wire control types (plan §8.4)
export const CONTROL_TYPES = { KEY: 1, POT: 2, FADER: 3, ENC: 4, ENC_PUSH: 5 };

// What the UI calls a preset, for now
export function moduleName(preset) {
  return `Module ${preset.number}`;
}

export function presetByName(name) {
  return PRESETS.find((preset) => preset.name === name) || null;
}

// DIP 1–6 selects a preset at flash time; anything else is not a preset
export function presetForDip(dip) {
  return PRESETS.find((preset) => preset.number === dip) || null;
}

// The 3D model that shows this preset, or null when none exists yet
export function modelForPreset(name) {
  return MODELS.find((model) => model.firmwarePreset === name) || null;
}

export function presetForModel(modelId) {
  const model = MODELS.find((entry) => entry.id === modelId);
  return model?.firmwarePreset ? presetByName(model.firmwarePreset) : null;
}
