// Builds the Marketplace packs (src-tauri/resources/packs/*.json) from the
// workflows in this folder: `npm run packs`. Each source module exports
// `workflows`, one per app workflow (or general theme), each with a set of
// bindings per Macropad it suits; resources/packs/README.md is the file format.
//
// `bindings`, `summary` and `setup` may be functions of the system (`s`
// below), for shortcuts and steps that differ by more than Cmd and Ctrl. A
// workflow that comes out the same on both systems is one file; otherwise it
// is a .macos.json and a .windows.json with one id.
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { complete } from '../../src/device/macros/pack-kit.js';
import { workflows as audio } from './audio.mjs';
import { workflows as design } from './design.mjs';
import { workflows as development } from './development.mjs';
import { workflows as general } from './general.mjs';
import { workflows as meetings } from './meetings.mjs';
import { workflows as photo } from './photo.mjs';
import { workflows as streaming } from './streaming.mjs';
import { workflows as threeD } from './3d.mjs';
import { workflows as video } from './video.mjs';

export const WORKFLOWS = [...streaming, ...meetings, ...video, ...threeD, ...design, ...photo, ...development, ...audio, ...general];
export const PACKS_DIR = new URL('../../src-tauri/resources/packs/', import.meta.url);
const VERSION = '1.0.0';

const MAC_NAMES = { primary: '⌘', ctrl: '⌃', alt: '⌥', shift: '⇧', meta: '⌘' };
const WIN_NAMES = { primary: 'Ctrl', ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Win' };

// What a workflow's functions are handed
function system(platform) {
  const mac = platform === 'macos';
  return {
    platform,
    mac,
    // One value on a Mac, another on Windows
    pick: (macValue, winValue) => (mac ? macValue : winValue),
    // "ctrl+alt+shift+F1" as this system writes it: ⌃⌥⇧F1 or Ctrl+Alt+Shift+F1
    show(text) {
      const parts = text.split('+');
      const key = parts.pop();
      const mods = parts.map((m) => (mac ? MAC_NAMES : WIN_NAMES)[m]);
      return mac ? [...mods, key].join('') : [...mods, key].join('+');
    },
  };
}

const value = (field, s) => (typeof field === 'function' ? field(s) : field);

function pack(workflow, macropad, set, platform) {
  const s = system(platform);
  const setup = [...(value(workflow.setup, s) || []), ...(value(set.setup, s) || [])];
  return {
    format: 1,
    id: `${workflow.id}-m${macropad}`,
    name: workflow.theme,
    version: VERSION,
    author: 'OpenMacropad',
    summary: value(set.summary, s),
    description: value(workflow.description, s) || '',
    category: workflow.category,
    tags: workflow.tags || [],
    macropad,
    apps: workflow.apps || [],
    theme: workflow.theme,
    status: 'draft',
    setup,
    links: workflow.links || [],
    layers: set.layers || [],
    bindings: value(set.bindings, s).map((b) => complete(b, macropad)),
  };
}

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

// The pack for one system only, saying so after its apps
const onlyOn = (p, platform) => Object.fromEntries(Object.entries(p)
  .flatMap(([k, v]) => (k === 'apps' ? [[k, v], ['platforms', [platform]]] : [[k, v]])));

// Every pack file: { file, text }
export function buildPacks() {
  const files = [];
  for (const workflow of WORKFLOWS) {
    const platforms = workflow.platforms || ['macos', 'windows'];
    for (const [macropad, set] of Object.entries(workflow.macropads)) {
      const built = platforms.map((platform) => pack(workflow, Number(macropad), set, platform));
      const id = built[0].id;
      const same = built.length === 2 && json(built[0]) === json(built[1]);
      if (same) files.push({ file: `${id}.json`, text: json(built[0]) });
      else {
        built.forEach((p, i) => {
          files.push({ file: `${id}.${platforms[i]}.json`, text: json(onlyOn(p, platforms[i])) });
        });
      }
    }
  }
  return files;
}

// Writes the packs and takes out any pack file that is no longer built
export function writePacks() {
  const files = buildPacks();
  const keep = new Set(files.map((f) => f.file));
  for (const name of readdirSync(PACKS_DIR)) {
    if (name.endsWith('.json') && !keep.has(name)) unlinkSync(new URL(name, PACKS_DIR));
  }
  let changed = 0;
  for (const { file, text } of files) {
    const url = new URL(file, PACKS_DIR);
    let before = null;
    try { before = readFileSync(url, 'utf8'); } catch {}
    if (before !== text) { writeFileSync(url, text); changed++; }
  }
  return { count: files.length, changed };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { count, changed } = writePacks();
  console.log(`${count} pack files in ${fileURLToPath(PACKS_DIR)} (${changed} written)`);
}
