// Keycap, knob and knob indicator colours, chosen per module in Settings >
// Colors and saved by module ID. Pure, no imports: unit-tested
// (tests/control-colors.test.mjs). Applying them to a model is
// control-materials.js; the panel is ui/colors-settings.js.

export const CONTROL_COLORS_KEY = 'macropad-control-colors';

// The defaults are the models' own look: resin black caps and knobs with an
// ivory index line, so a module never changed keeps its original materials
export const CONTROL_PARTS = Object.freeze([
  { id: 'keycaps', label: 'Keycaps', default: 'Charcoal' },
  { id: 'knobs', label: 'Knobs', default: 'Charcoal' },
  { id: 'indicators', label: 'Knob indicators', default: 'Ivory White' },
]);

const PART_IDS = new Set(CONTROL_PARTS.map((part) => part.id));
const DEFAULTS = Object.fromEntries(CONTROL_PARTS.map((part) => [part.id, part.default]));

export const defaultControlColors = () => ({ ...DEFAULTS });

/**
 * The saved choices, keeping only known parts and colour names that are not
 * the default: { [moduleId]: { keycaps?, knobs?, indicators? } }
 */
export function parseControlColors(json, names) {
  let raw;
  try {
    raw = JSON.parse(json || '{}');
  } catch {
    return {};
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const valid = new Set(names);
  const saved = {};
  for (const [id, colors] of Object.entries(raw)) {
    if (!colors || typeof colors !== 'object') continue;
    const kept = Object.fromEntries(
      Object.entries(colors).filter(([part, name]) => PART_IDS.has(part) && valid.has(name) && name !== DEFAULTS[part]),
    );
    if (Object.keys(kept).length) saved[id] = kept;
  }
  return saved;
}

/** Every part's colour for one module, defaults filled in */
export function moduleControlColors(saved, id) {
  return { ...DEFAULTS, ...(saved?.[id] || {}) };
}

/** A copy of `saved` with one part of one module changed */
export function setModuleControlColor(saved, id, part, name) {
  if (!PART_IDS.has(part)) return saved;
  const colors = { ...(saved[id] || {}) };
  if (name === DEFAULTS[part]) delete colors[part];
  else colors[part] = name;
  const next = { ...saved };
  if (Object.keys(colors).length) next[id] = colors;
  else delete next[id];
  return next;
}

/** A copy of `saved` with one module back to the defaults */
export function resetModuleControlColors(saved, id) {
  const next = { ...saved };
  delete next[id];
  return next;
}

/** A copy of `saved` where every module in `ids` wears `fromId`'s colours */
export function copyControlColorsToAll(saved, fromId, ids) {
  const colors = saved[fromId];
  const next = { ...saved };
  for (const id of ids) {
    if (colors) next[id] = { ...colors };
    else delete next[id];
  }
  return next;
}

/**
 * The parts a module with these control counts has, with labels for it:
 * keycaps for keys, knobs (and fader caps, which take the knob colour) and
 * indicators for encoders and pots
 */
export function controlPartsFor(counts) {
  const knobs = (counts.encoder || 0) + (counts.pot || 0);
  const faders = counts.fader || 0;
  const parts = [];
  if (counts.key) parts.push({ ...CONTROL_PARTS[0] });
  if (knobs || faders) {
    const label = knobs && faders ? 'Knobs and fader caps' : knobs ? 'Knobs' : 'Fader caps';
    parts.push({ ...CONTROL_PARTS[1], label });
  }
  if (knobs) parts.push({ ...CONTROL_PARTS[2] });
  return parts;
}

/** True when the module wears any colour that is not a default */
export const hasCustomControlColors = (saved, id) => Boolean(saved?.[id]);
