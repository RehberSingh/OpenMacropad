// Blender with its default keymap: dials that zoom, pan and orbit the
// viewport and step through frames, keys that cycle select modes and views,
// and a one-press rotate that types its angle.
import { cycle, dial, key, repeatKey, scroll, shortcut, text, wait } from '../../src/device/macros/pack-kit.js';
import { BLENDER } from './apps.mjs';

const k = shortcut;
// The wheel with Ctrl held pans the viewport sideways
const withCtrl = (action) => [{ type: 'keyDown', key: 'Ctrl' }, action, { type: 'keyUp', key: 'Ctrl' }];

const selectMode = cycle([k('1')], [k('2')], [k('3')]);
const views = cycle([k('Numpad1')], [k('Numpad3')], [k('Numpad7')], [k('Numpad0')]);
// R, Z, 90, Enter: Blender takes the typed angle while rotating
const rotate90 = [k('r'), wait(60), k('z'), wait(60), text('90'), wait(60), k('Enter')];

const modeling = [
  key(0, 'Select mode', [selectMode]),
  key(1, 'Edit mode', [k('Tab')], ['hold', [k('ctrl+Tab')]]),
  key(2, 'Extrude', [k('e')]),
  key(3, 'Inset', [k('i')]),
  key(4, 'Bevel', [k('ctrl+b')]),
  key(5, 'Loop cut', [k('ctrl+r')]),
  key(6, 'Knife', [k('k')]),
  key(7, 'Merge', [k('m')]),
  key(8, 'Next view', [views]),
];

export const workflows = [{
  id: 'blender-modeling',
  theme: 'Modeling',
  category: '3d',
  tags: ['blender', 'mesh', 'viewport', 'orbit'],
  apps: [BLENDER],
  description: 'Modeling in Blender without reaching for the numpad or the mouse wheel. The dials zoom (pushed in: pan), orbit in 15° steps (pushed in: up and down), step through frames and keyframes, and scrub the undo history.\n\nOne key cycles vertex, edge and face select; another steps through front, side, top and camera views. "Rotate 90° on Z" presses R and Z and types the angle for you.\n\nZoom and pan act where the pointer is, so point at the viewport. Every shortcut is Blender\'s default keymap; nothing to set up.',
  links: ['https://docs.blender.org/manual/en/latest/interface/keymap/blender_default.html'],
  macropads: {
    // 12 keys, 4 encoders
    2: {
      summary: 'Zoom, orbit, frames and undo on the dials; select modes, views, mesh tools and a typed 90° rotate on the keys.',
      bindings: () => [
        ...modeling,
        key(9, 'X-ray', [k('alt+z')]),
        key(10, 'Rotate 90° on Z', rotate90),
        key(11, 'Search', [k('F3')], ['hold', [k('primary+s')]]),
        dial(12, 'Zoom and pan', [[scroll(0, -1)], [scroll(0, 1)]],
          { push: [k('NumpadDecimal')], pushTurn: [withCtrl(scroll(0, -1)), withCtrl(scroll(0, 1))] }),
        dial(13, 'Orbit', [[k('Numpad6')], [k('Numpad4')]],
          { push: [k('Numpad5')], pushTurn: [[k('Numpad8')], [k('Numpad2')]] }),
        dial(14, 'Frames', [[k('ArrowRight')], [k('ArrowLeft')]],
          { push: [k('Space')], pushTurn: [[k('ArrowUp')], [k('ArrowDown')]], acceleration: true }),
        dial(15, 'Undo history', [[k('primary+shift+z')], [k('primary+z')]], { push: [k('shift+r')] }),
      ],
    },
    // 16 keys
    1: {
      summary: 'Select modes, views, mesh tools and a typed 90° rotate; orbit keys that keep turning while held.',
      bindings: () => [
        ...modeling,
        key(9, 'Frame selected', [k('NumpadDecimal')]),
        key(10, 'X-ray', [k('alt+z')]),
        key(11, 'Rotate 90° on Z', rotate90),
        repeatKey(12, 'Orbit left', [k('Numpad4')], { delayMs: 300, intervalMs: 90 }),
        repeatKey(13, 'Orbit right', [k('Numpad6')], { delayMs: 300, intervalMs: 90 }),
        key(14, 'Undo', [k('primary+z')], ['hold', [k('primary+shift+z')]]),
        key(15, 'Search', [k('F3')], ['hold', [k('primary+s')]]),
      ],
    },
  },
}];
