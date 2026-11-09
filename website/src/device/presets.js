// STM32 module presets (firmware plan §4.2, ADR 0006) and their control layout.
import { MODELS } from '../models/manifest.js';

// Physical rows top to bottom, as seen from the front. Each row holds four
// keys, four encoders, four pots, or one fader.
export const PRESETS = [
  { number: 1, name: 'keys16', label: 'KEYS16', detail: '16 keys', rows: ['keys', 'keys', 'keys', 'keys'] },
  { number: 2, name: 'keys12_enc4', label: 'KEYS12_ENC4', detail: '12 keys · 4 encoders', rows: ['encoders', 'keys', 'keys', 'keys'] },
  { number: 3, name: 'keys12_pot4', label: 'KEYS12_POT4', detail: '12 keys · 4 pots', rows: ['keys', 'keys', 'keys', 'pots'] },
  { number: 4, name: 'keys8_fader1_enc4', label: 'KEYS8_FADER1_ENC4', detail: '8 keys · 4 encoders · 1 fader', rows: ['encoders', 'keys', 'keys', 'fader'] },
  { number: 5, name: 'enc4_fader3', label: 'ENC4_FADER3', detail: '4 encoders · 3 faders', rows: ['encoders', 'fader', 'fader', 'fader'] },
  { number: 6, name: 'keys8_pot4_enc4', label: 'KEYS8_POT4_ENC4', detail: '8 keys · 4 encoders · 4 pots', rows: ['encoders', 'keys', 'keys', 'pots'] },
];

// Wire control types (plan §8.4)
export const CONTROL_TYPES = { KEY: 1, POT: 2, FADER: 3, ENC: 4, ENC_PUSH: 5 };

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

// Every control with its ID: keys first, then pots or faders, then encoders,
// each group row-major from the top-left (plan §4.2, D21)
export function presetControls(preset) {
  const cells = { key: [], analog: [], encoder: [] };
  preset.rows.forEach((kind, row) => {
    if (kind === 'fader') {
      cells.analog.push({ type: 'fader', row, col: 0 });
      return;
    }
    for (let col = 0; col < 4; col++) {
      if (kind === 'keys') cells.key.push({ type: 'key', row, col });
      else if (kind === 'pots') cells.analog.push({ type: 'pot', row, col });
      else cells.encoder.push({ type: 'encoder', row, col });
    }
  });
  return [...cells.key, ...cells.analog, ...cells.encoder].map((cell, id) => ({ ...cell, id }));
}
