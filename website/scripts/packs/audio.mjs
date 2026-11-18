// Ableton Live as a control surface: faders send MIDI CC and the dials send
// relative CC steps, so anything in Live can be mapped to them (MIDI Map
// Mode); keys and pushes take Live's transport and editing shortcuts.
import { analog, dial, key, midi, midiCcTarget, shortcut } from '../../src/device/macros/pack-kit.js';
import { ABLETON } from './apps.mjs';

const k = shortcut;
const CHANNEL = 1;
const FADER_CCS = [20, 21, 22];
const KNOB_CCS = [30, 31, 32, 33];

// One step right or left in two's complement, as Live's relative knobs read it
const knob = (control, n, extra) => dial(control, `Knob ${n}`,
  [[midi('cc', CHANNEL, KNOB_CCS[n - 1], 1)], [midi('cc', CHANNEL, KNOB_CCS[n - 1], 127)]], { acceleration: true, ...extra });
const fader = (control, n) => analog(control, 'fader', `Fader ${n}`, midiCcTarget(CHANNEL, FADER_CCS[n - 1]));
// A note to map to a button in Live (a mute, a solo, a clip)
const note = (n) => [midi('note', CHANNEL, 60 + n, 127)];

export const workflows = [{
  id: 'ableton-live-mixing',
  theme: 'Mix and perform',
  category: 'audio',
  tags: ['ableton', 'midi', 'mixer', 'control surface'],
  apps: ABLETON,
  description: 'The Macropad as a MIDI controller for Live. Each fader sends a MIDI CC and each dial sends relative steps, so map them to whatever you like: track volumes, sends, a filter, a macro knob. The faders pick up where Live\'s control is instead of jumping.\n\nLive\'s transport and editing shortcuts sit on the keys and the dials\' pushes, including MIDI Map Mode itself, so mapping is a press away.',
  setup: (s) => [
    ...(s.mac
      ? ['In Live, open Settings > Link, Tempo & MIDI and turn Remote on for the OpenMacropad input.']
      : ['Install loopMIDI and add a port. In OpenMacropad\'s Macro settings, pick it as the MIDI output for MIDI actions.',
        'In Live, open Settings > Link, Tempo & MIDI and turn Remote on for the loopMIDI input.']),
    `To map a control: press ${s.show('primary+m')} (MIDI Map Mode), click what it should move in Live, move the fader or turn the dial, and press ${s.show('primary+m')} again.`,
    'After mapping a dial, set its Mode in the Mapping Browser to "Relative (2\'s Comp.)".',
  ],
  links: ['https://www.ableton.com/en/live-manual/12/midi-and-key-remote-control/'],
  macropads: {
    // 3 faders, 4 encoders
    5: {
      summary: 'Three faders and four endless knobs to map to anything in Live; play, record, capture and MIDI Map Mode on the pushes.',
      bindings: () => [
        fader(0, 1), fader(1, 2), fader(2, 3),
        knob(3, 1, { push: [k('Space')], hold: [k('F9')] }),
        knob(4, 2, { push: [k('primary+shift+c')] }),
        knob(5, 3, { push: [k('Tab')] }),
        knob(6, 4, { push: [k('primary+m')] }),
      ],
    },
    // 8 keys, a fader, 4 encoders
    4: {
      summary: 'A fader and four endless knobs to map in Live, with mappable pushes; transport, editing and MIDI Map Mode on the keys.',
      bindings: () => [
        key(0, 'Play / stop', [k('Space')]),
        key(1, 'Record', [k('F9')]),
        key(2, 'Capture MIDI', [k('primary+shift+c')]),
        key(3, 'Switch view', [k('Tab')]),
        key(4, 'Duplicate', [k('primary+d')]),
        key(5, 'Split', [k('primary+e')]),
        key(6, 'Consolidate', [k('primary+j')]),
        key(7, 'MIDI Map Mode', [k('primary+m')]),
        fader(8, 1),
        ...[1, 2, 3, 4].map((n) => knob(8 + n, n, { push: note(n) })),
      ],
    },
  },
}];
