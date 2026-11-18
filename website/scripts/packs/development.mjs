// VS Code with its default keybindings: a debugger on dials, multi-step
// commands on one key (format and save, run the tests through the command
// palette, zen mode), and a key that lays out the editor beside a terminal.
import { dial, key, launch, shortcut, text, wait, window_ } from '../../src/device/macros/pack-kit.js';
import { TERMINAL, VSCODE } from './apps.mjs';

const k = shortcut;

const formatAndSave = [k('shift+alt+f'), wait(200), k('primary+s')];
const runTests = [k('primary+shift+p'), wait(300), text('Tasks: Run Test Task'), wait(300), k('Enter')];
const zen = [k('primary+k'), wait(80), k('z')];
// Windows starts Windows Terminal by its alias
const layout = (s) => [window_('leftTwoThirds'), launch(s.mac ? TERMINAL : { ...TERMINAL, win: 'wt.exe' }, 'rightThird')];

function navigation(s) {
  return {
    back: k(s.pick('ctrl+-', 'alt+ArrowLeft')),
    forward: k(s.pick('ctrl+shift+-', 'alt+ArrowRight')),
    nextEditor: k(s.pick('primary+alt+ArrowRight', 'ctrl+PageDown')),
    previousEditor: k(s.pick('primary+alt+ArrowLeft', 'ctrl+PageUp')),
  };
}

const commands = (s) => [
  key(0, 'Quick open', [k('primary+p')], ['hold', [k('primary+shift+p')]]),
  key(1, 'Terminal', [k('ctrl+`')]),
  key(2, 'Definition', [k('F12')], ['hold', [k('shift+F12')]]),
  key(3, 'Rename', [k('F2')]),
  key(4, 'Breakpoint', [k('F9')]),
  key(5, 'Format and save', formatAndSave),
  key(6, 'Run tests', runTests),
  key(7, 'Zen mode', zen),
  key(8, 'Sidebar', [k('primary+b')]),
  key(9, 'Split editor', [k('primary+\\')]),
  key(10, 'Search in files', [k('primary+shift+f')]),
  key(11, 'Code + terminal', layout(s)),
];

export const workflows = [{
  id: 'vscode-code-and-debug',
  theme: 'Code and debug',
  category: 'development',
  tags: ['vscode', 'debugger', 'tasks', 'editor'],
  apps: [VSCODE],
  description: 'A debugger on a dial: turn right to step over, pushed in to step into, left to step out, push to continue and hold to stop. Other dials walk the problems list, the open editors and your place in the code, and move or copy lines.\n\nSome keys run several steps: format and save; run the test task through the command palette; zen mode (Cmd/Ctrl+K, then Z). One key puts VS Code on the left two thirds of the screen and a terminal on the right third.\n\nEvery shortcut is VS Code\'s default. "Run tests" runs the workspace\'s test task, so it needs one (Terminal > Configure Default Test Task).',
  links: ['https://code.visualstudio.com/docs/getstarted/keybindings'],
  macropads: {
    // 12 keys, 4 encoders
    2: {
      summary: 'Step, problems, editors and lines on the dials; definitions, breakpoints, format and save, the test task and a two-window layout on the keys.',
      bindings: (s) => {
        const nav = navigation(s);
        return [
          ...commands(s),
          dial(12, 'Debug step', [[k('F10')], [k('shift+F11')]],
            { push: [k('F5')], hold: [k('shift+F5')], pushTurn: [[k('F11')], [k('shift+F11')]] }),
          dial(13, 'Problems', [[k('F8')], [k('shift+F8')]], { push: [k('primary+.')] }),
          dial(14, 'Open editors', [[nav.nextEditor], [nav.previousEditor]],
            { push: [k('primary+w')], pushTurn: [[nav.forward], [nav.back]] }),
          dial(15, 'Move line', [[k('alt+ArrowDown')], [k('alt+ArrowUp')]],
            { push: [k('primary+/')], pushTurn: [[k('shift+alt+ArrowDown')], [k('shift+alt+ArrowUp')]] }),
        ];
      },
    },
    // 16 keys
    1: {
      summary: 'Debugging keys, definitions, format and save, the test task, zen mode and a two-window layout.',
      bindings: (s) => [
        ...commands(s),
        key(12, 'Continue', [k('F5')], ['hold', [k('shift+F5')]]),
        key(13, 'Step over', [k('F10')]),
        key(14, 'Step into', [k('F11')], ['hold', [k('shift+F11')]]),
        key(15, 'Comment line', [k('primary+/')]),
      ],
    },
  },
}];
