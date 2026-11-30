// The module browser: every module as a top-down sketch, sorted by number,
// keys, knobs or faders, with chips that bring the modules having every
// picked control to the front. Opens from the grid button before the module
// dots or the G key; picking a card loads that module.
import { playUiClickSound } from '../audio/ui.js';
import { closeAllColorArcs } from '../colors/arc-picker.js';
import { setColorDropdownOpen } from '../colors/dropdown.js';
import { motionReduced } from '../core/motion.js';
import { escapeHtml, triggerHaptic } from '../core/util.js';
import { currentModelIndex, loadModel } from '../models/carousel.js';
import { MODELS } from '../models/manifest.js';
import { browseModules, countText, describeCounts, featureCounts, FEATURES, featureList, SORTS } from '../models/module-features.js';
import { openStudio } from '../studio/index.js';
import { showError } from './loading.js';

const STORAGE_KEY = 'macropad-module-browser';

export let moduleBrowserOpen = false;

let root = null;
let grid = null;
let returnFocus = null;
const view = { sort: 'number', filters: [] };
const backgroundInert = new Map();

function readView() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (SORTS.some((s) => s.id === saved.sort)) view.sort = saved.sort;
    if (Array.isArray(saved.filters)) view.filters = FEATURES.map((f) => f.id).filter((id) => saved.filters.includes(id));
  } catch {
    // A remembered sort is a nicety; the defaults do
  }
}

function saveView() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(view));
  } catch {
    // Private windows and blocked storage forget it
  }
}

// --------------------------------------------------------------- sketches

// The module from above in a 100 × 116 box (the case is 92.2 × 107.2 mm):
// four rows of keys, encoders and pots, or one fader across a row
export function layoutSketch(rows) {
  const left = 9;
  const top = 12;
  const col = 20.5;
  const row = 23;
  const parts = [];
  rows.forEach((cells, r) => {
    const cy = top + r * row + row / 2;
    if (cells.length === 1 && cells[0] === 'fader') {
      parts.push(
        `<rect class="sk-track" x="${left + 3}" y="${cy - 1.5}" width="${col * 4 - 6}" height="3" rx="1.5"/>`,
        `<rect class="sk-fader" x="45.5" y="${cy - 7}" width="9" height="14" rx="2.5"/>`,
      );
      return;
    }
    cells.forEach((type, c) => {
      const cx = left + c * col + col / 2;
      if (type === 'key') parts.push(`<rect class="sk-key" x="${cx - 7.5}" y="${cy - 7.5}" width="15" height="15" rx="3"/>`);
      else if (type === 'encoder') {
        parts.push(
          `<circle class="sk-encoder" cx="${cx}" cy="${cy}" r="7.5"/>`,
          `<line class="sk-notch" x1="${cx}" y1="${cy - 6}" x2="${cx}" y2="${cy - 2.5}"/>`,
        );
      } else if (type === 'pot') {
        parts.push(`<circle class="sk-pot-ring" cx="${cx}" cy="${cy}" r="6"/>`, `<circle class="sk-pot" cx="${cx}" cy="${cy}" r="2.2"/>`);
      } else parts.push(`<rect class="sk-empty" x="${cx - 7}" y="${cy - 7}" width="14" height="14" rx="3"/>`);
    });
  });
  return `<svg class="module-sketch" viewBox="0 0 100 116" aria-hidden="true" focusable="false"><rect class="sk-plate" x="1" y="1" width="98" height="114" rx="11"/>${parts.join('')}</svg>`;
}

const ICONS = {
  key: '<rect x="1.5" y="1.5" width="9" height="9" rx="2"/>',
  encoder: '<circle cx="6" cy="6" r="4.75"/>',
  pot: '<circle cx="6" cy="6" r="3.75" fill="none" stroke-width="2"/>',
  fader: '<rect x="3.5" y="0.75" width="5" height="10.5" rx="1.5"/>',
};
const featureIcon = (id) => `<svg class="mb-icon mb-icon-${id}" viewBox="0 0 12 12" aria-hidden="true" focusable="false">${ICONS[id]}</svg>`;

// ------------------------------------------------------------------ cards

function cardHtml(model, index) {
  const counts = featureCounts(model);
  const sketch = model.rows ? layoutSketch(model.rows) : '<span class="module-sketch module-sketch-missing" aria-hidden="true"></span>';
  const chips = FEATURES.filter((f) => counts[f.id])
    .map((f) => `<span class="mb-count mb-count-${f.id}">${featureIcon(f.id)}${counts[f.id]}</span>`)
    .join('');
  return `
    <li class="mb-item" data-index="${index}">
      <button class="mb-card" type="button" data-index="${index}" aria-label="${escapeHtml(`${model.name}: ${describeCounts(counts)}`)}">
        <span class="mb-card-head">
          <span class="mb-card-name">${escapeHtml(model.name)}</span>
          ${model.custom ? '<span class="mb-card-tag">Yours</span>' : ''}
          <span class="mb-card-aside"></span>
        </span>
        ${sketch}
        <span class="mb-counts">${chips || '<span class="mb-count">Empty</span>'}</span>
      </button>
    </li>`;
}

function renderGrid() {
  grid.innerHTML = `${MODELS.map(cardHtml).join('')}
    <li class="mb-item mb-item-build">
      <button class="mb-card mb-card-build" type="button">
        <span class="mb-build-plus" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 6v12M6 12h12"/></svg></span>
        <span class="mb-card-name">Build your own</span>
        <span class="mb-build-hint">Lay out keys, encoders, pots and faders in the Layout Studio</span>
      </button>
    </li>`;
  grid.querySelectorAll('.mb-card[data-index]').forEach((card) => {
    card.addEventListener('click', () => pick(Number(card.dataset.index)));
  });
  grid.querySelector('.mb-card-build').addEventListener('click', () => {
    triggerHaptic(5);
    setModuleBrowserOpen(false, { quiet: true });
    openStudio();
  });
  arrange(false);
}

// Order, dim and label the cards for the current sort and filters, sliding
// each card from where it was
function arrange(animate = true) {
  const items = [...grid.querySelectorAll('.mb-item[data-index]')];
  const before = animate && !motionReduced() ? new Map(items.map((item) => [item, item.getBoundingClientRect()])) : null;
  const list = browseModules(MODELS, view);
  const sort = SORTS.find((s) => s.id === view.sort);
  const build = grid.querySelector('.mb-item-build');
  for (const { index, counts, match } of list) {
    const item = grid.querySelector(`.mb-item[data-index="${index}"]`);
    if (!item) continue;
    grid.insertBefore(item, build);
    item.classList.toggle('mb-dim', !match);
    const card = item.querySelector('.mb-card');
    card.toggleAttribute('aria-current', index === currentModelIndex);
    // "3 faders" when sorting by faders; nothing for none
    const value = sort.value?.(counts);
    item.querySelector('.mb-card-aside').textContent = value ? countText(value, sort) : '';
  }
  if (before) {
    for (const item of items) {
      const from = before.get(item);
      const to = item.getBoundingClientRect();
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      item.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
        duration: 420,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      });
    }
  }

  const matches = list.filter((entry) => entry.match).length;
  const total = MODELS.length;
  const custom = MODELS.filter((m) => m.custom).length;
  const count = root.querySelector('.module-browser-count');
  if (view.filters.length) {
    count.textContent = matches
      ? `${matches} of ${total} have ${featureList(view.filters)}`
      : `No module has ${featureList(view.filters)} together`;
  } else {
    count.textContent = `${total} module${total === 1 ? '' : 's'}${custom ? ` · ${custom} of yours` : ''}`;
  }
  root.querySelectorAll('.mb-sort-btn').forEach((btn) => {
    const on = btn.dataset.sort === view.sort;
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
    btn.tabIndex = on ? 0 : -1;
  });
  root.querySelectorAll('.mb-chip').forEach((chip) => {
    chip.setAttribute('aria-pressed', view.filters.includes(chip.dataset.feature) ? 'true' : 'false');
  });
  root.querySelector('.mb-clear').hidden = !view.filters.length;
}

function pick(index) {
  const model = MODELS[index];
  if (!model) return;
  triggerHaptic(5);
  setModuleBrowserOpen(false, { quiet: true });
  playUiClickSound('toggle', true);
  if (index === currentModelIndex) return;
  loadModel(model.id, index > currentModelIndex ? 1 : -1).catch((error) => showError(error));
}

function setSort(id) {
  if (view.sort === id) return;
  view.sort = id;
  saveView();
  playUiClickSound('toggle', true);
  arrange();
}

function toggleFilter(id) {
  view.filters = view.filters.includes(id) ? view.filters.filter((f) => f !== id) : [...view.filters, id];
  view.filters = FEATURES.map((f) => f.id).filter((f) => view.filters.includes(f));
  saveView();
  playUiClickSound('toggle', view.filters.includes(id));
  arrange();
}

// ------------------------------------------------------------ open, close

function setBackgroundInert(on) {
  if (on) {
    for (let node = root; node.parentElement; node = node.parentElement) {
      for (const sibling of node.parentElement.children) {
        if (sibling === node) continue;
        backgroundInert.set(sibling, sibling.inert);
        sibling.inert = true;
      }
      if (node.parentElement === document.body) break;
    }
  } else {
    backgroundInert.forEach((inert, element) => { element.inert = inert; });
    backgroundInert.clear();
  }
}

export function setModuleBrowserOpen(open, { quiet = false } = {}) {
  if (!root || moduleBrowserOpen === open) return;
  moduleBrowserOpen = open;
  if (open) {
    returnFocus = document.activeElement;
    closeAllColorArcs();
    setColorDropdownOpen(false);
    renderGrid();
  }
  if (!quiet) playUiClickSound('drawer', open);
  root.inert = !open;
  setBackgroundInert(open);
  root.classList.toggle('open', open);
  root.setAttribute('aria-hidden', open ? 'false' : 'true');
  document.querySelectorAll('.module-dot-browse').forEach((btn) => btn.setAttribute('aria-expanded', open ? 'true' : 'false'));
  if (open) {
    const current = grid.querySelector('.mb-card[aria-current]') || grid.querySelector('.mb-card');
    current?.focus({ preventScroll: true });
    current?.scrollIntoView({ block: 'nearest' });
  } else if (root.contains(document.activeElement) || document.activeElement === document.body) {
    const fallback = document.querySelector('.module-dot.active');
    (returnFocus?.isConnected ? returnFocus : fallback)?.focus({ preventScroll: true });
  }
}

export function toggleModuleBrowser() {
  triggerHaptic(6);
  setModuleBrowserOpen(!moduleBrowserOpen);
}

// Arrow keys move between cards in reading order, a row at a time up and down
function moveFocus(event) {
  const cards = [...grid.querySelectorAll('.mb-card')];
  const at = cards.indexOf(document.activeElement);
  if (at < 0) return false;
  const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[event.key];
  let next;
  if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = cards.length - 1;
  else if (step) next = Math.min(cards.length - 1, Math.max(0, at + step));
  else return false;
  cards[next].focus();
  cards[next].scrollIntoView({ block: 'nearest' });
  return true;
}

function onKeydown(event) {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    triggerHaptic(5);
    setModuleBrowserOpen(false);
  } else if (event.key === 'Tab') {
    const items = [...root.querySelectorAll('button:not([hidden]):not([tabindex="-1"])')].filter((el) => el.offsetParent);
    const first = items[0];
    const last = items.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  } else if (event.target.closest('.mb-sort')) {
    const buttons = [...root.querySelectorAll('.mb-sort-btn')];
    const at = buttons.indexOf(event.target);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step || at < 0) return;
    event.preventDefault();
    const next = buttons[(at + step + buttons.length) % buttons.length];
    next.focus();
    setSort(next.dataset.sort);
  } else if (event.target.closest('.module-browser-grid') && moveFocus(event)) {
    event.preventDefault();
  }
}

// Runs once from main.js
export function setupModuleBrowser() {
  root = document.getElementById('module-browser');
  if (!root) return;
  grid = root.querySelector('.module-browser-grid');
  readView();

  root.querySelector('.mb-sort').innerHTML = SORTS.map(
    (s) => `<button class="mb-sort-btn" type="button" role="radio" data-sort="${s.id}" aria-checked="false">${s.label}</button>`,
  ).join('');
  root.querySelector('.mb-filters').insertAdjacentHTML(
    'afterbegin',
    FEATURES.map(
      (f) => `<button class="mb-chip mb-chip-${f.id}" type="button" data-feature="${f.id}" aria-pressed="false">${featureIcon(f.id)}${f.label}</button>`,
    ).join(''),
  );
  root.querySelectorAll('.mb-sort-btn').forEach((btn) => btn.addEventListener('click', () => setSort(btn.dataset.sort)));
  root.querySelectorAll('.mb-chip').forEach((chip) => chip.addEventListener('click', () => toggleFilter(chip.dataset.feature)));
  root.querySelector('.mb-clear').addEventListener('click', () => {
    view.filters = [];
    saveView();
    playUiClickSound('toggle', false);
    arrange();
    root.querySelector('.mb-chip')?.focus();
  });
  const close = () => {
    triggerHaptic(5);
    setModuleBrowserOpen(false);
  };
  root.querySelector('.module-browser-close').addEventListener('click', close);
  root.querySelector('.module-browser-backdrop').addEventListener('click', close);
  root.addEventListener('keydown', onKeydown);
}
