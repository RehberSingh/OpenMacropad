// Photoshop and Lightroom Classic with their default shortcuts: dials for
// brush size and develop sliders, keys that hold a modifier for a temporary
// tool, and faders that rate and flag by position.
import { analog, dial, holdKeys, key, shortcut, zones } from '../../src/device/macros/pack-kit.js';
import { LIGHTROOM, PHOTOSHOP } from './apps.mjs';

const k = shortcut;
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

// ---------------------------------------------------------------------------
// Photoshop
// ---------------------------------------------------------------------------

// 1–9 and 0 set the brush's opacity to 10%–100%
const brushOpacity = zones(...DIGITS.map((digit) => [k(digit)]));

const paintTools = [
  key(0, 'Brush', [k('b')]),
  key(1, 'Eraser', [k('e')]),
  key(2, 'Healing brush', [k('j')]),
  key(3, 'Clone stamp', [k('s')]),
  // Held down with the key: the brush picks colours, or the canvas pans
  key(4, 'Pick colour (hold)', [holdKeys('Alt')]),
  key(5, 'Pan (hold)', [holdKeys('Space')]),
];

const photoshopDials = (first) => [
  dial(first, 'Brush size', [[k(']')], [k('[')]],
    { push: [k('x')], pushTurn: [[k('shift+]')], [k('shift+[')]], acceleration: true }),
  dial(first + 1, 'Zoom', [[k('primary+=')], [k('primary+-')]],
    { push: [k('primary+0')], doubleTap: [k('primary+1')] }),
  dial(first + 2, 'History', [[k('primary+shift+z')], [k('primary+z')]]),
  dial(first + 3, 'Layers', [[k('alt+]')], [k('alt+[')]],
    { push: [k('primary+alt+shift+n')], pushTurn: [[k('primary+]')], [k('primary+[')]] }),
];

// ---------------------------------------------------------------------------
// Lightroom Classic
// ---------------------------------------------------------------------------

// Shift with a flag or rating sets it and moves on to the next photo
const stars = (control, n) => key(control, `${n}★ and next`, [k(`shift+${n}`)]);
// Bottom to top: reject, no flag, pick
const flag = zones([k('x')], [k('u')], [k('p')]);
const rating = zones(...['0', '1', '2', '3', '4', '5'].map((n) => [k(n)]));

const lightroomDials = (first) => [
  dial(first, 'Photos', [[k('ArrowRight')], [k('ArrowLeft')]],
    { push: [k('e')], hold: [k('g')] }),
  // In Develop: , and . pick the Basic panel slider, + and - move it
  dial(first + 1, 'Develop slider', [[k('=')], [k('-')]],
    { push: [k('\\')], pushTurn: [[k('.')], [k(',')]], acceleration: true }),
  dial(first + 2, 'Zoom', [[k('primary+=')], [k('primary+-')]], { push: [k('z')] }),
  dial(first + 3, 'History', [[k('primary+shift+z')], [k('primary+z')]]),
];

export const workflows = [
  {
    id: 'photoshop-retouching',
    theme: 'Painting and retouching',
    category: 'photography',
    tags: ['photoshop', 'brush', 'retouch', 'layers'],
    apps: [PHOTOSHOP],
    description: 'A brush dial (hardness when pushed in), zoom, history and a layers dial that selects, moves and adds layers. Two keys hold a modifier for as long as you hold them: Alt to pick colours with the brush, Space to pan.\n\nOn the fader version, where the fader stands is the brush\'s opacity, in ten steps.\n\nEvery shortcut is Photoshop\'s default; nothing to set up.',
    links: ['https://helpx.adobe.com/photoshop/using/default-keyboard-shortcuts.html'],
    macropads: {
      2: {
        summary: 'Brush size and hardness, zoom, history and layers on the dials; painting tools and hold-down colour picking and panning on the keys.',
        bindings: () => [
          ...paintTools,
          key(6, 'Quick mask', [k('q')]),
          key(7, 'Lasso', [k('l')]),
          key(8, 'Duplicate layer', [k('primary+j')]),
          key(9, 'Stamp visible', [k('primary+alt+shift+e')]),
          key(10, 'Free transform', [k('primary+t')]),
          key(11, 'Hide panels', [k('Tab')]),
          ...photoshopDials(12),
        ],
      },
      4: {
        summary: 'Brush, zoom, history and layers on the dials; brush opacity on the fader; tools and hold-down colour picking on the keys.',
        bindings: () => [
          ...paintTools,
          key(6, 'Quick mask', [k('q')]),
          key(7, 'Duplicate layer', [k('primary+j')]),
          analog(8, 'fader', 'Brush opacity', brushOpacity),
          ...photoshopDials(9),
        ],
      },
    },
  },
  {
    id: 'lightroom-classic-culling',
    theme: 'Culling and develop',
    category: 'photography',
    tags: ['lightroom', 'culling', 'rating', 'develop'],
    apps: [LIGHTROOM],
    description: 'Cull without looking down: flag or rate and move straight to the next photo, or, on the faders, set the rating and the flag by where each fader stands.\n\nIn Develop, one dial is a slider: push it in and turn to pick Exposure, Contrast, Highlights and the rest of the Basic panel, turn it to move that slider, push for before and after.\n\nEvery shortcut is Lightroom Classic\'s default; nothing to set up.',
    links: ['https://helpx.adobe.com/lightroom-classic/help/keyboard-shortcuts.html'],
    macropads: {
      2: {
        summary: 'Photos, a develop slider, zoom and history on the dials; pick, reject and 1–5 stars that move on to the next photo.',
        bindings: () => [
          key(0, 'Pick and next', [k('shift+p')]),
          key(1, 'Reject and next', [k('shift+x')]),
          key(2, 'Unflag', [k('u')]),
          stars(3, 1), stars(4, 2), stars(5, 3), stars(6, 4), stars(7, 5),
          key(8, 'Compare', [k('c')]),
          key(9, 'Develop', [k('d')], ['hold', [k('g')]]),
          key(10, 'Copy settings', [k('primary+shift+c')], ['hold', [k('primary+shift+v')]]),
          key(11, 'Lights out', [k('l')]),
          ...lightroomDials(12),
        ],
      },
      // 3 faders, 4 encoders
      5: {
        summary: 'Rating and flag set by the faders\' positions, screen brightness on the third; photos, a develop slider, zoom and history on the dials.',
        bindings: () => [
          analog(0, 'fader', 'Rating 0–5★', rating),
          analog(1, 'fader', 'Flag', flag),
          analog(2, 'fader', 'Screen brightness', { type: 'brightness' }),
          ...lightroomDials(3),
        ],
      },
    },
  },
];
