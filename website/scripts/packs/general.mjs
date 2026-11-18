// General packs, for any app. The demo macros (src/device/macros/demo.js)
// already fill Macropads 1–5 with everyday controls; these add what they
// don't, on part of a Macropad, so they sit next to what is there.
import { key, notify, wait } from '../../src/device/macros/pack-kit.js';

const MINUTE = 60 * 1000;

// A timer that says when it starts and when it is up; pressing it again
// starts it over
function timer(control, name, minutes, start, done) {
  const binding = key(control, name, [notify(...start), wait(minutes * MINUTE), notify(...done)]);
  return { ...binding, triggers: binding.triggers.map((t) => ({ ...t, overlap: 'restart' })) };
}

// The bottom row of keys starting at `first`
const focusRow = (first) => [
  timer(first, 'Focus 25 min', 25, ['Focus', '25 minutes, starting now'], ['Time for a break', 'Stand up for five minutes']),
  timer(first + 1, 'Focus 50 min', 50, ['Focus', '50 minutes, starting now'], ['Time for a break', 'Ten minutes away from the screen']),
  timer(first + 2, 'Break 5 min', 5, ['Break', 'Five minutes'], ['Break over', 'Back to it']),
  // Stopping ends this run too, so it says so first
  key(first + 3, 'Stop the timer', [notify('Timer stopped'), { type: 'stopAll' }]),
];

export const workflows = [{
  id: 'focus-timer',
  theme: 'Focus timer',
  category: 'productivity',
  tags: ['pomodoro', 'timer', 'breaks', 'focus'],
  description: 'Four keys for working in blocks: 25 or 50 minutes of focus, a five-minute break, and stop. Each says when it starts and taps you on the shoulder when time is up; pressing one again starts it over.\n\nIt takes only the bottom row of keys, so it sits next to whatever else is on the Macropad. "Stop the timer" stops every macro that is still running.',
  macropads: {
    1: { summary: 'Focus and break timers with notifications, on the bottom row.', bindings: () => focusRow(12) },
    2: { summary: 'Focus and break timers with notifications, on the bottom row.', bindings: () => focusRow(8) },
    3: { summary: 'Focus and break timers with notifications, on the bottom row of keys.', bindings: () => focusRow(8) },
  },
}];
