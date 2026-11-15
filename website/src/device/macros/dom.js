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

export function numberInput(value, oninput, attrs = {}) {
  return h('input', {
    class: 'macro-input macro-number', type: 'number', value: String(value ?? 0), ...attrs,
    oninput: (e) => {
      const number = Number(e.target.value);
      if (Number.isFinite(number)) oninput(number);
    },
  });
}

export function checkbox(checked, onchange, label) {
  return h('label', { class: 'macro-check' },
    h('input', { type: 'checkbox', checked: Boolean(checked), onchange: (e) => onchange(e.target.checked) }),
    h('span', {}, label));
}

export function iconButton(name, label, onclick, attrs = {}) {
  return h('button', { class: 'macro-icon-btn', type: 'button', title: label, 'aria-label': label, onclick, ...attrs }, icon(name));
}

// Keeps focus and the caret in a text field across a redraw that replaces it
export function preserveFocus(container, redraw) {
  const active = document.activeElement;
  const key = active && container.contains(active) ? active.dataset.focusKey : null;
  const start = key ? active.selectionStart : null;
  const end = key ? active.selectionEnd : null;
  const scroll = container.scrollTop;
  redraw();
  container.scrollTop = scroll;
  if (!key) return;
  const next = container.querySelector(`[data-focus-key="${CSS.escape(key)}"]`);
  if (!next) return;
  next.focus({ preventScroll: true });
  if (start !== null && typeof next.setSelectionRange === 'function') {
    try { next.setSelectionRange(start, end); } catch { /* number inputs */ }
  }
}
