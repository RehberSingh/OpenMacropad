// Marketplace packs: ready-made macros for one Macropad, for any app or for
// named apps. Rust reads and checks the files (src-tauri/src/macros/
// marketplace.rs, whose bindings already carry the Macropad as `addr`); this
// puts one into the setup or takes it out again. Pure: each function works on
// the config it is given, so the panel runs them inside `mutate` (undo).

const DEFAULT_PROFILE = 'default';

export const isGeneral = (pack) => !pack.apps?.length;

const clone = (value) => JSON.parse(JSON.stringify(value));
const lower = (text) => (text || '').toLowerCase();
const article = (word) => `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`;

function sameApp(a, b) {
  return Boolean((a.mac && lower(a.mac) === lower(b.mac)) || (a.win && lower(a.win) === lower(b.win)));
}

function sameControl(binding, pack, packBinding) {
  return binding.addr === pack.macropad && binding.control === packBinding.control
    && (binding.layer || '') === (packBinding.layer || '');
}

// Bindings a pack can't have on its Macropad's layout (`controls`: the
// preset's controls as { id, type }, or null when the layout is not known)
export function layoutIssues(pack, controls) {
  if (!controls) return [];
  return pack.bindings.flatMap((b) => {
    const control = controls.find((c) => c.id === b.control);
    if (!control) return [`Macropad ${pack.macropad} has no control ${b.control}`];
    if (control.type !== b.kind) return [`Control ${b.control} on Macropad ${pack.macropad} is ${article(control.type)}, not ${article(b.kind)}`];
    return [];
  });
}

// "1.10.0" is newer than "1.9.2"
export function newerVersion(a, b) {
  const parts = (v) => String(v || '0').split(/[.-]/).map((p) => parseInt(p, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

export function installedPack(config, id) {
  return config.packs?.find((p) => p.id === id) || null;
}

// The profile a pack goes in: All apps for a general one, else the profile
// that follows one of its apps (null: one is made on install)
export function targetProfile(config, pack) {
  const installed = installedPack(config, pack.id);
  const before = installed && config.profiles.find((p) => p.id === installed.profile);
  if (before) return before;
  if (isGeneral(pack)) return config.profiles.find((p) => p.id === DEFAULT_PROFILE) || null;
  return config.profiles.find((p) => p.id !== DEFAULT_PROFILE && p.apps.some((a) => pack.apps.some((b) => sameApp(a, b)))) || null;
}

// The pack's bindings whose control already has one of the user's macros
// where it would go
export function packConflicts(config, pack) {
  const profile = targetProfile(config, pack);
  if (!profile) return [];
  return pack.bindings.filter((pb) => profile.bindings.some((b) => b.pack !== pack.id && sameControl(b, pack, pb)));
}

// How many of the pack's macros are still in the setup as it put them
export function packBindingCount(config, id) {
  return config.profiles.reduce((sum, p) => sum + p.bindings.filter((b) => b.pack === id).length, 0);
}

function removePackBindings(config, id) {
  config.profiles.forEach((p) => { p.bindings = p.bindings.filter((b) => b.pack !== id); });
}

// Puts a pack into the setup, or a newer version over the one there. Where
// the user already has a macro, `replace` decides. Returns where it went and
// how many it put in or left alone.
export function installPack(config, pack, { replace = false, newId }) {
  config.packs ||= [];
  config.layers ||= [];
  const before = installedPack(config, pack.id);
  let profile = targetProfile(config, pack);
  removePackBindings(config, pack.id);
  let created = Boolean(before?.createdProfile && profile?.id === before.profile);
  if (!profile) {
    profile = {
      id: newId(),
      name: pack.apps[0].name,
      apps: pack.apps.map((a) => ({ name: a.name || '', mac: a.mac || '', win: a.win || '', path: a.path || '' })),
      titleContains: '',
      enabled: true,
      bindings: [],
    };
    config.profiles.push(profile);
    created = true;
  }
  (pack.layers || []).forEach((layer) => { if (!config.layers.includes(layer)) config.layers.push(layer); });
  let added = 0;
  let kept = 0;
  pack.bindings.forEach((pb) => {
    const at = profile.bindings.findIndex((b) => sameControl(b, pack, pb));
    if (at >= 0 && !replace) { kept++; return; }
    const binding = { ...clone(pb), addr: pack.macropad, layer: pb.layer || '', pack: pack.id };
    if (at >= 0) profile.bindings[at] = binding;
    else profile.bindings.push(binding);
    added++;
  });
  config.packs = config.packs.filter((p) => p.id !== pack.id);
  config.packs.push({ id: pack.id, version: pack.version, profile: profile.id, createdProfile: created });
  return { profile: profile.id, added, kept };
}

// Takes a pack's macros out again. One the user changed since is theirs
// (editing drops its `pack`), so it stays; a profile the pack made goes once
// nothing is left in it.
export function uninstallPack(config, id) {
  const entry = installedPack(config, id);
  removePackBindings(config, id);
  config.packs = (config.packs || []).filter((p) => p.id !== id);
  if (!entry?.createdProfile) return;
  const profile = config.profiles.find((p) => p.id === entry.profile);
  if (profile && !profile.bindings.length) config.profiles = config.profiles.filter((p) => p !== profile);
}
