// Calls: the meeting app's own shortcuts next to things it can't do itself,
// such as its volume apart from the music's, push to talk at the system's
// mic, and switching speakers or mics in the middle of a call.
import {
  analog, appLevel, appVolumeTarget, dial, downUp, holdKeys, holdOnly, key, level, media, muteOff, muteOn, shortcut, toggle,
} from '../../src/device/macros/pack-kit.js';
import { SPOTIFY, TEAMS, ZOOM } from './apps.mjs';

const nextDevice = (input) => ({ type: 'audioDevice', input, name: '' });

// Held to be heard: the computer's mic is on only while the key is down, in
// any app (keep the call itself unmuted)
const pushToTalk = (control) => downUp(control, 'Push to talk', [muteOff('mic')], [muteOn('mic')]);

const deviceDials = (first, app, label) => [
  dial(first, `${label} volume`, [[appLevel(app, 'change', 4)], [appLevel(app, 'change', -4)]],
    { push: [appLevel(app, 'toggleMute')], acceleration: true }),
  dial(first + 1, 'Mic level', [[level('mic', 4)], [level('mic', -4)]], { push: [nextDevice(true)], acceleration: true }),
  dial(first + 2, 'Music', [[appLevel(SPOTIFY, 'change', 4)], [appLevel(SPOTIFY, 'change', -4)]], { push: [media('playPause')], acceleration: true }),
  dial(first + 3, 'Speakers', [[level('volume', 3)], [level('volume', -3)]], { push: [nextDevice(false)], acceleration: true }),
];

// Zoom Workplace's own shortcuts (Settings > Keyboard Shortcuts)
function zoomKeys(s) {
  const z = (mac, win) => shortcut(s.pick(mac, win));
  return [
    key(0, 'Mute', [z('primary+shift+a', 'alt+a')]),
    key(1, 'Camera', [z('primary+shift+v', 'alt+v')]),
    key(2, 'Share', [z('primary+shift+s', 'alt+s')], ['hold', [z('primary+shift+t', 'alt+t')]]),
    key(3, 'Raise hand', [shortcut('alt+y')]),
    pushToTalk(4),
    key(5, 'Chat', [z('primary+shift+h', 'alt+h')]),
    key(6, 'Participants', [z('primary+u', 'alt+u')]),
    // One shortcut swaps the views on a Mac; Windows has one for each
    key(7, 'Speaker / gallery', [s.mac ? shortcut('primary+shift+w') : toggle([shortcut('alt+F2')], [shortcut('alt+F1')])]),
    key(8, 'Full screen', [z('primary+shift+f', 'alt+f')]),
    key(9, 'Record', [z('primary+shift+r', 'alt+r')], ['hold', [z('primary+shift+c', 'alt+c')]]),
    key(10, 'Mute the music', [appLevel(SPOTIFY, 'toggleMute')]),
    holdOnly(11, 'Leave (hold)', [z('primary+w', 'alt+q')]),
  ];
}

// New Teams' own shortcuts; Cmd on a Mac is Ctrl on Windows for all but one
function teamsKeys(s) {
  const t = shortcut;
  return [
    key(0, 'Mute', [t('primary+shift+m')]),
    key(1, 'Camera', [t('primary+shift+o')]),
    key(2, 'Share', [t('primary+shift+e')]),
    key(3, 'Raise hand', [t('primary+shift+k')]),
    // Teams' own: held to unmute for a moment
    key(4, 'Hold to talk', [holdKeys(s.pick('alt+Space', 'ctrl+Space'))]),
    holdOnly(5, 'Leave (hold)', [t('primary+shift+h')]),
    key(6, 'Activity', [t('primary+1')]),
    key(7, 'Chat', [t('primary+2')]),
    key(8, 'Calendar', [t('primary+4')]),
    key(9, 'Search', [t('primary+e')]),
    key(10, 'Mute the music', [appLevel(SPOTIFY, 'toggleMute')]),
    pushToTalk(11),
  ];
}

export const workflows = [
  {
    id: 'zoom-meetings',
    theme: 'Zoom meetings',
    category: 'meetings',
    tags: ['zoom', 'calls', 'video', 'push to talk'],
    // Zoom's own shortcuts mean other things in other apps (Save As, Paste
    // and Match Style), so the pack is Zoom's: it works while Zoom is in front
    apps: [ZOOM],
    description: 'Zoom\'s meeting controls next to what Zoom can\'t do on its own: its volume apart from the music\'s, switching to the next mic or speakers mid-call, and push to talk.\n\nPush to talk works at the computer\'s mic: leave Zoom unmuted and hold the key to be heard. Leaving is on a hold, so a stray press never hangs up.\n\nEvery shortcut is Zoom\'s default; nothing to set up.',
    links: ['https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0067050'],
    macropads: {
      2: {
        summary: 'Mute, camera, share, hands and push to talk on keys; Zoom, mic, music and speakers on the dials.',
        bindings: (s) => [...zoomKeys(s), ...deviceDials(12, ZOOM, 'Zoom')],
      },
      3: {
        summary: 'Mute, camera, share, hands and push to talk on keys; Zoom, music, mic and system volume on the pots.',
        bindings: (s) => [
          ...zoomKeys(s),
          analog(12, 'pot', 'Zoom volume', appVolumeTarget(ZOOM)),
          analog(13, 'pot', 'Music', appVolumeTarget(SPOTIFY)),
          analog(14, 'pot', 'Mic level', { type: 'micVolume' }),
          analog(15, 'pot', 'System volume', { type: 'volume' }),
        ],
      },
    },
  },
  {
    id: 'teams-meetings',
    theme: 'Meetings',
    category: 'meetings',
    tags: ['teams', 'calls', 'video', 'push to talk'],
    apps: [TEAMS],
    description: 'Teams\' meeting controls and its main views, with Teams\' volume apart from the music\'s and quick swaps of mic and speakers.\n\nTwo ways to talk: "Hold to talk" is Teams\' own (it unmutes Teams while held); "Push to talk" turns the computer\'s mic on only while held, in any app. Leaving is on a hold.',
    links: ['https://support.microsoft.com/en-us/office/keyboard-shortcuts-for-microsoft-teams-2e8e2a70-e8d8-4a19-949b-4c36dd5292d2'],
    macropads: {
      2: {
        summary: 'Mute, camera, share, hands, two kinds of push to talk and Teams\' views; Teams, mic, music and speakers on the dials.',
        bindings: (s) => [...teamsKeys(s), ...deviceDials(12, TEAMS, 'Teams')],
      },
    },
  },
];
