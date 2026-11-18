// Editing: dials that jog, shuttle and hop between edits the way a real edit
// controller does, and one-press edits that are two steps in the app. Every
// shortcut is the app's default.
import { analog, appVolumeTarget, combo, dial, key, shortcut, wait } from '../../src/device/macros/pack-kit.js';
import { FINAL_CUT, PREMIERE } from './apps.mjs';

const k = shortcut;

// Jog, edits, shuttle and timeline zoom: the four dials of both editors
function editDials(first, { marker, nextMarker, previousMarker, zoomIn, zoomOut, fit }) {
  return [
    dial(first, 'Jog', [[k('ArrowRight')], [k('ArrowLeft')]],
      { push: [k('Space')], pushTurn: [[k('shift+ArrowRight')], [k('shift+ArrowLeft')]], acceleration: true }),
    dial(first + 1, 'Edit points', [[k('ArrowDown')], [k('ArrowUp')]],
      { push: [k(marker)], pushTurn: [[k(nextMarker)], [k(previousMarker)]] }),
    // Turning on runs L or J again, which plays faster each time, as in the app
    dial(first + 2, 'Shuttle', [[k('l')], [k('j')]], { push: [k('k')] }),
    dial(first + 3, 'Timeline zoom', [[k(zoomIn)], [k(zoomOut)]], { push: [k(fit)] }),
  ];
}

const PREMIERE_DIALS = {
  marker: 'm', nextMarker: 'shift+m', previousMarker: 'primary+shift+m', zoomIn: '=', zoomOut: '-', fit: '\\',
};
const FINAL_CUT_DIALS = {
  marker: 'm', nextMarker: "ctrl+'", previousMarker: 'ctrl+;', zoomIn: 'primary+=', zoomOut: 'primary+-', fit: 'shift+z',
};

// Mark the clip under the playhead, then take it out
const premiereLift = [k('x'), wait(80), k(';')];
const premiereExtract = [k('x'), wait(80), k("'")];
const fcpRippleDelete = [k('x'), wait(80), k('Backspace')];
const fcpGap = [k('x'), wait(80), k('shift+Backspace')];

const undo = (control) => key(control, 'Undo', [k('primary+z')], ['hold', [k('primary+shift+z')]]);

// Mark in on key 0, mark out on key 1; pressing out while in is held clears both
const premiereMarks = (s) => [
  key(0, 'Mark in', [k('i')], ['doubleTap', [k('shift+i')]]),
  key(1, 'Mark out', [k('o')], ['doubleTap', [k('shift+o')]],
    combo(0, [k(s.pick('alt+x', 'ctrl+shift+x'))])),
];
const finalCutMarks = [
  key(0, 'Mark in', [k('i')]),
  key(1, 'Mark out', [k('o')], combo(0, [k('alt+x')])),
];

export const workflows = [
  {
    id: 'premiere-pro-editing',
    theme: 'Editing',
    category: 'video',
    tags: ['premiere', 'timeline', 'jog', 'shuttle'],
    apps: PREMIERE,
    description: 'An edit controller for Premiere Pro. The dials jog a frame at a time (five pushed in), hop between edit points (markers pushed in), shuttle with J, K and L, and zoom the timeline.\n\nThe keys mark in and out (twice to go there; out with in held clears both), cut, ripple trim to the playhead and take the clip under the playhead out with or without its gap: two steps in Premiere, one press here.\n\nEvery shortcut is Premiere\'s default; nothing to set up.',
    links: ['https://helpx.adobe.com/premiere-pro/using/default-keyboard-shortcuts-cc.html'],
    macropads: {
      2: {
        summary: 'Jog, edit points, shuttle and zoom on the dials; in, out, cuts, trims and one-press lift and extract on the keys.',
        bindings: (s) => [
          ...premiereMarks(s),
          key(2, 'Mark clip', [k('x')]),
          key(3, 'Add edit', [k('primary+k')], ['hold', [k('primary+shift+k')]]),
          key(4, 'Ripple trim start', [k('q')]),
          key(5, 'Ripple trim end', [k('w')]),
          key(6, 'Lift clip', premiereLift),
          key(7, 'Extract clip', premiereExtract),
          key(8, 'Selection tool', [k('v')]),
          key(9, 'Razor tool', [k('c')]),
          undo(10),
          key(11, 'Export', [k('primary+m')]),
          ...editDials(12, PREMIERE_DIALS),
        ],
      },
      4: {
        summary: 'Jog, edit points, shuttle and zoom on the dials; in, out, cuts and one-press extract on the keys; Premiere\'s volume on the fader.',
        bindings: (s) => [
          ...premiereMarks(s),
          key(2, 'Add edit', [k('primary+k')], ['hold', [k('primary+shift+k')]]),
          key(3, 'Extract clip', premiereExtract),
          key(4, 'Ripple trim start', [k('q')]),
          key(5, 'Ripple trim end', [k('w')]),
          key(6, 'Lift clip', premiereLift),
          undo(7),
          analog(8, 'fader', 'Premiere volume', appVolumeTarget()),
          ...editDials(9, PREMIERE_DIALS),
        ],
      },
    },
  },
  {
    id: 'final-cut-pro-editing',
    theme: 'Editing',
    category: 'video',
    tags: ['final cut', 'timeline', 'jog', 'shuttle'],
    apps: [FINAL_CUT],
    platforms: ['macos'],
    description: 'An edit controller for Final Cut Pro. The dials jog a frame at a time (ten pushed in), hop between edit points (markers pushed in), shuttle with J, K and L, and zoom the timeline.\n\nThe keys mark (out with in held clears the range), blade, trim the clip to the playhead, connect, insert and append, and delete the clip under the playhead with or without closing the gap: two steps in Final Cut, one press here.\n\nEvery shortcut is Final Cut\'s default; nothing to set up.',
    links: ['https://support.apple.com/guide/final-cut-pro/keyboard-shortcuts-ver90ba5929/mac'],
    macropads: {
      2: {
        summary: 'Jog, edit points, shuttle and zoom on the dials; marks, blade, trims, edits and one-press ripple delete on the keys.',
        bindings: () => [
          ...finalCutMarks,
          key(2, 'Blade', [k('primary+b')], ['hold', [k('primary+shift+b')]]),
          key(3, 'Trim start', [k('alt+[')]),
          key(4, 'Trim end', [k('alt+]')]),
          key(5, 'Ripple delete', fcpRippleDelete),
          key(6, 'Delete, keep gap', fcpGap),
          key(7, 'Connect', [k('q')]),
          key(8, 'Insert', [k('w')]),
          key(9, 'Append', [k('e')]),
          undo(10),
          key(11, 'Share', [k('primary+e')]),
          ...editDials(12, FINAL_CUT_DIALS),
        ],
      },
      4: {
        summary: 'Jog, edit points, shuttle and zoom on the dials; marks, blade, trims and one-press ripple delete on the keys; Final Cut\'s volume on the fader.',
        bindings: () => [
          ...finalCutMarks,
          key(2, 'Blade', [k('primary+b')], ['hold', [k('primary+shift+b')]]),
          key(3, 'Ripple delete', fcpRippleDelete),
          key(4, 'Trim start', [k('alt+[')]),
          key(5, 'Trim end', [k('alt+]')]),
          key(6, 'Connect', [k('q')]),
          undo(7),
          analog(8, 'fader', 'Final Cut volume', appVolumeTarget()),
          ...editDials(9, FINAL_CUT_DIALS),
        ],
      },
    },
  },
];
