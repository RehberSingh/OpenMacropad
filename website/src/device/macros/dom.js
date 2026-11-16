// Small DOM builders for the macro editor, which redraws its parts from the
// store rather than patching them.

// h('button', { class: 'x', onclick }, 'text', child) — attributes starting
// with "on" become listeners; false, null and undefined are left out
export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([name, value]) => {
    if (value === false || value === null || value === undefined) return;
    if (name.startsWith('on') && typeof value === 'function') node.addEventListener(name.slice(2), value);
    else if (name === 'class') node.className = value;
    else if (name === 'html') node.innerHTML = value;
    else if (name in node && typeof value !== 'string') node[name] = value;
    else node.setAttribute(name, value === true ? '' : value);
  });
  children.flat(Infinity).forEach((child) => {
    if (child === null || child === undefined || child === false) return;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  });
  return node;
}

export function icon(name) {
  const span = document.createElement('span');
  span.className = 'macro-icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = ICONS[name] || '';
  return span;
}

const svg = (body) => `<svg viewBox="0 0 24 24">${body}</svg>`;

export const ICONS = {
  macro: svg('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 8h2v2H8zM14 8h2v2h-2zM8 14h2v2H8zM14 14h2v2h-2z"/>'),
  close: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>'),
  paste: svg('<path d="M9 4h6v3H9zM8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/>'),
  play: svg('<path d="M7 5v14l11-7z"/>'),
  stop: svg('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  record: svg('<circle cx="12" cy="12" r="6"/>'),
  grip: svg('<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>'),
  up: svg('<path d="m6 15 6-6 6 6"/>'),
  down: svg('<path d="m6 9 6 6 6-6"/>'),
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
  redo: svg('<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  app: svg('<rect x="3" y="3" width="18" height="18" rx="5"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  warn: svg('<path d="M12 3 2 21h20zM12 10v5M12 18h.01"/>'),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'),
  back: svg('<path d="m15 18-6-6 6-6"/>'),
  chevron: svg('<path d="m9 18 6-6-6-6"/>'),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  keyboard: svg('<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>'),
  text: svg('<path d="M4 7V5h16v2M10 19h4M12 5v14"/>'),
  sound: svg('<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="M15.5 9.8a3 3 0 0 1 0 4.4M17.8 7.6a6.2 6.2 0 0 1 0 8.8"/>'),
  window: svg('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M11 4v16"/>'),
  system: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>'),
  mouse: svg('<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v4"/>'),
  bolt: svg('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
  flow: svg('<path d="M17 3h4v4M3 7h11a4 4 0 0 1 4 4v9"/><path d="m21 3-5 5M7 21H3v-4"/><path d="m3 21 5-5"/>'),
  midi: svg('<circle cx="12" cy="12" r="9"/><circle cx="8.5" cy="10.5" r="1"/><circle cx="12" cy="8.5" r="1"/><circle cx="15.5" cy="10.5" r="1"/><circle cx="7.5" cy="14" r="1"/><circle cx="16.5" cy="14" r="1"/>'),
  dial: svg('<circle cx="12" cy="12" r="8"/><path d="M12 12 16 8"/>'),
  sparkles: svg('<path d="m12 3 1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  layers: svg('<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>'),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>'),
  next: svg('<path d="m5 6 8 6-8 6zM17 6v12"/>'),
  off: svg('<circle cx="12" cy="12" r="8.5"/><path d="m6 18 12-12"/>'),
  zones: svg('<rect x="3" y="8" width="18" height="8" rx="2"/><path d="M9 8v8M15 8v8"/>'),
  key: svg('<rect x="4" y="4" width="16" height="16" rx="4"/><rect x="8" y="8" width="8" height="8" rx="2"/>'),
  fader: svg('<path d="M12 3v18"/><rect x="8" y="9" width="8" height="5" rx="1.5"/>'),
  pot: svg('<circle cx="12" cy="12" r="8"/><path d="M12 12V5"/>'),
  globe: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
  press: svg('<path d="M12 3v11M7.5 9.5 12 14l4.5-4.5M5 20h14"/>'),
  release: svg('<path d="M12 20V9M7.5 13.5 12 9l4.5 4.5M5 4h14"/>'),
  doubleTap: svg('<path d="m7 5 5 5 5-5M7 12l5 5 5-5M5 21h14"/>'),
  combo: svg('<rect x="2.5" y="7" width="8.5" height="10" rx="2.5"/><rect x="13" y="7" width="8.5" height="10" rx="2.5"/>'),
  cw: svg('<path d="M20 12a8 8 0 1 1-2.6-5.9L20 8.5"/><path d="M20 3.5v5h-5"/>'),
  ccw: svg('<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 3.5v5h5"/>'),
  pushCw: svg('<path d="M20 12a8 8 0 1 1-2.6-5.9L20 8.5"/><path d="M20 3.5v5h-5"/><circle cx="12" cy="12" r="2.5"/>'),
  pushCcw: svg('<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 3.5v5h5"/><circle cx="12" cy="12" r="2.5"/>'),
};

// A labelled field row
export function field(label, control, hint) {
  return h('label', { class: 'macro-field' },
    h('span', { class: 'macro-field-label' }, label),
    control,
    hint ? h('span', { class: 'macro-field-hint' }, hint) : null);
}

export function select(options, value, onchange, attrs = {}) {
  const node = h('select', { class: 'macro-select', ...attrs, onchange: (e) => onchange(e.target.value) });
  Object.entries(options).forEach(([key, label]) => node.append(h('option', { value: key }, label)));
  node.value = value ?? '';
  return node;
}

export function textInput(value, oninput, attrs = {}) {
  return h('input', { class: 'macro-input', type: 'text', value: value ?? '', spellcheck: false, ...attrs, oninput: (e) => oninput(e.target.value) });
}

// A half-typed number ("", "-") reads as empty: it is left alone rather than
// saved as 0
export function numberInput(value, oninput, attrs = {}) {
  return h('input', {
    class: 'macro-input macro-number', type: 'number', value: String(value ?? 0), ...attrs,
    oninput: (e) => {
      if (e.target.value.trim() === '') return;
      const number = Number(e.target.value);
      if (Number.isFinite(number)) oninput(number);
    },
  });
}

// A number with its unit inside the field's right edge
export function unitInput(value, oninput, unit, attrs = {}) {
  return h('div', { class: 'macro-unit' },
    numberInput(value, oninput, attrs),
    h('span', { class: 'macro-unit-label', 'aria-hidden': 'true' }, unit));
}

// { label, control, wide } for fieldGrid; a wide one takes a whole row
export function cell(label, control, wide = false) {
  return control ? { label, control, wide } : null;
}

// Labelled fields in even columns, every control the same height
export function fieldGrid(cells) {
  const list = cells.filter(Boolean);
  if (!list.length) return null;
  return h('div', { class: 'macro-fields' }, list.map(({ label, control, wide }) => {
    const input = control.matches?.('input, select, textarea') ? control : control.querySelector?.('input, select');
    if (input && label && !input.hasAttribute('aria-label')) input.setAttribute('aria-label', label);
    return h('div', { class: `macro-field${wide ? ' wide' : ''}` },
      h('span', { class: 'macro-field-label' }, label),
      control);
  }));
}

export function checkbox(checked, onchange, label) {
  return h('label', { class: 'macro-check' },
    h('input', { type: 'checkbox', checked: Boolean(checked), onchange: (e) => onchange(e.target.checked) }),
    h('span', {}, label));
}

export function iconButton(name, label, onclick, attrs = {}) {
  return h('button', { class: 'macro-icon-btn', type: 'button', title: label, 'aria-label': label, onclick, ...attrs }, icon(name));
}

// Every delete in the editor is this bin, at the right end of what it removes
export function deleteButton(label, onclick, attrs = {}) {
  return iconButton('trash', label, onclick, { ...attrs, class: `macro-icon-btn macro-delete ${attrs.class || ''}`.trim() });
}

const COLLAPSE_MS = 200;
const UNDO_MS = 6000;
let toast = null;

// Removes something so it is seen going: `node` folds away, then `run` makes
// the change and a bar at the bottom of the panel says what went, with Undo.
// node may be null (a setting that closes as it goes).
export function removeWithUndo({ node = null, message, run, onUndo }) {
  const done = () => {
    run();
    undoToast(message, onUndo);
  };
  const reduced = document.documentElement.hasAttribute('data-reduced-motion');
  if (!node || reduced) { done(); return; }
  node.style.height = `${node.offsetHeight}px`;
  node.style.overflow = 'hidden';
  void node.offsetHeight;
  node.classList.add('macro-removing');
  node.style.height = '0px';
  setTimeout(done, COLLAPSE_MS);
}

// A bar at the bottom of the panel saying what just changed, with Undo
export function undoToast(message, onUndo, glyph = 'trash') {
  const panel = document.querySelector('.macro-panel');
  if (!panel) return;
  toast?.remove();
  let timer = null;
  const hide = () => {
    clearTimeout(timer);
    node.classList.add('leaving');
    setTimeout(() => node.remove(), COLLAPSE_MS);
    if (toast === node) toast = null;
  };
  const node = h('div', { class: 'macro-undo-toast', role: 'status', 'aria-live': 'polite' },
    icon(glyph),
    h('span', { class: 'macro-undo-text' }, message),
    h('button', { class: 'macro-btn small macro-undo-btn', type: 'button', onclick: () => { hide(); onUndo(); } }, icon('undo'), 'Undo'),
    iconButton('close', 'Dismiss', hide, { class: 'macro-icon-btn macro-undo-close' }));
  // Hovering keeps it while the pointer is on it
  node.addEventListener('pointerenter', () => clearTimeout(timer));
  node.addEventListener('pointerleave', () => { timer = setTimeout(hide, UNDO_MS / 2); });
  panel.append(node);
  toast = node;
  timer = setTimeout(hide, UNDO_MS);
}

function selectionOf(node) {
  try { return [node.selectionStart, node.selectionEnd]; } catch { return [null, null]; }
}

// The field being typed in, redrawn with what it already holds: it can stay
// the same element
function sameField(old, next) {
  if (old.tagName !== next.tagName || old.type !== next.type) return false;
  if (old.tagName !== 'TEXTAREA' && !(old.tagName === 'INPUT' && /^(text|search|number)$/.test(old.type))) return false;
  if (old.value === next.value) return true;
  return old.type === 'number' && (old.value.trim() === '' || Number(old.value) === Number(next.value));
}

// Keeps focus and the caret across a redraw that replaces the field. A field
// being typed in is put back as it was, so its caret, a half-typed number
// and an input method's composition all survive.
export function preserveFocus(container, redraw) {
  const active = document.activeElement;
  const key = active && container.contains(active) ? active.dataset.focusKey : null;
  const [start, end] = key ? selectionOf(active) : [null, null];
  const scroll = container.scrollTop;
  redraw();
  container.scrollTop = scroll;
  if (!key) return;
  const next = container.querySelector(`[data-focus-key="${CSS.escape(key)}"]`);
  if (!next) return;
  const target = next !== active && sameField(active, next) ? active : next;
  if (target === active && next !== active) next.replaceWith(active);
  target.focus({ preventScroll: true });
  if (start !== null && typeof target.setSelectionRange === 'function') {
    try { target.setSelectionRange(start, end); } catch { /* number inputs */ }
  }
}
