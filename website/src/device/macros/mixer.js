// The Mixer: the output and input, display brightness and every app that
// uses sound, each with a slider that moves it now and a way to put it on a
// control: press "Put on a control", then move a fader, turn an encoder or
// press a key on the macropad (or click one on the model).
import { onHubInput } from '../devices.js';
import { iconFor } from './app-picker.js';
import { makeDial } from './catalog.js';
import { controlLabel } from './controls.js';
import { h, icon, iconButton, select } from './dom.js';
import { api, emit, mutate, newBinding, platform, profile, profileName, store } from './store.js';

const POLL_MS = 600;
const PRIVACY_AUDIO = 'x-apple.systempreferences:com.apple.preference.security?Privacy_AudioCapture';

let root = null;
let timer = null;
let data = null;
let rows = new Map();
// { key, label, target, done } while waiting for a control
let learning = null;
let stopLearning = null;
let notice = null;

const svg = (body) => `<svg viewBox="0 0 24 24">${body}</svg>`;
const GLYPHS = {
  output: svg('<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="M15.5 9.8a3 3 0 0 1 0 4.4M17.8 7.6a6.2 6.2 0 0 1 0 8.8"/>'),
  input: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>'),
  brightness: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>'),
  muted: svg('<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>'),
  sound: svg('<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="M15.5 9.8a3 3 0 0 1 0 4.4"/>'),
  plug: svg('<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>'),
};

function glyph(name) {
  return h('span', { class: 'macro-mixer-glyph', html: GLYPHS[name] || '' });
}

function appRefOf(app) {
  const plat = platform();
  return { name: app.name, mac: plat === 'macos' ? app.id : '', win: plat === 'windows' ? app.id : '', path: app.path };
}

// What each strip moves, as the mixer command and a binding name it
function strips() {
  if (!data) return [];
  const list = [];
  if (data.output) list.push({ key: 'output', name: 'Output', glyph: 'output', target: { kind: 'output' }, ...data.output, devices: data.devices.filter((d) => !d.input) });
  if (data.input) list.push({ key: 'input', name: 'Microphone', glyph: 'input', target: { kind: 'input' }, ...data.input, devices: data.devices.filter((d) => d.input) });
  if (typeof data.brightness === 'number') list.push({ key: 'brightness', name: 'Brightness', glyph: 'brightness', target: { kind: 'brightness' }, volume: data.brightness, noMute: true });
  data.apps.forEach((app) => list.push({
    key: `app:${app.id.toLowerCase()}`, name: app.name, app, image: app.path ? iconFor(app.path) : null,
    target: { kind: 'app', app: appRefOf(app) }, volume: app.volume, muted: app.muted, playing: app.playing, peak: app.peak, error: app.error,
  }));
  return list;
}

// Sends the newest slider value, one at a time, so a drag never queues up
function sender(target) {
  let busy = false;
  let next = null;
  const flush = async () => {
    if (busy || next === null) return;
    busy = true;
    const volume = next;
    next = null;
    try { await api.mixerSet(target, { volume }); } catch (error) { showNotice(String(error?.message || error), true); }
    busy = false;
    flush();
  };
  return (volume) => { next = volume; flush(); };
}

function buildRow(strip) {
  const send = sender(strip.target);
  const range = h('input', {
    class: 'macro-mixer-range', type: 'range', min: 0, max: 100, step: 1, 'aria-label': `${strip.name} level`,
    oninput: (event) => {
      const value = Number(event.target.value);
      parts.value.textContent = `${value}%`;
      range.style.setProperty('--fill', `${value}%`);
      send(value / 100);
    },
  });
  const parts = {
    range,
    value: h('span', { class: 'macro-mixer-value' }),
    meter: h('span', { class: 'macro-mixer-meter-fill' }),
    status: h('span', { class: 'macro-mixer-status' }),
    mute: strip.noMute ? null : h('button', {
      class: 'macro-icon-btn macro-mixer-mute', type: 'button',
      onclick: async () => {
        const muted = !rows.get(strip.key)?.muted;
        try { await api.mixerSet(strip.target, { muted }); } catch (error) { showNotice(String(error?.message || error), true); }
        refresh();
      },
    }),
    device: null,
    icon: strip.app ? h('span', { class: 'macro-mixer-app-icon' }) : glyph(strip.glyph),
  };
  if (strip.devices) {
    parts.device = select({}, '', (name) => api.mixerSet({ kind: 'device', name, input: strip.key === 'input' })
      .catch((error) => showNotice(String(error?.message || error), true)).then(refresh), {
      class: 'macro-select macro-mixer-device', 'aria-label': `${strip.name} device`,
    });
  }
  const node = h('div', { class: `macro-mixer-row${strip.app ? ' app' : ''}` },
    parts.icon,
    h('div', { class: 'macro-mixer-main' },
      h('div', { class: 'macro-mixer-head' },
        h('span', { class: 'macro-mixer-name' }, strip.name),
        parts.device || parts.status,
        parts.value),
      h('div', { class: 'macro-mixer-slider' }, range,
        strip.app ? h('span', { class: 'macro-mixer-meter', 'aria-hidden': 'true' }, parts.meter) : null)),
    parts.mute || h('span', { class: 'macro-mixer-spacer', 'aria-hidden': 'true' }),
    iconButton('macro', `Put ${strip.name} on a control`, () => startLearning(strip), { class: 'macro-icon-btn macro-mixer-assign' }));
  return { node, parts, muted: false };
}

function updateRow(row, strip) {
  const { parts } = row;
  const percent = Math.round((strip.volume ?? 0) * 100);
  if (document.activeElement !== parts.range) {
    parts.range.value = String(percent);
    parts.range.style.setProperty('--fill', `${percent}%`);
    parts.value.textContent = `${percent}%`;
  }
  row.muted = Boolean(strip.muted);
  row.node.classList.toggle('muted', row.muted);
  if (parts.mute) {
    parts.mute.innerHTML = GLYPHS[row.muted ? 'muted' : 'sound'];
    parts.mute.title = row.muted ? `Unmute ${strip.name}` : `Mute ${strip.name}`;
    parts.mute.setAttribute('aria-label', parts.mute.title);
    parts.mute.setAttribute('aria-pressed', String(row.muted));
  }
  if (strip.app) {
    const image = strip.image || (strip.app.path ? iconFor(strip.app.path) : null);
    if (image && parts.icon.dataset.src !== image) {
      parts.icon.dataset.src = image;
      parts.icon.replaceChildren(h('img', { src: image, alt: '' }));
    } else if (!image && !parts.icon.firstChild) {
      parts.icon.append(icon('app'));
      if (strip.app.path) api.icon(strip.app.path).then((src) => { if (src) { parts.icon.dataset.src = src; parts.icon.replaceChildren(h('img', { src, alt: '' })); } }).catch(() => {});
    }
    parts.meter.style.width = `${Math.min(100, Math.round(Math.sqrt(strip.peak || 0) * 100))}%`;
    parts.status.textContent = strip.error ? 'Needs permission' : strip.playing ? 'Playing' : strip.app.pids.length ? 'Quiet' : 'Not open';
    parts.status.classList.toggle('playing', Boolean(strip.playing));
    parts.status.classList.toggle('error', Boolean(strip.error));
    parts.status.title = strip.error || '';
  }
  if (parts.device && strip.devices) {
    const current = strip.devices.find((d) => d.default)?.name || '';
    const names = strip.devices.map((d) => d.name).join('\n');
    if (parts.device.dataset.names !== names) {
      parts.device.dataset.names = names;
      parts.device.replaceChildren(...strip.devices.map((d) => h('option', { value: d.name }, d.name)));
    }
    if (document.activeElement !== parts.device) parts.device.value = current;
  }
}

function showNotice(text, error = false, action = null) {
  notice = { text, error, action };
  draw();
}

function draw() {
  if (!root) return;
  const list = strips();
  const keys = new Set(list.map((s) => s.key));
  rows.forEach((row, key) => { if (!keys.has(key)) { row.node.remove(); rows.delete(key); } });
  const permission = data?.apps.some((a) => a.error);
  const head = [];
  if (learning) {
    head.push(h('div', { class: 'macro-banner learn' }, icon('macro'),
      h('div', {}, h('strong', {}, `Move a control for ${learning.label}`),
        h('p', {}, 'A fader or pot follows it, an encoder turns it, a key mutes it. Or click a control on the model.')),
      h('button', { class: 'macro-btn subtle', type: 'button', onclick: cancelLearning }, 'Cancel')));
  } else if (notice) {
    head.push(h('div', { class: `macro-banner${notice.error ? ' error' : ''}` }, icon(notice.error ? 'warn' : 'macro'),
      h('div', {}, h('p', {}, notice.text)),
      notice.action,
      iconButton('close', 'Dismiss', () => { notice = null; draw(); })));
  }
  if (permission && platform() === 'macos') {
    head.push(h('div', { class: 'macro-banner warn' }, icon('lock'),
      h('div', {}, h('strong', {}, 'Let OpenMacropad change app volume'),
        h('p', {}, 'macOS needs Screen & System Audio Recording for it. Only the sound’s level changes; nothing is recorded or kept.')),
      h('button', { class: 'macro-btn primary', type: 'button', onclick: () => api.test([{ type: 'open', target: PRIVACY_AUDIO }]) }, 'Open Settings')));
  }
  const fixed = list.filter((s) => !s.app);
  const apps = list.filter((s) => s.app);
  const section = (title, items, empty) => {
    const box = h('div', { class: 'macro-mixer-section' }, h('div', { class: 'macro-add-group' }, title));
    items.forEach((strip) => {
      let row = rows.get(strip.key);
      if (!row) { row = buildRow(strip); rows.set(strip.key, row); }
      updateRow(row, strip);
      box.append(row.node);
    });
    if (!items.length && empty) box.append(h('p', { class: 'macro-empty' }, empty));
    return box;
  };
  root.replaceChildren(
    ...head,
    data ? section('System', fixed) : h('p', { class: 'macro-empty' }, 'Reading levels…'),
    data ? section('Apps', apps, 'No app is using sound. Apps show up here once they play something.') : null,
    data ? h('p', { class: 'macro-note' }, `Changes here happen now. To give one to the macropad, use the macro button on its row; it goes in ${profileName(profile())}.`) : null);
}

async function refresh() {
  try {
    data = await api.mixer();
  } catch (error) {
    data = data || { output: null, input: null, brightness: null, apps: [], devices: [] };
    notice = { text: `Could not read levels: ${error?.message || error}`, error: true };
  }
  draw();
}

// ---------------------------------------------------------------------------
// Put on a control
// ---------------------------------------------------------------------------

function valueTarget(strip) {
  if (strip.key === 'output') return { type: 'volume' };
  if (strip.key === 'input') return { type: 'micVolume' };
  if (strip.key === 'brightness') return { type: 'brightness' };
  return { type: 'appVolume', app: strip.target.app };
}

function keyActions(strip) {
  const toggle = (type, extra = {}) => [{ type, mode: 'toggleMute', value: 0, ...extra }];
  if (strip.key === 'output') return toggle('volume');
  if (strip.key === 'input') return toggle('mic');
  if (strip.key === 'brightness') {
    return [{ type: 'toggle', a: [{ type: 'brightness', mode: 'set', value: 30 }], b: [{ type: 'brightness', mode: 'set', value: 100 }] }];
  }
  return toggle('appVolume', { app: strip.target.app });
}

function dialKind(strip) {
  return { output: 'volume', input: 'mic', brightness: 'brightness' }[strip.key] || 'appVolume';
}

// Binds the strip to a control in the profile and layer being edited
function assign(strip, addr, control, kind) {
  mutate(() => {
    const p = profile();
    p.bindings = p.bindings.filter((b) => !(b.addr === addr && b.control === control && (b.layer || '') === store.layer));
    const binding = newBinding(addr, control, kind);
    binding.name = strip.app ? `${strip.name} volume` : strip.name;
    if (kind === 'pot' || kind === 'fader') binding.value = valueTarget(strip);
    else if (kind === 'encoder') makeDial(binding, dialKind(strip), strip.target.app);
    else binding.triggers = [{ on: 'press', actions: keyActions(strip), overlap: 'queue', repeat: null, with: null }];
    p.bindings.push(binding);
  });
  const { label, moduleName } = controlLabel(addr, control);
  const what = kind === 'key' ? 'mutes' : kind === 'encoder' ? 'turns' : 'sets';
  showNotice(`${moduleName} · ${label} now ${what} ${strip.name}${kind === 'key' && strip.key === 'brightness' ? ' (dim/bright)' : ''}.`, false,
    h('button', {
      class: 'macro-btn subtle small', type: 'button',
      onclick: () => {
        store.selection = { addr, control, kind, label, moduleName };
        store.view = 'controls';
        emit('ui');
      },
    }, 'Edit'));
}

function kindOf(input) {
  const known = controlLabel(input.addr, input.controlId).kind;
  if (known) return known;
  if (input.kind === 'note') return 'key';
  // An encoder sends small steps around 64; pots and faders sweep
  return Math.abs(input.value - 64) <= 3 ? 'encoder' : 'fader';
}

function startLearning(strip) {
  cancelLearning();
  learning = { key: strip.key, label: strip.name, strip };
  // Notes from encoders' push switches come with turns: wait a moment for a
  // turn before taking a press as a key
  let pressTimer = null;
  const off = onHubInput((input) => {
    if (!learning) return;
    const kind = kindOf(input);
    if (input.kind === 'note' && input.value === 0) return;
    if (kind === 'encoder' && input.kind === 'note') return;
    clearTimeout(pressTimer);
    const done = () => {
      const { strip: chosen } = learning;
      cancelLearning();
      assign(chosen, input.addr, input.controlId, kind);
    };
    if (input.kind === 'note') pressTimer = setTimeout(done, 250);
    else done();
  });
  stopLearning = () => { off?.(); clearTimeout(pressTimer); };
  draw();
}

function cancelLearning() {
  stopLearning?.();
  stopLearning = null;
  if (learning) {
    learning = null;
    draw();
  }
}

// A control clicked on the model while waiting: the panel hands it here
export function mixerTakesPick(control) {
  if (!learning) return false;
  const { strip } = learning;
  cancelLearning();
  assign(strip, control.addr, control.control, control.kind);
  return true;
}

export function mixerLearning() {
  return Boolean(learning);
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

export function mixerView() {
  if (!root) root = h('div', { class: 'macro-mixer' });
  draw();
  if (!timer) {
    refresh();
    timer = setInterval(refresh, POLL_MS);
  }
  return root;
}

export function stopMixer() {
  clearInterval(timer);
  timer = null;
  cancelLearning();
}
