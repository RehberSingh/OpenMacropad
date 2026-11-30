// What each module has (keys, encoders, pots, faders), and the module
// browser's sorting and filtering on it. Pure, no imports: unit-tested.

export const FEATURES = Object.freeze([
  { id: 'key', label: 'Keys', one: 'key', many: 'keys' },
  { id: 'encoder', label: 'Encoders', one: 'encoder', many: 'encoders' },
  { id: 'pot', label: 'Pots', one: 'pot', many: 'pots' },
  { id: 'fader', label: 'Faders', one: 'fader', many: 'faders' },
]);

// "Knobs" are encoders and pots together
export const SORTS = Object.freeze([
  { id: 'number', label: 'Number' },
  { id: 'key', label: 'Keys', one: 'key', many: 'keys', value: (c) => c.key },
  { id: 'knob', label: 'Knobs', one: 'knob', many: 'knobs', value: (c) => c.encoder + c.pot },
  { id: 'fader', label: 'Faders', one: 'fader', many: 'faders', value: (c) => c.fader },
]);

const EMPTY = () => ({ key: 0, encoder: 0, pot: 0, fader: 0 });

/**
 * A module's controls. From its layout rows when it has them (the studio
 * catalog's, or a custom module's, where an empty socket is null), otherwise
 * from its manifest detail ("8 keys · 4 encoders · 1 fader").
 */
export function featureCounts(model) {
  const counts = EMPTY();
  if (Array.isArray(model?.rows)) {
    for (const cells of model.rows) for (const type of cells) if (type in counts) counts[type]++;
    return counts;
  }
  for (const [, n, type] of String(model?.detail ?? '').matchAll(/(\d+)\s+(key|encoder|pot|fader)s?\b/gi)) {
    counts[type.toLowerCase()] += Number(n);
  }
  return counts;
}

export const countText = (n, { one, many }) => `${n} ${n === 1 ? one : many}`;

/** "8 keys, 4 encoders, 1 fader" */
export function describeCounts(counts) {
  return FEATURES.filter((f) => counts[f.id]).map((f) => countText(counts[f.id], f)).join(', ') || 'No controls';
}

/**
 * The browser's cards in order: the modules with every feature in `filters`
 * first, sorted, then the rest in the same order. Ties keep the carousel's
 * order (the sixteen, then the custom modules).
 */
export function browseModules(models, { sort = 'number', filters = [] } = {}) {
  const by = SORTS.find((s) => s.id === sort)?.value;
  return models
    .map((model, index) => {
      const counts = featureCounts(model);
      return { model, index, counts, match: filters.every((f) => counts[f] > 0) };
    })
    .sort((a, b) => (b.match - a.match) || (by ? by(b.counts) - by(a.counts) : 0) || a.index - b.index);
}

/** "pots and faders", "keys, pots and faders" */
export function featureList(ids) {
  const words = FEATURES.filter((f) => ids.includes(f.id)).map((f) => f.many);
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}
