// The Marketplace view: ready-made packs of macros for one Macropad, general
// or for named apps. Rust lists the pack files (bundled and imported) without
// their bindings, and reads one in full when it is opened; packs.js puts one
// into the setup; this shows them: apps first, then each app's workflows
// (themes), each on the Macropads it was made for.
import { MODELS } from '../../models/manifest.js';
import { presetByName, presetControls } from '../presets.js';
import { fillIcons, iconFor, loadApps } from './app-picker.js';
import { describeBinding } from './catalog.js';
import { h, icon, iconButton, removeWithUndo, select, textInput, undoToast } from './dom.js';
import {
  installPack, installedPack, isGeneral, layoutIssues, newerVersion, packBindingCount, packConflicts, targetProfile, uninstallPack,
} from './packs.js';
import { api, emit, mutate, newId, platform, profileName, store, undo } from './store.js';

const KIND_ICONS = { key: 'key', encoder: 'dial', pot: 'pot', fader: 'fader' };
const CATEGORY_NAMES = { '3d': '3D', cad: 'CAD', 'web-communication': 'Web & communication' };

function categoryName(category) {
  return CATEGORY_NAMES[category] || (category ? category[0].toUpperCase() + category.slice(1).replace(/-/g, ' ') : '');
}
const SHOWN_AT_ONCE = 40;

let listings = null;
let loading = null;
// Where the view is: the home page, an app's page (`group`), or a pack's
let page = { at: 'home' };
let query = '';
let filter = { kind: 'all', category: '', macropad: '' };
let shown = SHOWN_AT_ONCE;
let notice = null;
// Packs read in full, by `${origin}/${file}`
const full = new Map();
// Per pack: replace the user's macros where they clash, or keep them
const replacing = new Map();
let localApps = null;

function loadPacks(force = false) {
  if (loading || (listings && !force)) return loading;
  loading = api.packs()
    .then((list) => { listings = list; })
    .catch((error) => { listings = []; notice = { error: true, text: `Could not list the packs: ${error}` }; })
    .finally(() => { loading = null; emit('ui'); });
  if (!localApps) loadApps().then((apps) => { localApps = apps; emit('ui'); }).catch(() => { localApps = []; });
  return loading;
}

const packs = () => (listings || []).filter((l) => l.pack);
const keyOf = (listing) => `${listing.origin}/${listing.file}`;

function readPack(listing) {
  const key = keyOf(listing);
  if (!full.has(key)) {
    full.set(key, api.pack(listing.origin, listing.file)
      .then((pack) => { full.set(key, pack); emit('ui'); return pack; })
      .catch((error) => { full.set(key, { error: String(error) }); emit('ui'); }));
  }
  const value = full.get(key);
  return value instanceof Promise ? null : value;
}

// ---------------------------------------------------------------------------
// Grouping: an app (or General), its themes, each theme's Macropads
// ---------------------------------------------------------------------------

function groupOf(pack) {
  if (isGeneral(pack)) return { id: 'general', name: 'General', apps: [] };
  const app = pack.apps[0];
  return { id: `app:${(app.mac || app.win || app.name).toLowerCase()}`, name: app.name, apps: pack.apps };
}

const themeOf = (pack) => pack.theme || pack.name;

function macropadName(number) {
  return MODELS.find((m) => m.slug === `module-${number}`)?.name || `Macropad ${number}`;
}

// The Macropad's control layout, or null when it has none yet
function controlsFor(number) {
  const model = MODELS.find((m) => m.slug === `module-${number}`);
  const preset = model?.firmwarePreset ? presetByName(model.firmwarePreset) : null;
  return preset ? { preset, controls: presetControls(preset) } : null;
}

function status(pack) {
  const installed = installedPack(store.config, pack.id);
  if (!installed) return null;
  return newerVersion(pack.version, installed.version) ? 'update' : 'installed';
}

// The app is on this computer
function localApp(group) {
  if (!localApps || !group.apps.length) return null;
  const key = platform() === 'macos' ? 'mac' : 'win';
  return localApps.find((a) => group.apps.some((p) => p[key] && p[key].toLowerCase() === a.id.toLowerCase())) || null;
}

function matches(listing) {
  const { pack } = listing;
  if (filter.kind === 'general' && !isGeneral(pack)) return false;
  if (filter.kind === 'apps' && isGeneral(pack)) return false;
  if (filter.kind === 'installed' && !status(pack)) return false;
  if (filter.category && pack.category !== filter.category) return false;
  if (filter.macropad && pack.macropad !== Number(filter.macropad)) return false;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [pack.name, pack.theme, pack.summary, pack.category, pack.author, ...(pack.tags || []), ...pack.apps.map((a) => a.name)]
    .filter(Boolean).join(' ').toLowerCase();
  return words.every((word) => text.includes(word));
}

// Groups of the listings: [{ group, themes: [{ name, listings }] }]
function grouped(list) {
  const groups = new Map();
  list.forEach((listing) => {
    const group = groupOf(listing.pack);
    if (!groups.has(group.id)) groups.set(group.id, { group, themes: new Map() });
    const themes = groups.get(group.id).themes;
    const theme = themeOf(listing.pack);
    if (!themes.has(theme)) themes.set(theme, []);
    themes.get(theme).push(listing);
  });
  return [...groups.values()].map(({ group, themes }) => ({
    group,
    themes: [...themes.entries()].map(([name, items]) => ({ name, listings: items.sort((a, b) => a.pack.macropad - b.pack.macropad) })),
  }));
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

// The app's own icon when it is on this computer, over a glyph that shows
// until (or unless) the icon loads
function art(group) {
  const entry = localApp(group);
  const img = entry?.path ? h('img', { alt: '', src: iconFor(entry.path) || '', hidden: !iconFor(entry.path) }) : null;
  if (img && !iconFor(entry.path)) fillIcons([{ app: entry, img }]);
  return h('span', { class: 'macro-pack-art', 'aria-hidden': 'true' }, img, icon(group.id === 'general' ? 'macro' : 'app'));
}

function packChips(pack) {
  const state = status(pack);
  return h('div', { class: 'macro-pack-chips' },
    h('span', { class: 'macro-chip small' }, macropadName(pack.macropad)),
    h('span', { class: 'macro-chip small' }, isGeneral(pack) ? 'Any app' : pack.apps.map((a) => a.name).join(', ')),
    pack.status === 'draft' ? h('span', { class: 'macro-chip small warn', title: 'Not yet tried in the app and on the Macropad' }, 'Draft') : null,
    state === 'installed' ? h('span', { class: 'macro-chip small ok' }, icon('check'), 'Installed') : null,
    state === 'update' ? h('span', { class: 'macro-chip small accent' }, 'Update') : null);
}

// A Macropad of a workflow: opens that pack
function macropadChip(listing, current = null) {
  const { pack } = listing;
  const state = status(pack);
  const selected = current === listing;
  return h('button', {
    class: `macro-chip macro-pack-pad${selected ? ' selected' : ''}${state ? ` ${state}` : ''}`, type: 'button',
    'data-macropad': pack.macropad, 'aria-pressed': String(selected),
    title: `${macropadName(pack.macropad)}${state === 'installed' ? ' · installed' : state === 'update' ? ' · update' : ''}`,
    onclick: () => open({ at: 'pack', key: keyOf(listing) }),
  }, state === 'installed' ? icon('check') : null, `M${pack.macropad}`);
}

function themeRow(theme, withApp = false) {
  const first = theme.listings[0].pack;
  const group = groupOf(first);
  return h('div', { class: 'macro-pack-theme', 'data-theme': theme.name },
    withApp ? art(group) : null,
    h('div', { class: 'macro-pack-title' },
      h('strong', {}, withApp && first.theme ? `${group.name} · ${theme.name}` : theme.name),
      first.summary ? h('span', {}, first.summary) : null),
    h('div', { class: 'macro-pack-pads' }, theme.listings.map((l) => macropadChip(l))));
}

function groupTile({ group, themes }) {
  const count = themes.reduce((sum, t) => sum + t.listings.length, 0);
  const installed = themes.reduce((sum, t) => sum + t.listings.filter((l) => status(l.pack)).length, 0);
  const category = themes[0].listings[0].pack.category;
  return h('button', {
    class: 'macro-pack-card macro-pack-group', type: 'button', 'data-group': group.id,
    onclick: () => open({ at: 'group', id: group.id }),
  },
  art(group),
  h('div', { class: 'macro-pack-title' },
    h('strong', {}, group.name),
    h('span', {}, [category && category.toLowerCase() !== group.name.toLowerCase() && categoryName(category),
      `${themes.length} ${themes.length === 1 ? 'workflow' : 'workflows'}`]
      .filter(Boolean).join(' · '))),
  installed ? h('span', { class: 'macro-pack-badge', title: `${installed} installed` }, icon('check')) : null,
  h('span', { class: 'macro-pack-count', title: `${count} packs` }, String(count)));
}

function noticeLine() {
  return notice ? h('p', { class: `macro-pack-notice${notice.error ? ' error' : ''}`, role: notice.error ? 'alert' : 'status' },
    icon(notice.error ? 'warn' : 'check'), h('span', {}, notice.text)) : null;
}

function open(where) {
  page = where;
  notice = null;
  shown = SHOWN_AT_ONCE;
  emit('ui');
  document.querySelector('.macro-scroll')?.scrollTo({ top: 0 });
}

// A pack file picked from the computer: Rust checks it and keeps a copy
function importButton() {
  const input = h('input', {
    type: 'file', accept: '.json,application/json', hidden: true,
    onchange: async () => {
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      try {
        const pack = await api.importPack(await file.text());
        await loadPacks(true);
        const listing = packs().find((l) => l.origin === 'imported' && l.pack.id === pack.id);
        if (listing) open({ at: 'pack', key: keyOf(listing) });
        notice = { text: listing ? `Imported ${pack.name}` : `Imported ${pack.name}, which is for another system` };
        emit('ui');
      } catch (error) {
        notice = { error: true, text: `${file.name}: ${error}` };
        emit('ui');
      }
    },
  });
  return h('span', {}, input, h('button', {
    class: 'macro-btn subtle small macro-pack-import', type: 'button', title: 'Add a pack file (.json) to the list',
    onclick: () => input.click(),
  }, icon('plus'), 'Import pack…'));
}

function filters(all) {
  const categories = [...new Set(all.map((l) => l.pack.category).filter(Boolean))].sort();
  const pads = [...new Set(all.map((l) => l.pack.macropad))].sort((a, b) => a - b);
  const kinds = [['all', 'All'], ['apps', 'For an app'], ['general', 'Any app'], ['installed', 'Installed']];
  const set = (key) => (value) => { filter = { ...filter, [key]: value }; shown = SHOWN_AT_ONCE; emit('ui'); };
  return h('div', { class: 'macro-pack-filters' },
    h('div', { class: 'macro-pack-filter', role: 'group', 'aria-label': 'Show' },
      kinds.map(([id, text]) => h('button', {
        class: `macro-chip${filter.kind === id ? ' selected' : ''}`, type: 'button', 'aria-pressed': String(filter.kind === id),
        onclick: () => set('kind')(id),
      }, text))),
    h('div', { class: 'macro-pack-selects' },
      categories.length > 1 ? select(Object.fromEntries([['', 'Every category'], ...categories.map((c) => [c, categoryName(c)])]),
        filter.category, set('category'), { 'aria-label': 'Category', 'data-focus-key': 'packCategory' }) : null,
      pads.length > 1 ? select(Object.fromEntries([['', 'Every Macropad'], ...pads.map((n) => [String(n), macropadName(n)])]),
        filter.macropad, set('macropad'), { 'aria-label': 'Macropad', 'data-focus-key': 'packMacropad' }) : null));
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

function moreButton(total) {
  return h('button', {
    class: 'macro-btn subtle macro-pack-more', type: 'button',
    onclick: () => { shown += SHOWN_AT_ONCE; emit('ui'); },
  }, `Show more (${total - shown} left)`);
}

function home() {
  const all = packs();
  const list = all.filter(matches);
  const groups = grouped(list);
  const broken = (listings || []).filter((l) => l.error);
  const searching = query.trim().length > 0;
  const sections = [];
  if (!all.length) {
    sections.push(h('p', { class: 'macro-card-empty macro-pack-empty' }, 'No packs yet. Import a pack file to try one.'));
  } else if (!list.length) {
    sections.push(h('p', { class: 'macro-card-empty macro-pack-empty' }, 'No pack matches.'));
  } else if (searching) {
    // Each matching workflow, its Macropads beside it
    const themes = groups.flatMap((g) => g.themes);
    sections.push(h('div', { class: 'macro-pack-list' }, themes.slice(0, shown).map((t) => themeRow(t, true))));
    if (themes.length > shown) sections.push(moreButton(themes.length));
  } else {
    const general = groups.filter((g) => g.group.id === 'general');
    const apps = groups.filter((g) => g.group.id !== 'general').sort((a, b) => a.group.name.localeCompare(b.group.name));
    const here = apps.filter((g) => localApp(g.group));
    const section = (title, items) => h('section', { class: 'macro-pack-section' },
      h('h4', { class: 'macro-pack-heading' }, title), h('div', { class: 'macro-pack-grid' }, items.map(groupTile)));
    if (general.length) sections.push(section('General', general));
    if (here.length) sections.push(section('On this computer', here));
    if (apps.length) sections.push(section(here.length ? 'All apps' : 'Apps', apps));
  }
  return h('div', { class: 'macro-marketplace' },
    h('div', { class: 'macro-pack-toolbar' },
      h('label', { class: 'macro-pack-search' }, icon('search'),
        textInput(query, (value) => { query = value; shown = SHOWN_AT_ONCE; emit('ui'); }, {
          type: 'search', placeholder: all.length ? `Search ${all.length} packs` : 'Search packs', 'aria-label': 'Search packs', 'data-focus-key': 'packSearch',
        })),
      importButton()),
    all.length ? filters(all) : null,
    noticeLine(),
    ...sections,
    broken.length ? h('details', { class: 'macro-pack-broken' },
      h('summary', {}, `${broken.length} pack file${broken.length === 1 ? '' : 's'} could not be read`),
      h('ul', {}, broken.map((l) => h('li', {}, h('strong', {}, l.file), h('span', {}, l.error))))) : null);
}

function groupPage(id) {
  const mine = packs().filter((l) => groupOf(l.pack).id === id);
  const entry = grouped(mine.filter(matches))[0] || grouped(mine)[0];
  if (!entry) return home();
  const { group, themes } = entry;
  return h('div', { class: 'macro-marketplace macro-pack-group-page', 'data-group': id },
    h('div', { class: 'macro-pack-page-head' },
      iconButton('back', 'All packs', () => open({ at: 'home' })),
      art(group),
      h('div', { class: 'macro-pack-title' },
        h('h3', {}, group.name),
        h('span', {}, group.id === 'general' ? 'For any app' : localApp(group) ? 'On this computer' : 'Not found on this computer'))),
    noticeLine(),
    h('p', { class: 'macro-note' }, 'Pick a workflow, then the Macropad it goes on.'),
    h('div', { class: 'macro-pack-list' }, themes.map((t) => themeRow(t))));
}

// The Macropad as it would be: each control with what the pack puts on it
function layoutPreview(pack) {
  const layout = controlsFor(pack.macropad);
  if (!layout) return null;
  const plat = platform();
  const on = (id) => pack.bindings.find((b) => b.control === id && !b.layer);
  return h('div', { class: 'macro-pack-layout', 'aria-label': `What it puts on ${macropadName(pack.macropad)}` },
    layout.preset.rows.map((kind, row) => h('div', { class: `macro-pack-row${kind === 'fader' ? ' fader' : ''}` },
      layout.controls.filter((c) => c.row === row).map((control) => {
        const binding = on(control.id);
        const text = binding ? binding.name || describeBinding(binding, plat) : '';
        return h('div', { class: `macro-pack-cell${binding ? '' : ' empty'}`, 'data-control': control.id, title: text },
          icon(KIND_ICONS[control.type]), h('span', {}, text || '—'));
      }))),
    pack.layers?.length ? h('p', { class: 'macro-note' }, `Also on ${pack.layers.length === 1 ? 'a layer' : `${pack.layers.length} layers`} you switch to from the Macropad.`) : null);
}

function installBox(pack, listing) {
  const config = store.config;
  const installed = installedPack(config, pack.id);
  const state = status(pack);
  const layout = controlsFor(pack.macropad);
  const issues = layoutIssues(pack, layout?.controls || null);
  const conflicts = state === 'installed' ? [] : packConflicts(config, pack);
  const target = targetProfile(config, pack);
  const where = target ? profileName(target) : `a new ${pack.apps[0].name} profile`;
  const replace = replacing.get(pack.id) ?? false;
  const count = pack.bindings.length;

  const install = () => {
    let result;
    mutate((c) => { result = installPack(c, pack, { replace, newId }); });
    const kept = result.kept ? `, kept ${result.kept} of yours` : '';
    undoToast(`${state === 'update' ? 'Updated' : 'Installed'} ${pack.name} in ${profileName(store.config.profiles.find((p) => p.id === result.profile))}${kept}`, undo, 'check');
  };
  const remove = () => removeWithUndo({
    message: `Removed ${pack.name}`,
    run: () => mutate((c) => uninstallPack(c, pack.id)),
    onUndo: undo,
  });
  const show = () => {
    store.view = 'controls';
    store.profileId = installed.profile;
    store.selection = null;
    emit('ui');
  };

  const choice = (value, label) => h('label', { class: 'macro-check' },
    h('input', { type: 'radio', name: `pack-${pack.id}`, checked: replace === value, onchange: () => { replacing.set(pack.id, value); emit('ui'); } }),
    h('span', {}, label));

  const line = state === 'installed'
    ? `${packBindingCount(config, pack.id)} of its macros are in ${profileName(config.profiles.find((p) => p.id === installed.profile))}.`
    : `Puts ${count === 1 ? '1 macro' : `${count} macros`} on ${macropadName(pack.macropad)} in ${where}.`;
  return h('div', { class: 'macro-pack-install' },
    issues.length ? h('div', { class: 'macro-clash-notes' }, issues.map((text) => h('p', { class: 'macro-clash-note' }, icon('warn'), h('span', {}, text)))) : null,
    h('p', { class: 'macro-pack-where' }, line),
    conflicts.length ? h('div', { class: 'macro-pack-conflicts', role: 'radiogroup', 'aria-label': 'Where you already have macros' },
      h('p', { class: 'macro-note' }, `You already have ${conflicts.length === 1 ? 'a macro' : `${conflicts.length} macros`} on ${conflicts.length === 1 ? 'that control' : 'those controls'} there.`),
      choice(false, `Keep mine (put in ${count - conflicts.length})`),
      choice(true, `Replace ${conflicts.length === 1 ? 'it' : `all ${conflicts.length}`}`)) : null,
    h('div', { class: 'macro-row macro-pack-actions' },
      state === 'installed'
        ? h('button', { class: 'macro-btn primary', type: 'button', onclick: show }, 'Show in Controls')
        : h('button', { class: 'macro-btn primary macro-pack-install-btn', type: 'button', disabled: issues.length > 0, onclick: install },
          state === 'update' ? `Update to ${pack.version}` : 'Install'),
      installed ? h('button', { class: 'macro-btn subtle danger macro-pack-remove', type: 'button', onclick: remove }, icon('trash'), 'Remove') : null,
      listing.origin === 'imported' ? h('button', {
        class: 'macro-btn subtle macro-pack-forget', type: 'button', title: 'Take the imported file off this list; what it put in stays',
        onclick: async () => {
          await api.forgetPack(pack.id).catch(() => {});
          full.delete(keyOf(listing));
          await loadPacks(true);
          open({ at: 'home' });
          notice = { text: `Took ${pack.name} off the list` };
          emit('ui');
        },
      }, 'Remove from list') : null));
}

// What to do in the app before the pack works, and where its shortcuts are from
function setupList(pack) {
  if (!pack.setup?.length && !pack.links?.length) return null;
  const host = (url) => { try { return new URL(url).hostname; } catch { return url; } };
  return h('div', { class: 'macro-pack-setup' },
    pack.setup?.length ? h('h4', { class: 'macro-pack-heading' }, 'Before you use it') : null,
    pack.setup?.length ? h('ol', {}, pack.setup.map((step) => h('li', {}, step))) : null,
    pack.links?.length ? h('p', { class: 'macro-note' }, 'From ',
      ...pack.links.flatMap((url, i) => [i ? ', ' : '', h('a', { href: url, target: '_blank', rel: 'noreferrer' }, host(url))])) : null);
}

function packPage(listing) {
  const summary = listing.pack;
  const group = groupOf(summary);
  const pack = readPack(listing);
  const installed = installedPack(store.config, summary.id);
  // The same workflow on the other Macropads
  const siblings = packs().filter((l) => groupOf(l.pack).id === group.id && themeOf(l.pack) === themeOf(summary))
    .sort((a, b) => a.pack.macropad - b.pack.macropad);
  return h('div', { class: 'macro-marketplace macro-pack-page', 'data-pack': summary.id },
    h('div', { class: 'macro-pack-page-head' },
      iconButton('back', group.name, () => open({ at: 'group', id: group.id })),
      art(group),
      h('div', { class: 'macro-pack-title' },
        h('h3', {}, summary.theme ? `${group.name} · ${summary.theme}` : summary.name),
        h('span', {}, [summary.author && `by ${summary.author}`, `v${summary.version}`, installed && installed.version !== summary.version ? `v${installed.version} installed` : null]
          .filter(Boolean).join(' · ')))),
    siblings.length > 1 ? h('div', { class: 'macro-pack-pads macro-pack-switch', role: 'group', 'aria-label': 'Macropad' },
      siblings.map((l) => macropadChip(l, listing))) : null,
    packChips(summary),
    noticeLine(),
    ...(!pack ? [h('p', { class: 'macro-card-empty' }, 'Loading…')]
      : pack.error ? [h('p', { class: 'macro-pack-notice error', role: 'alert' }, icon('warn'), h('span', {}, pack.error))]
        : [
          (pack.description || pack.summary) ? h('div', { class: 'macro-pack-description' },
            (pack.description || pack.summary).split(/\n\s*\n/).map((para) => h('p', {}, para.trim()))) : null,
          setupList(pack),
          layoutPreview(pack),
          installBox(pack, listing),
        ]));
}

// Escape on a pack's or an app's page goes back a step
export function marketplaceBack() {
  if (store.view !== 'marketplace' || page.at === 'home') return false;
  const listing = page.at === 'pack' && packs().find((l) => keyOf(l) === page.key);
  open(listing ? { at: 'group', id: groupOf(listing.pack).id } : { at: 'home' });
  return true;
}

export function marketplaceView() {
  if (!listings) {
    loadPacks();
    return h('p', { class: 'macro-card-empty' }, 'Loading packs…');
  }
  if (page.at === 'pack') {
    const listing = packs().find((l) => keyOf(l) === page.key);
    if (listing) return packPage(listing);
  }
  if (page.at === 'group') return groupPage(page.id);
  return home();
}
