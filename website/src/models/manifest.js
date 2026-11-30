// Module list and spec data (manifest.json with built-in fallback) and the URL hash.
import { initializeFilamentColors } from '../colors/filaments.js';
import { currentModelId, loadedModels } from './carousel.js';
import { registerCustomModules } from './custom.js';
import { state } from '../state.js';

export let MODELS = [
  { id: 'Macropad 1 Assembly', name: 'Macropad 1', detail: '16 keys', slug: 'module-1', firmwarePreset: 'keys16' },
  { id: 'Macropad 2 Assembly', name: 'Macropad 2', detail: '12 keys · 4 encoders', slug: 'module-2', firmwarePreset: 'keys12_enc4' },
  { id: 'Macropad 3 Assembly', name: 'Macropad 3', detail: '12 keys · 4 pots', slug: 'module-3', firmwarePreset: 'keys12_pot4' },
  { id: 'Macropad 4 Assembly', name: 'Macropad 4', detail: '8 keys · 4 encoders · 1 fader', slug: 'module-4', firmwarePreset: 'keys8_fader1_enc4' },
  { id: 'Macropad 5 Assembly', name: 'Macropad 5', detail: '4 encoders · 3 faders', slug: 'module-5', firmwarePreset: 'enc4_fader3' },
  { id: 'Macropad 6 Assembly', name: 'Macropad 6', detail: '8 keys · 4 encoders · 4 pots', slug: 'module-6', firmwarePreset: 'keys8_pot4_enc4' },
  { id: 'Macropad 7 Assembly', name: 'Macropad 7', detail: '12 keys · 1 fader', slug: 'module-7', firmwarePreset: null },
  { id: 'Macropad 8 Assembly', name: 'Macropad 8', detail: '4 keys · 4 encoders · 4 pots · 1 fader', slug: 'module-8', firmwarePreset: null },
  { id: 'Macropad 9 Assembly', name: 'Macropad 9', detail: '4 encoders · 4 pots · 2 faders', slug: 'module-9', firmwarePreset: null },
  { id: 'Macropad 10 Assembly', name: 'Macropad 10', detail: '8 keys · 2 faders', slug: 'module-10', firmwarePreset: null },
  { id: 'Macropad 11 Assembly', name: 'Macropad 11', detail: '4 keys · 4 encoders · 2 faders', slug: 'module-11', firmwarePreset: null },
  { id: 'Macropad 12 Assembly', name: 'Macropad 12', detail: '4 keys · 3 faders', slug: 'module-12', firmwarePreset: null },
  { id: 'Macropad 13 Assembly', name: 'Macropad 13', detail: '12 keys · 2 encoders · 2 pots', slug: 'module-13', firmwarePreset: null },
  { id: 'Macropad 14 Assembly', name: 'Macropad 14', detail: '6 keys · 2 encoders · 2 faders', slug: 'module-14', firmwarePreset: null },
  { id: 'Macropad 15 Assembly', name: 'Macropad 15', detail: '12 keys · 2 encoders · 2 pots', slug: 'module-15', firmwarePreset: null },
  { id: 'Macropad 16 Assembly', name: 'Macropad 16', detail: '4 keys · 2 encoders · 2 pots · 2 faders', slug: 'module-16', firmwarePreset: null },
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
          'An STM32G030 microcontroller on the module PCB scans the 4×4 diode matrix and reports every key change over an RS-485 bus. The Raspberry Pi Pico hub polls each module and presents them to the computer as one class-compliant USB MIDI device.',
      },
    ],
    highlights: [
      '16 fully programmable MX mechanical keys',
      'Outemu Red linear switches (smooth 45g actuation)',
      'Kailh hot-swappable MX switch sockets',
      'Bambu Matte Ivory PLA acoustic-damped case',
      'Class-compliant USB MIDI notes through the Pico hub',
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
      { label: 'Encoders', value: '36-Detent + Click' },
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
          'Four 36-detent digital rotary encoders topped with knurled aluminum knobs and laser-etched index indicators. Each encoder features an integrated pushbutton switch for secondary modes.',
      },
      {
        heading: 'Docking & Hardware Bus',
        description:
          'Standardized 92.2 × 107.2 mm footprint with magnetic edge interlock. RJ45 patch cables carry power and the RS-485 data bus between the modules and the Raspberry Pi Pico hub.',
      },
    ],
    highlights: [
      '12 Outemu Blue clicky switches with audible jacket click',
      '4 precision rotary encoders with knurled aluminum knobs',
      'Pushbutton encoder switches for dual-mode navigation',
      'Dedicated timeline scrub, zoom, and volume rotation',
      'Encoder turns sent as relative MIDI CC, pushes as notes',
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
          'The STM32G030 on the module samples each pot with its 12-bit ADC and 16× hardware oversampling, then applies hysteresis so a resting knob sends nothing. Values reach the computer as 7-bit USB MIDI control changes through the Pico hub.',
      },
    ],
    highlights: [
      '12 Outemu Purple switches with soft tactile bump',
      '4 smooth 300° continuous analog potentiometers',
      'Rotary position indicator mark with live drag feedback',
      '12-bit high-resolution analog ADC oversampling',
      'Absolute USB MIDI CC output, 0–127 per pot',
    ],
    tags: ['Ableton Live', 'Color Grading', 'Analog Synth CC', 'Lightroom Sliders', 'MIDI'],
  },
  {
    id: 'Macropad 4 Assembly',
    index: 3,
    moduleNum: 4,
    tag: 'MODULE 04 · EDIT CONSOLE',
    title: 'Macropad 4',
    subtitle: 'Editing deck with 8 keys, quad rotary encoders and a 60mm fader.',
    badge: '8 Keys · 4 Enc · Fader',
    stats: [
      { label: 'Controls', value: '13 Controls' },
      { label: 'Switches', value: 'Blue + Purple' },
      { label: 'Fader Stroke', value: '60 mm' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Mechanical Key Bank',
        description:
          'Eight hot-swappable MX switches (Outemu Blue clicky and Purple tactile) under sculpted keycaps, with Kailh sockets so every switch can be changed without desoldering.',
      },
      {
        heading: '60mm Slide Fader',
        description:
          'A 60mm linear slide potentiometer with a fader cap and center-guided travel slot for volume, crossfades and automation.',
      },
      {
        heading: 'Rotary Encoders',
        description:
          'Four 36-detent rotary encoders with knurled aluminum knobs and an integrated pushbutton for scrubbing, zoom, panning and layer changes.',
      },
    ],
    highlights: [
      '8 Outemu Blue clicky and Purple tactile MX switches',
      '4 rotary encoders with pushbutton click',
      '1 precision 60mm linear slide potentiometer',
      'Hot-swap module docking on the shared hardware bus',
    ],
    tags: ['Premiere Pro', 'DaVinci Resolve', 'Timeline Scrub', 'Audio Levels', 'Shortcuts'],
  },
  {
    id: 'Macropad 5 Assembly',
    index: 4,
    moduleNum: 5,
    tag: 'MODULE 05 · STUDIO MIXER',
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
      'MIDI CC output for volume and channel mapping',
      'OBS Studio / Premiere Pro / DaVinci mixer integration',
    ],
    tags: ['OBS Studio', 'Broadcast Audio', 'Premiere Pro', 'Mixer Faders', 'DAW Volume'],
  },
  {
    id: 'Macropad 6 Assembly',
    index: 5,
    moduleNum: 6,
    tag: 'MODULE 06 · CONTROL SURFACE',
    title: 'Macropad 6',
    subtitle: 'Full control surface pairing 8 keys with quad encoders and quad analog pots.',
    badge: '4 Encoders · 4 Pots',
    stats: [
      { label: 'Controls', value: '16 Controls' },
      { label: 'Switches', value: 'Blue + Purple' },
      { label: 'Encoders', value: '36-Detent + Click' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Mechanical Key Bank',
        description:
          'Eight hot-swappable MX switches (Outemu Blue clicky and Purple tactile) under sculpted keycaps, with Kailh sockets so every switch can be changed without desoldering.',
      },
      {
        heading: 'Rotary Encoders',
        description:
          'Four 36-detent rotary encoders with knurled aluminum knobs and an integrated pushbutton for scrubbing, zoom, panning and layer changes.',
      },
      {
        heading: 'Analog Potentiometers',
        description:
          'Four smooth 300° sweep potentiometers for continuous parameters such as filter cutoff, color balance and send levels.',
      },
    ],
    highlights: [
      '8 Outemu Blue clicky and Purple tactile MX switches',
      '4 rotary encoders with pushbutton click',
      '4 smooth 300° analog potentiometers',
      'Hot-swap module docking on the shared hardware bus',
    ],
    tags: ['Ableton Live', 'Lightroom', 'Color Grading', 'MIDI', 'Synth CC'],
  },
  {
    id: 'Macropad 7 Assembly',
    index: 6,
    moduleNum: 7,
    tag: 'MODULE 07 · MACRO FADER',
    title: 'Macropad 7',
    subtitle: 'Twelve-key macro grid with a single 60mm master fader.',
    badge: '12 Keys · Fader',
    stats: [
      { label: 'Controls', value: '12 Keys + 1 Fader' },
      { label: 'Switches', value: 'Blue + Purple' },
      { label: 'Fader Stroke', value: '60 mm' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Mechanical Key Bank',
        description:
          'Twelve hot-swappable MX switches (Outemu Blue clicky and Purple tactile) under sculpted keycaps, with Kailh sockets so every switch can be changed without desoldering.',
      },
      {
        heading: '60mm Slide Fader',
        description:
          'A 60mm linear slide potentiometer with a fader cap and center-guided travel slot for volume, crossfades and automation.',
      },
      {
        heading: 'Docking & Hardware Bus',
        description:
          'Standardized 92.2 × 107.2 mm footprint with magnetic edge interlock. RJ45 patch cables carry power and the RS-485 data bus between the modules and the Raspberry Pi Pico hub.',
      },
    ],
    highlights: [
      '12 Outemu Blue clicky and Purple tactile MX switches',
      '1 precision 60mm linear slide potentiometer',
      'Hot-swap module docking on the shared hardware bus',
    ],
    tags: ['Streaming Deck', 'OBS Studio', 'Master Volume', 'Shortcuts', 'Scene Switching'],
  },
  {
    id: 'Macropad 8 Assembly',
    index: 7,
    moduleNum: 8,
    tag: 'MODULE 08 · FULL STACK',
    title: 'Macropad 8',
    subtitle: 'Every control type on one board: keys, encoders, pots and a fader.',
    badge: '4 Enc · 4 Pots · Fader',
    stats: [
      { label: 'Controls', value: '13 Controls' },
      { label: 'Switches', value: 'Outemu Blue' },
      { label: 'Fader Stroke', value: '60 mm' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Mechanical Key Bank',
        description:
          'Four hot-swappable MX switches (Outemu Blue clicky) under sculpted keycaps, with Kailh sockets so every switch can be changed without desoldering.',
      },
      {
        heading: '60mm Slide Fader',
        description:
          'A 60mm linear slide potentiometer with a fader cap and center-guided travel slot for volume, crossfades and automation.',
      },
      {
        heading: 'Rotary Encoders',
        description:
          'Four 36-detent rotary encoders with knurled aluminum knobs and an integrated pushbutton for scrubbing, zoom, panning and layer changes.',
      },
    ],
    highlights: [
      '4 Outemu Blue clicky MX switches',
      '4 rotary encoders with pushbutton click',
      '4 smooth 300° analog potentiometers',
      '1 precision 60mm linear slide potentiometer',
      'Hot-swap module docking on the shared hardware bus',
    ],
    tags: ['Ableton Live', 'Broadcast Audio', 'Synth CC', 'Lighting', 'MIDI'],
  },
  {
    id: 'Macropad 9 Assembly',
    index: 8,
    moduleNum: 9,
    tag: 'MODULE 09 · ANALOG MIXER',
    title: 'Macropad 9',
    subtitle: 'Keyless mixing deck with quad encoders, quad pots and dual faders.',
    badge: '2 Faders · 4 Enc · 4 Pots',
    stats: [
      { label: 'Controls', value: '10 Controls' },
      { label: 'Fader Stroke', value: '60 mm' },
      { label: 'Encoders', value: '36-Detent + Click' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: '60mm Slide Faders',
        description:
          'Two 60mm linear slide potentiometers with fader caps and center-guided travel slots for volume, crossfades and automation.',
      },
      {
        heading: 'Rotary Encoders',
        description:
          'Four 36-detent rotary encoders with knurled aluminum knobs and an integrated pushbutton for scrubbing, zoom, panning and layer changes.',
      },
      {
        heading: 'Analog Potentiometers',
        description:
          'Four smooth 300° sweep potentiometers for continuous parameters such as filter cutoff, color balance and send levels.',
      },
    ],
    highlights: [
      '4 rotary encoders with pushbutton click',
      '4 smooth 300° analog potentiometers',
      '2 precision 60mm linear slide potentiometers',
      'Hot-swap module docking on the shared hardware bus',
    ],
    tags: ['DAW Mixing', 'Broadcast Audio', 'EQ & Gain', 'Mixer Faders', 'MIDI'],
  },
  {
    id: 'Macropad 10 Assembly',
    index: 9,
    moduleNum: 10,
    tag: 'MODULE 10 · DUAL FADER DECK',
    title: 'Macropad 10',
    subtitle: 'Eight clicky keys above a pair of 60mm slide faders.',
    badge: '8 Keys · 2 Faders',
    stats: [
      { label: 'Controls', value: '8 Keys + 2 Faders' },
      { label: 'Switches', value: 'Outemu Blue' },
      { label: 'Fader Stroke', value: '60 mm' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Mechanical Key Bank',
        description:
          'Eight hot-swappable MX switches (Outemu Blue clicky) under sculpted keycaps, with Kailh sockets so every switch can be changed without desoldering.',
      },
      {
        heading: '60mm Slide Faders',
        description:
          'Two 60mm linear slide potentiometers with fader caps and center-guided travel slots for volume, crossfades and automation.',
      },
      {
        heading: 'Docking & Hardware Bus',
        description:
          'Standardized 92.2 × 107.2 mm footprint with magnetic edge interlock. RJ45 patch cables carry power and the RS-485 data bus between the modules and the Raspberry Pi Pico hub.',
      },
    ],
    highlights: [
      '8 Outemu Blue clicky MX switches',
      '2 precision 60mm linear slide potentiometers',
      'Hot-swap module docking on the shared hardware bus',
    ],
    tags: ['OBS Studio', 'Discord', 'Audio Levels', 'Crossfades', 'Streaming Deck'],
  },
  {
    id: 'Macropad 11 Assembly',
    index: 10,
    moduleNum: 11,
    tag: 'MODULE 11 · MIX NAVIGATOR',
    title: 'Macropad 11',
    subtitle: 'Quad encoders and four keys over twin 60mm faders.',
    badge: '4 Enc · 2 Faders',
    stats: [
      { label: 'Controls', value: '10 Controls' },
      { label: 'Switches', value: 'Outemu Blue' },
      { label: 'Fader Stroke', value: '60 mm' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Mechanical Key Bank',
        description:
          'Four hot-swappable MX switches (Outemu Blue clicky) under sculpted keycaps, with Kailh sockets so every switch can be changed without desoldering.',
      },
      {
        heading: '60mm Slide Faders',
        description:
          'Two 60mm linear slide potentiometers with fader caps and center-guided travel slots for volume, crossfades and automation.',
      },
      {
        heading: 'Rotary Encoders',
        description:
          'Four 36-detent rotary encoders with knurled aluminum knobs and an integrated pushbutton for scrubbing, zoom, panning and layer changes.',
      },
    ],
    highlights: [
      '4 Outemu Blue clicky MX switches',
      '4 rotary encoders with pushbutton click',
      '2 precision 60mm linear slide potentiometers',
      'Hot-swap module docking on the shared hardware bus',
    ],
    tags: ['DAW Volume', 'Timeline Scrub', 'Premiere Pro', 'Mixer Faders', 'OBS Studio'],
  },
  {
    id: 'Macropad 12 Assembly',
    index: 11,
    moduleNum: 12,
    tag: 'MODULE 12 · FADER BANK',
    title: 'Macropad 12',
    subtitle: 'Triple 60mm fader bank with a row of four shortcut keys.',
    badge: '4 Keys · 3 Faders',
    stats: [
      { label: 'Controls', value: '4 Keys + 3 Faders' },
      { label: 'Switches', value: 'Outemu Blue' },
      { label: 'Fader Stroke', value: '60 mm' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Mechanical Key Bank',
        description:
          'Four hot-swappable MX switches (Outemu Blue clicky) under sculpted keycaps, with Kailh sockets so every switch can be changed without desoldering.',
      },
      {
        heading: '60mm Slide Faders',
        description:
          'Three 60mm linear slide potentiometers with fader caps and center-guided travel slots for volume, crossfades and automation.',
      },
      {
        heading: 'Docking & Hardware Bus',
        description:
          'Standardized 92.2 × 107.2 mm footprint with magnetic edge interlock. RJ45 patch cables carry power and the RS-485 data bus between the modules and the Raspberry Pi Pico hub.',
      },
    ],
    highlights: [
      '4 Outemu Blue clicky MX switches',
      '3 precision 60mm linear slide potentiometers',
      'Hot-swap module docking on the shared hardware bus',
    ],
    tags: ['Broadcast Audio', 'Mixer Faders', 'DAW Volume', 'Lighting', 'OBS Studio'],
  },
  {
    id: 'Macropad 13 Assembly',
    index: 12,
    moduleNum: 13,
    tag: 'MODULE 13 · HYBRID KEYPAD',
    title: 'Macropad 13',
    subtitle: 'Twelve keys with an encoder and a pot in each corner.',
    badge: '12 Keys · 2 Enc · 2 Pots',
    stats: [
      { label: 'Controls', value: '16 Controls' },
      { label: 'Switches', value: 'Blue + Purple' },
      { label: 'Encoders', value: '36-Detent + Click' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Mechanical Key Bank',
        description:
          'Twelve hot-swappable MX switches (Outemu Blue clicky and Purple tactile) under sculpted keycaps, with Kailh sockets so every switch can be changed without desoldering.',
      },
      {
        heading: 'Dual Rotary Encoders',
        description:
          'Two 36-detent rotary encoders with knurled aluminum knobs and an integrated pushbutton for scrubbing, zoom, panning and layer changes.',
      },
      {
        heading: 'Analog Potentiometers',
        description:
          'Two smooth 300° sweep potentiometers for continuous parameters such as filter cutoff, color balance and send levels.',
      },
    ],
    highlights: [
      '12 Outemu Blue clicky and Purple tactile MX switches',
      '2 rotary encoders with pushbutton click',
      '2 smooth 300° analog potentiometers',
      'Hot-swap module docking on the shared hardware bus',
    ],
    tags: ['Blender', 'CAD / Fusion 360', 'Photoshop', 'Brush Size', 'Shortcuts'],
  },
  {
    id: 'Macropad 14 Assembly',
    index: 13,
    moduleNum: 14,
    tag: 'MODULE 14 · COMPACT MIXER',
    title: 'Macropad 14',
    subtitle: 'Six keys and two encoders above a pair of 60mm faders.',
    badge: '6 Keys · 2 Enc · 2 Faders',
    stats: [
      { label: 'Controls', value: '10 Controls' },
      { label: 'Switches', value: 'Outemu Blue' },
      { label: 'Fader Stroke', value: '60 mm' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Mechanical Key Bank',
        description:
          'Six hot-swappable MX switches (Outemu Blue clicky) under sculpted keycaps, with Kailh sockets so every switch can be changed without desoldering.',
      },
      {
        heading: '60mm Slide Faders',
        description:
          'Two 60mm linear slide potentiometers with fader caps and center-guided travel slots for volume, crossfades and automation.',
      },
      {
        heading: 'Dual Rotary Encoders',
        description:
          'Two 36-detent rotary encoders with knurled aluminum knobs and an integrated pushbutton for scrubbing, zoom, panning and layer changes.',
      },
    ],
    highlights: [
      '6 Outemu Blue clicky MX switches',
      '2 rotary encoders with pushbutton click',
      '2 precision 60mm linear slide potentiometers',
      'Hot-swap module docking on the shared hardware bus',
    ],
    tags: ['OBS Studio', 'Discord', 'Audio Levels', 'Timeline Scrub', 'Streaming Deck'],
  },
  {
    id: 'Macropad 15 Assembly',
    index: 14,
    moduleNum: 15,
    tag: 'MODULE 15 · STAGGERED HYBRID',
    title: 'Macropad 15',
    subtitle: 'Twelve keys with encoders and pots set into a staggered layout.',
    badge: '12 Keys · 2 Enc · 2 Pots',
    stats: [
      { label: 'Controls', value: '16 Controls' },
      { label: 'Switches', value: 'Blue + Purple' },
      { label: 'Encoders', value: '36-Detent + Click' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Mechanical Key Bank',
        description:
          'Twelve hot-swappable MX switches (Outemu Blue clicky and Purple tactile) under sculpted keycaps, with Kailh sockets so every switch can be changed without desoldering.',
      },
      {
        heading: 'Dual Rotary Encoders',
        description:
          'Two 36-detent rotary encoders with knurled aluminum knobs and an integrated pushbutton for scrubbing, zoom, panning and layer changes.',
      },
      {
        heading: 'Analog Potentiometers',
        description:
          'Two smooth 300° sweep potentiometers for continuous parameters such as filter cutoff, color balance and send levels.',
      },
    ],
    highlights: [
      '12 Outemu Blue clicky and Purple tactile MX switches',
      '2 rotary encoders with pushbutton click',
      '2 smooth 300° analog potentiometers',
      'Hot-swap module docking on the shared hardware bus',
    ],
    tags: ['Blender', 'Photoshop', 'Figma', 'Zoom & Pan', 'Shortcuts'],
  },
  {
    id: 'Macropad 16 Assembly',
    index: 15,
    moduleNum: 16,
    tag: 'MODULE 16 · ALL-IN-ONE',
    title: 'Macropad 16',
    subtitle: 'Compact all-rounder with keys, encoders, pots and dual faders.',
    badge: '2 Faders · 2 Enc · 2 Pots',
    stats: [
      { label: 'Controls', value: '10 Controls' },
      { label: 'Switches', value: 'Blue + Purple' },
      { label: 'Fader Stroke', value: '60 mm' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Mechanical Key Bank',
        description:
          'Four hot-swappable MX switches (Outemu Blue clicky and Purple tactile) under sculpted keycaps, with Kailh sockets so every switch can be changed without desoldering.',
      },
      {
        heading: '60mm Slide Faders',
        description:
          'Two 60mm linear slide potentiometers with fader caps and center-guided travel slots for volume, crossfades and automation.',
      },
      {
        heading: 'Dual Rotary Encoders',
        description:
          'Two 36-detent rotary encoders with knurled aluminum knobs and an integrated pushbutton for scrubbing, zoom, panning and layer changes.',
      },
    ],
    highlights: [
      '4 Outemu Blue clicky and Purple tactile MX switches',
      '2 rotary encoders with pushbutton click',
      '2 smooth 300° analog potentiometers',
      '2 precision 60mm linear slide potentiometers',
      'Hot-swap module docking on the shared hardware bus',
    ],
    tags: ['Ableton Live', 'OBS Studio', 'Lighting', 'Mixer Faders', 'MIDI'],
  },
];

export function parseUrlState() {
  const hash = (window.location.hash || '').toLowerCase().replace(/^#\/?/, '');
  let modelIndex = 0;
  const isExploded = hash.includes('explode');
  const cleanHash = hash.replace(/-?exploded?/, '').trim();

  if (cleanHash && MODELS && MODELS.length > 0) {
    // Exact slug first: '#module-11' also contains 'module-1'
    const exactIdx = MODELS.findIndex((m) => (m.slug || '').toLowerCase() === cleanHash);
    const matchedIdx = exactIdx !== -1 ? exactIdx : MODELS.findIndex((m, idx) => {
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

// The Hardware Downloads cards per module (public/downloads/index.json, built
// by scripts/downloads/build.mjs); null when it could not be loaded
async function loadDownloads(cleanBase) {
  try {
    const res = await fetch(`${cleanBase}downloads/index.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()).modules || null;
  } catch (err) {
    console.warn('[OpenMacropad] Could not load the hardware downloads:', err);
    return null;
  }
}

export async function loadManifest() {
  const baseUrl = import.meta.env.BASE_URL || './';
  const cleanBase = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
  const downloads = loadDownloads(cleanBase);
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
  const cards = await downloads;
  for (const info of MODULE_INFO_DATA) info.downloads = cards?.[info.moduleNum] ?? null;
  // Modules built in the Layout Studio follow the sixteen.
  await registerCustomModules();
  initializeFilamentColors(MODELS);
}
