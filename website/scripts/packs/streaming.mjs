// Streaming with OBS: per-app volume on the faders, scenes and going live
// with feedback, and a talk-over key that ducks the music. A general pack:
// while streaming the game is in front, and OBS hotkeys work from any app.
import {
  analog, appLevel, appVolumeTarget, cycle, dial, downUp, frontApp, holdOnly, key, level, media, mute, muteOff, muteOn, notify,
  shortcut, toggle,
} from '../../src/device/macros/pack-kit.js';
import { DISCORD, SPOTIFY } from './apps.mjs';

// OBS has no hotkeys until they are set, so these are assigned in its
// settings (setup below); Ctrl+Alt+Shift with a function key clashes with nothing
const HOTKEYS = [
  ['Start Streaming', 'F1'], ['Stop Streaming', 'F2'], ['Start Recording', 'F3'], ['Stop Recording', 'F4'],
  ['Your main scene, Switch to scene', 'F5'], ['Your BRB scene, Switch to scene', 'F6'],
  ['Your camera scene, Switch to scene', 'F7'], ['Your screen scene, Switch to scene', 'F8'], ['Replay Buffer, Save Replay', 'F9'],
];
const obs = (fKey) => shortcut(`ctrl+alt+shift+${fKey}`);
const [GO_LIVE, END_STREAM, START_REC, STOP_REC, MAIN, BRB, CAMERA, SCREEN, REPLAY] = HOTKEYS.map(([, f]) => obs(f));

const live = toggle([GO_LIVE, notify('Going live', 'OBS is starting the stream')], [END_STREAM, notify('Stream ended')]);
const recording = toggle([START_REC, notify('Recording')], [STOP_REC, notify('Recording saved')]);
const clip = [REPLAY, notify('Clip saved', 'The last moments are in your recordings folder')];
const scenes = cycle([MAIN, notify('Main scene')], [CAMERA, notify('Camera scene')], [SCREEN, notify('Screen scene')]);
// Away: the BRB scene, the mic off and the music up; back: the reverse
const brb = toggle(
  [BRB, muteOn('mic'), appLevel(SPOTIFY, 'change', 30), notify('Be right back', 'Mic muted')],
  [MAIN, muteOff('mic'), appLevel(SPOTIFY, 'change', -30), notify('Back live', 'Mic on')],
);

export const workflows = [{
  id: 'obs-stream-desk',
  theme: 'OBS stream desk',
  category: 'streaming',
  tags: ['obs', 'discord', 'spotify', 'live', 'mixer'],
  description: 'For streaming with OBS, whatever app is in front. Faders for the game, Discord and the music, each on its own; scenes, BRB, recording and going live as one press each, with a notification so you know it took.\n\nBRB switches scene, mutes the mic and brings the music up; pressing it again puts it all back. Going live and stopping are on a hold, so a stray press does nothing. If a toggle gets out of step with OBS (you started the stream with the mouse), press it once more.\n\nThe faders pick up from the level each app is at, so nothing jumps when you first touch them.',
  setup: (s) => [
    'In OBS, open Settings > Hotkeys and set these (OBS has none until you do):',
    ...HOTKEYS.map(([name, f]) => `${name}: ${s.show(`ctrl+alt+shift+${f}`)}`),
    'Clips need the Replay Buffer on (Settings > Output).',
  ],
  links: ['https://obsproject.com/kb/hotkeys'],
  macropads: {
    // 3 faders, 4 encoders
    5: {
      summary: 'Game, Discord and music on the faders; mic, tracks, scenes and going live on the dials.',
      bindings: () => [
        analog(0, 'fader', 'App in front', appVolumeTarget()),
        analog(1, 'fader', 'Discord', appVolumeTarget(DISCORD)),
        analog(2, 'fader', 'Music', appVolumeTarget(SPOTIFY)),
        dial(3, 'Mic', [[level('mic', 4)], [level('mic', -4)]], { push: [mute('mic')], acceleration: true }),
        dial(4, 'Music tracks', [[media('next')], [media('previous')]], { push: [media('playPause')] }),
        dial(5, 'Scenes / BRB', [[], []], { push: [scenes], hold: [brb] }),
        dial(6, 'Record / go live', [[], []], { push: [recording], hold: [live], doubleTap: clip }),
      ],
    },
    // 8 keys, a fader, 4 encoders
    4: {
      summary: 'Scenes, BRB and going live on keys; mic, Discord and the game on dials; the music on the fader.',
      bindings: () => [
        key(0, 'Main scene', [MAIN]),
        key(1, 'Camera scene', [CAMERA]),
        key(2, 'Screen scene', [SCREEN]),
        key(3, 'BRB', [brb]),
        holdOnly(4, 'Go live (hold)', [live]),
        key(5, 'Record', [recording]),
        key(6, 'Clip that', clip),
        // The music drops while held and comes back on release
        downUp(7, 'Talk over music', [appLevel(SPOTIFY, 'change', -40), muteOff('mic')], [appLevel(SPOTIFY, 'change', 40)]),
        analog(8, 'fader', 'Music', appVolumeTarget(SPOTIFY)),
        dial(9, 'Mic', [[level('mic', 4)], [level('mic', -4)]], { push: [mute('mic')], acceleration: true }),
        dial(10, 'Discord', [[appLevel(DISCORD, 'change', 4)], [appLevel(DISCORD, 'change', -4)]],
          { push: [appLevel(DISCORD, 'toggleMute')], acceleration: true }),
        dial(11, 'App in front', [[frontApp('change', 4)], [frontApp('change', -4)]], { push: [frontApp('toggleMute')], acceleration: true }),
        dial(12, 'Music tracks', [[media('next')], [media('previous')]], { push: [media('playPause')] }),
      ],
    },
  },
}];
