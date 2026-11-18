// Figma with its default shortcuts: pots and faders that set things by where
// they stand (opacity, alignment, zoom level) through zones, and dials that
// nudge and walk the layer tree.
import { analog, dial, key, shortcut, zones } from '../../src/device/macros/pack-kit.js';
import { FIGMA } from './apps.mjs';

const k = shortcut;

// 1–9 and 0 set the selection's opacity to 10%–100%: ten zones, bottom to top
const opacity = zones(...['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((digit) => [k(digit)]));
const alignAcross = zones([k('alt+a')], [k('alt+h')], [k('alt+d')]);
const alignUpDown = zones([k('alt+s')], [k('alt+v')], [k('alt+w')]);
const zoomLevel = zones([k('shift+1')], [k('shift+2')], [k('shift+0')]);

const tools = [
  key(0, 'Move', [k('v')], ['doubleTap', [k('k')]]),
  key(1, 'Frame', [k('f')], ['hold', [k('primary+alt+g')]]),
  key(2, 'Rectangle', [k('r')], ['doubleTap', [k('o')]]),
  key(3, 'Text', [k('t')]),
];

export const workflows = [{
  id: 'figma-design',
  theme: 'Design',
  category: 'design',
  tags: ['figma', 'ui', 'layout', 'opacity'],
  apps: [FIGMA],
  description: 'Figma with real knobs. Where a pot or fader stands sets the selection\'s opacity (ten steps, 10% to 100%), lines it up left, centre or right and top, middle or bottom, or picks the zoom: fit, selection or 100%.\n\nThe dials nudge by a pixel (ten pushed in), zoom, and walk the layer tree: siblings by turning, into a frame by pushing, out to its parent by holding. Tools share keys: a second tap or a hold picks the related one.\n\nEvery shortcut is Figma\'s default; nothing to set up.',
  links: ['https://help.figma.com/hc/en-us/articles/360040328653-Use-Figma-products-with-a-keyboard'],
  macropads: {
    // 12 keys, 4 pots
    3: {
      summary: 'Opacity, alignment and zoom set by the pots\' positions; tools, auto layout, components and properties on the keys.',
      bindings: () => [
        ...tools,
        key(4, 'Pen', [k('p')]),
        key(5, 'Auto layout', [k('shift+a')]),
        key(6, 'Create component', [k('primary+alt+k')]),
        key(7, 'Group', [k('primary+g')], ['hold', [k('primary+shift+g')]]),
        key(8, 'Duplicate', [k('primary+d')]),
        key(9, 'Copy properties', [k('primary+alt+c')]),
        key(10, 'Paste properties', [k('primary+alt+v')]),
        key(11, 'Zoom to selection', [k('shift+2')], ['hold', [k('shift+1')]]),
        analog(12, 'pot', 'Opacity', opacity),
        analog(13, 'pot', 'Align across', alignAcross),
        analog(14, 'pot', 'Align up/down', alignUpDown),
        analog(15, 'pot', 'Zoom level', zoomLevel),
      ],
    },
    // 8 keys, a fader, 4 encoders
    4: {
      summary: 'Nudge, zoom and the layer tree on the dials; opacity on the fader; tools, auto layout and properties on the keys.',
      bindings: () => [
        ...tools,
        key(4, 'Auto layout', [k('shift+a')]),
        key(5, 'Create component', [k('primary+alt+k')]),
        key(6, 'Copy properties', [k('primary+alt+c')]),
        key(7, 'Paste properties', [k('primary+alt+v')]),
        analog(8, 'fader', 'Opacity', opacity),
        dial(9, 'Zoom', [[k('primary+=')], [k('primary+-')]],
          { push: [k('shift+2')], hold: [k('shift+1')] }),
        dial(10, 'Nudge ↔', [[k('ArrowRight')], [k('ArrowLeft')]],
          { pushTurn: [[k('shift+ArrowRight')], [k('shift+ArrowLeft')]] }),
        dial(11, 'Nudge ↕', [[k('ArrowDown')], [k('ArrowUp')]],
          { pushTurn: [[k('shift+ArrowDown')], [k('shift+ArrowUp')]] }),
        dial(12, 'Layer tree', [[k('Tab')], [k('shift+Tab')]],
          { push: [k('Enter')], hold: [k('shift+Enter')] }),
      ],
    },
  },
}];
