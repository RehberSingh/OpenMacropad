// Module list and spec data (manifest.json with built-in fallback) and the URL hash.
import { initializeFilamentColors } from '../colors/filaments.js';
import { currentModelId, loadedModels } from './carousel.js';
import { state } from '../state.js';

export let MODELS = [
  { id: 'Macropad 1 Assembly', name: 'Macropad 1', detail: '16 keys', slug: 'module-1', firmwarePreset: 'keys16' },
  { id: 'Macropad 2 Assembly', name: 'Macropad 2', detail: '12 keys · 4 encoders', slug: 'module-2', firmwarePreset: 'keys12_enc4' },
  { id: 'Macropad 3 Assembly', name: 'Macropad 3', detail: '12 keys · 4 pots', slug: 'module-3', firmwarePreset: 'keys12_pot4' },
  { id: 'Macropad 5 Assembly', name: 'Macropad 5', detail: '4 encoders · 3 faders', slug: 'module-5', firmwarePreset: 'enc4_fader3' },
];

// ---------------------------------------------------------------------------
// Module Specifications & Info Pane
// ---------------------------------------------------------------------------

export let MODULE_INFO_DATA = [
  {
    id: 'Macropad 1 Assembly',
    index: 0,
    moduleNum: 1,
    tag: 'MODULE 01 · 16-KEY MATRIX',
    title: 'Macropad 1',
    subtitle: 'High-density 4×4 mechanical grid for macro power users, shortcuts & streaming.',
    badge: 'Linear · Hot-Swap',
    stats: [
      { label: 'Controls', value: '16 Keys' },
      { label: 'Switches', value: 'Outemu Red' },
      { label: 'Travel', value: '3.5 mm' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Switch Architecture',
        description:
          'Equipped with 16 Outemu Red linear switches (45gf actuation force) featuring a silky smooth downstroke and low acoustic footprint. Integrated Kailh hot-swap sockets allow full key switch swapping without desoldering.',
      },
      {
        heading: 'Industrial Design',
        description:
          'Enclosed in a Bambu Matte Ivory White PLA chassis with a textured 0.16mm layer surface. Acoustic cavity ribbing minimizes case ping and resonant hollow frequencies.',
      },
      {
        heading: 'Controller & Interconnect',
        description:
          'Powered by a dual-core RP2040 microcontroller running QMK/VIAL firmware. Features 4 customizable memory layers, USB-C connectivity, and side docking bus pins.',
      },
    ],
    highlights: [
      '16 fully programmable MX mechanical keys',
      'Outemu Red linear switches (smooth 45g actuation)',
      'Kailh hot-swappable MX switch sockets',
      'Bambu Matte Ivory PLA acoustic-damped case',
      'QMK & VIAL real-time GUI macro remapping',
    ],
    tags: ['Blender', 'Photoshop', 'Unreal Engine', 'Dev Shortcuts', 'Streaming Deck'],
  },
  {
    id: 'Macropad 2 Assembly',
    index: 1,
    moduleNum: 2,
    tag: 'MODULE 02 · HYBRID NAVIGATION',
    title: 'Macropad 2',
    subtitle: 'Precision hybrid deck pairing 12 clicky keys with quad rotary encoders.',
    badge: 'Clicky · 4 Encoders',
    stats: [
      { label: 'Controls', value: '12 Keys + 4 Enc' },
      { label: 'Switches', value: 'Outemu Blue' },
      { label: 'Encoders', value: '24-Detent + Click' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Tactile Click Switches',
        description:
          'Custom fitted with 12 Outemu Blue clicky switches (50gf actuation force) engineered with audible tactile feedback jackets for positive confirmation during precision CAD work and shortcut execution.',
      },
      {
        heading: 'Quad Stepped Encoders',
        description:
          'Four 24-detent digital rotary encoders topped with knurled aluminum knobs and laser-etched index indicators. Each encoder features an integrated pushbutton switch for secondary modes.',
      },
      {
        heading: 'Docking & Hardware Bus',
        description:
          'Standardized 92.2 × 107.2 mm footprint with magnetic edge interlock. Gold-plated ENIG PCB pads ensure reliable power and signal distribution across modular assemblies.',
      },
    ],
    highlights: [
      '12 Outemu Blue clicky switches with audible jacket click',
      '4 precision rotary encoders with knurled aluminum knobs',
      'Pushbutton encoder switches for dual-mode navigation',
      'Dedicated timeline scrub, zoom, and volume rotation',
      'Full QMK/VIAL encoder layer mapping',
    ],
    tags: ['CAD / Fusion 360', 'DaVinci Resolve', 'Timeline Scrub', 'Audio Zoom', 'Figma'],
  },
  {
    id: 'Macropad 3 Assembly',
    index: 2,
    moduleNum: 3,
    tag: 'MODULE 03 · ANALOG PARAMETER',
    title: 'Macropad 3',
    subtitle: 'Tactile keypad featuring quad continuous 300° analog potentiometers.',
    badge: 'Tactile · 4 Pots',
    stats: [
      { label: 'Controls', value: '12 Keys + 4 Pots' },
      { label: 'Switches', value: 'Outemu Purple' },
      { label: 'Pot Angle', value: '300° Sweep' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Quiet Tactile Switches',
        description:
          'Configured with 12 Outemu Purple tactile switches (45gf actuation). Delivers a distinct, responsive bump without the loud acoustic click of blue switches, ideal for focused studio environments.',
      },
      {
        heading: 'Smooth Analog Potentiometers',
        description:
          'Four 300° continuous analog sweep potentiometers with low-friction rotational dampening. Ideal for synth filter sweeps, color balance grading, and continuous parameter tuning.',
      },
      {
        heading: 'Analog Filtering Subsystem',
        description:
          'Hardware RC filtering and 12-bit ADC oversampling on the RP2040 core guarantee noise-free, jitter-free analog control value transmission over USB-MIDI and HID.',
      },
    ],
    highlights: [
      '12 Outemu Purple switches with soft tactile bump',
      '4 smooth 300° continuous analog potentiometers',
      'Rotary position indicator mark with live drag feedback',
      '12-bit high-resolution analog ADC oversampling',
      'USB-MIDI CC & HID gamepad analog axis output',
    ],
    tags: ['Ableton Live', 'Color Grading', 'Analog Synth CC', 'Lightroom Sliders', 'MIDI'],
  },
  {
    id: 'Macropad 5 Assembly',
    index: 3,
    moduleNum: 4,
    tag: 'MODULE 04 · STUDIO MIXER',
    title: 'Macropad 5',
    subtitle: 'Broadcast audio mixing console with quad encoders & triple slide faders.',
    badge: '3 Faders · 4 Encoders',
    stats: [
      { label: 'Controls', value: '3 Faders + 4 Enc' },
      { label: 'Fader Stroke', value: '60 mm' },
      { label: 'Encoders', value: '4 Detented' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Triple 60mm Slide Faders',
        description:
          'Three high-durability 60mm linear slide potentiometers with custom aluminum fader caps and center-guided travel slots, tuned for broadcast volume automation and crossfades.',
      },
      {
        heading: 'Quad Rotary Gallery',
        description:
          'Four top-mounted stepped rotary encoders provide immediate fingertip access to panning, EQ frequency bands, gain trims, or multi-track send levels.',
      },
      {
        heading: 'Studio Ergonomics',
        description:
          'Dual-tier ergonomic profile with 26° inclined faceplate and non-slip silicone base pads to withstand continuous slider manipulation during live broadcast sessions.',
      },
    ],
    highlights: [
      '3 precision 60mm linear slide potentiometers',
      '4 stepped rotary encoders with pushbutton click',
      'Dual-tier studio console faceplate angle',
      'Mackie Control & MIDI CC volume channel mapping',
      'OBS Studio / Premiere Pro / DaVinci mixer integration',
    ],
    tags: ['OBS Studio', 'Broadcast Audio', 'Premiere Pro', 'Mixer Faders', 'DAW Volume'],
  },
];

export function parseUrlState() {
  const hash = (window.location.hash || '').toLowerCase().replace(/^#\/?/, '');
  let modelIndex = 0;
  const isExploded = hash.includes('explode');
  const cleanHash = hash.replace(/-?exploded?/, '').trim();

  if (cleanHash && MODELS && MODELS.length > 0) {
    const matchedIdx = MODELS.findIndex((m, idx) => {
      const slug = (m.slug || `module-${idx + 1}`).toLowerCase();
      const id = (m.id || '').toLowerCase();
      const name = (m.name || '').toLowerCase();
      if (cleanHash === slug || cleanHash.includes(slug)) return true;
      if (cleanHash === `module-${idx + 1}` || cleanHash === `macropad-${idx + 1}` || cleanHash === `${idx + 1}`) return true;
      if (id && cleanHash.includes(id)) return true;
      if (name && cleanHash.includes(name)) return true;
      return false;
    });
    if (matchedIdx !== -1) {
      modelIndex = matchedIdx;
    }
  }

  return { modelIndex, isExploded };
}

export function syncUrlHash() {
  if (state.isApplyingUrlHash) return;
  const record = loadedModels.get(currentModelId);
  if (!record) return;
  const modelEntry = MODELS[record.index] || MODELS[0];
  const slug = modelEntry.slug || `module-${record.index + 1}`;
  const explodePart = record.isExploded ? '-exploded' : '';
  const newHash = `#${slug}${explodePart}`;

  if (window.location.hash !== newHash) {
    history.replaceState(null, '', newHash);
  }
}

export async function loadManifest() {
  const baseUrl = import.meta.env.BASE_URL || './';
  const cleanBase = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
  try {
    const res = await fetch(`${cleanBase}manifest.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && Array.isArray(data.modules) && data.modules.length > 0) {
      MODELS = data.modules.map((m) => ({
        id: m.id,
        name: m.name,
        detail: m.detail || '',
        slug: m.slug,
        assets: m.assets,
        // STM32 CMake preset this model shows (firmware/stm32/CMakePresets.json)
        firmwarePreset: m.firmwarePreset || null,
      }));
      MODULE_INFO_DATA = data.modules.map((m, idx) => ({
        ...m,
        index: idx,
      }));
      console.log(`[OpenMacropad] Loaded ${MODELS.length} module(s) dynamically from manifest.json`);
    }
  } catch (err) {
    console.warn('[OpenMacropad] Could not load manifest.json, continuing with fallback:', err);
  }
  initializeFilamentColors(MODELS);
}
