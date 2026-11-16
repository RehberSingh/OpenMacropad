// Modules people build in the Layout Studio. They are saved in this browser
// and join the carousel after the sixteen OpenMacropad modules, with a model
// composed from the studio's parts (compose.js). They aren't hardware, so the
// hub and the desktop device features leave them out (hardwareModels()).
import { summary, TYPES, validateDocument, createLayout } from '../studio/layout.js';

const STORAGE_KEY = 'macropad-custom-modules';
export const CUSTOM_PREFIX = 'custom-';

export function readCustomModules() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(saved)) return [];
    return saved.flatMap((m) => {
      try {
        const doc = validateDocument({ ...createLayout(m.rows), title: String(m.name).slice(0, 100) });
        return [{ id: String(m.id), name: doc.title, rows: doc.rows, created: m.created, updated: m.updated }];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

function writeCustomModules(modules) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(modules));
}

// Adds a module, or replaces the one with the same id. Throws if the browser
// won't store it.
export function storeCustomModule({ id, name, rows }) {
  const modules = readCustomModules();
  const now = new Date().toISOString();
  const existing = modules.find((m) => m.id === id);
  const module = {
    id: existing ? id : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: (name || '').trim().slice(0, 100) || 'My module',
    rows: validateDocument({ ...createLayout(rows) }).rows,
    created: existing?.created ?? now,
    updated: now,
  };
  writeCustomModules(existing ? modules.map((m) => (m.id === id ? module : m)) : [...modules, module]);
  return module;
}

export function forgetCustomModule(id) {
  writeCustomModules(readCustomModules().filter((m) => m.id !== id));
}

// Puts a deleted module back as it was (Undo).
export function restoreCustomModule(module) {
  writeCustomModules([...readCustomModules().filter((m) => m.id !== module.id), module]);
}

export const customModelId = (module) => `${CUSTOM_PREFIX}${module.id}`;
export const isCustomModel = (model) => Boolean(model?.custom);

const plural = (n, type) => `${n} ${n === 1 ? TYPES[type].short.toLowerCase() : TYPES[type].plural}`;
const NOUNS = { key: ['key', 'keys'], encoder: ['encoder', 'encoders'], pot: ['pot', 'pots'], fader: ['fader', 'faders'] };

// "8 keys · 4 encoders · 1 fader", the way the manifest describes modules.
export function describeRows(rows) {
  const { counts } = summary({ rows });
  const text = Object.entries(counts)
    .filter(([, n]) => n)
    .map(([type, n]) => `${n} ${NOUNS[type][n === 1 ? 0 : 1]}`)
    .join(' · ');
  return text || 'Empty';
}

const list = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} & ${words.at(-1)}`);

// The exploded view's layer names, as the sixteen modules have them
// (callouts.js): "Keycaps, Knobs & Fader Cap" over "Switches, Encoders & Fader".
export function layerLabels(rows) {
  const { counts } = summary({ rows });
  const knobs = counts.encoder + counts.pot;
  const fader = (singular) => (counts.fader === 1 ? singular : `${singular}s`);
  const controls = [counts.key && 'Keycaps', knobs && 'Knobs', counts.fader && fader('Fader Cap')].filter(Boolean);
  const switches = [
    counts.key && 'Switches',
    counts.encoder && 'Encoders',
    counts.pot && 'Pots',
    counts.fader && fader('Fader'),
  ].filter(Boolean);
  return {
    controls: list(controls) || 'Controls',
    faceplate: 'Faceplate',
    // Keys only: the sixteen name the switch
    switches: switches.length === 1 && counts.key ? 'Outemu Switches' : list(switches) || 'Switches',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  };
}

// The carousel entry (MODELS) for a custom module. `designs` are the sixteen
// modules' layouts (the studio catalog), to name one this layout matches.
export function customModelEntry(module, designs = []) {
  const twin = designs.find((m) => JSON.stringify(m.rows) === JSON.stringify(module.rows));
  return {
    id: customModelId(module),
    name: module.name,
    detail: describeRows(module.rows),
    slug: customModelId(module),
    firmwarePreset: null,
    custom: true,
    customId: module.id,
    rows: module.rows,
    layerLabels: layerLabels(module.rows),
    twin: twin ? { name: twin.name, firmwarePreset: twin.firmwarePreset } : null,
  };
}

const ROW_NAMES = ['Top row', 'Second row', 'Third row', 'Bottom row'];
function rowText(cells) {
  if (cells.length === 1) return 'One 60 mm fader across the row';
  const counts = {};
  cells.forEach((t) => t && (counts[t] = (counts[t] || 0) + 1));
  const filled = Object.entries(counts).map(([type, n]) => plural(n, type));
  const empty = cells.filter((t) => !t).length;
  if (empty) filled.push(`${empty} empty socket${empty === 1 ? '' : 's'}`);
  return filled.join(', ');
}

// The info pane's content for a custom module (MODULE_INFO_DATA).
export function customModelInfo(entry, owl) {
  const { counts, empty } = summary({ rows: entry.rows });
  const controls = [
    counts.key && `${counts.key} Key${counts.key === 1 ? '' : 's'}`,
    counts.encoder && `${counts.encoder} Enc`,
    counts.pot && `${counts.pot} Pot${counts.pot === 1 ? '' : 's'}`,
    counts.fader && `${counts.fader} Fader${counts.fader === 1 ? '' : 's'}`,
  ].filter(Boolean);
  return {
    id: entry.id,
    name: entry.name,
    custom: true,
    tag: 'CUSTOM MODULE · LAYOUT STUDIO',
    title: entry.name,
    subtitle: entry.twin
      ? `Your build, with the same layout as ${entry.twin.name}.`
      : 'Your own layout on the unified PCB, built in the Layout Studio.',
    badge: empty ? `${empty} empty` : 'Custom',
    stats: [
      { label: 'Controls', value: controls.join(' + ') || 'None' },
      { label: 'Keycaps', value: counts.key ? (owl ? 'Ook (owl)' : 'Stock') : '—' },
      { label: 'Firmware', value: entry.twin?.firmwarePreset ?? 'Custom config' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: entry.rows.map((cells, row) => ({ heading: ROW_NAMES[row], description: rowText(cells) })),
    highlights: [
      'Faceplate cut for this layout: 14 mm key cutouts, 7.5 mm encoder and 7 mm pot holes, 68 mm fader slots',
      'Same unified PCB, case and RS-485 bus as every OpenMacropad module',
      entry.twin?.firmwarePreset
        ? `Runs the ${entry.twin.firmwarePreset} firmware preset, like ${entry.twin.name}`
        : 'Needs its own firmware configuration before it can be flashed',
    ],
    tags: [],
    downloads: [],
  };
}
