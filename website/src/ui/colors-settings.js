// Settings > Colors: keycap, knob and knob indicator colours for each module.
// A module picker (the one on screen when Settings opens), a sketch of it in
// the chosen colours, and a row of filament swatches per part it has.
import { playUiClickSound } from '../audio/ui.js';
import { BAMBU_PLA_MATTE_COLORS, customFilamentColors, getColorByName } from '../colors/filaments.js';
import { controlPartsFor } from '../colors/control-colors.js';
import {
  controlColorsChanged,
  controlColorsFor,
  controlColorsSnapshot,
  resetControlColors,
  restoreControlColors,
  setControlColor,
  useControlColorsEverywhere,
} from '../colors/control-materials.js';
import { escapeHtml, triggerHaptic } from '../core/util.js';
import { currentModelIndex } from '../models/carousel.js';
import { MODELS } from '../models/manifest.js';
import { describeCounts, featureCounts } from '../models/module-features.js';
import { state } from '../state.js';
import { layoutSketch } from './module-browser.js';

let root = null;
let selected = 0;
let undo = null;
let undoTimer = 0;

const CHEVRON = {
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>',
};

const model = () => MODELS[selected];

function swatchesHtml(part, current) {
  return BAMBU_PLA_MATTE_COLORS.map((color) => {
    const on = color.name === current;
    const label = color.name === part.default ? `${color.name} (default)` : color.name;
    return `<button class="cc-swatch${color.dark ? ' is-dark' : ''}" type="button" role="radio"
      aria-checked="${on}" tabindex="${on ? 0 : -1}" data-part="${part.id}" data-color="${escapeHtml(color.name)}"
      aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}" style="--swatch:${color.hex}"></button>`;
  }).join('');
}

function partHtml(part, colors, entry) {
  const owl = part.id === 'keycaps' && entry.custom && state.owlKeycaps;
  return `
    <div class="settings-group cc-part" data-part="${part.id}">
      <div class="settings-group-header">
        <h4 class="settings-group-title" id="cc-title-${part.id}">${escapeHtml(part.label)}</h4>
        <span class="cc-current">${escapeHtml(colors[part.id])}</span>
      </div>
      ${owl ? '<p class="cc-note">Owl keycaps keep their printed colors. Turn off Owl keycaps in Layout Studio to see these.</p>' : ''}
      <div class="cc-swatches" role="radiogroup" aria-labelledby="cc-title-${part.id}">${swatchesHtml(part, colors[part.id])}</div>
    </div>`;
}

function previewStyle(colors) {
  const plate = getColorByName(customFilamentColors[selected]?.faceplate).hex;
  return [
    `--cc-plate:${plate}`,
    `--cc-keycaps:${getColorByName(colors.keycaps).hex}`,
    `--cc-knobs:${getColorByName(colors.knobs).hex}`,
    `--cc-indicators:${getColorByName(colors.indicators).hex}`,
  ].join(';');
}

function render() {
  if (!root) return;
  selected = Math.min(selected, MODELS.length - 1);
  const entry = model();
  if (!entry) return;
  const counts = featureCounts(entry);
  const parts = controlPartsFor(counts);
  const colors = controlColorsFor(entry.id);
  const focusedPart = root.contains(document.activeElement) ? document.activeElement.dataset.part : null;
  const sketch = entry.rows ? layoutSketch(entry.rows) : '<span class="module-sketch module-sketch-missing" aria-hidden="true"></span>';
  const options = MODELS.map((m, i) => `<option value="${i}"${i === selected ? ' selected' : ''}>${escapeHtml(m.name)}${m.custom ? ' (yours)' : ''}</option>`).join('');

  root.innerHTML = `
    <div class="cc-head">
      <div class="cc-preview" style="${previewStyle(colors)}">${sketch}</div>
      <div class="cc-module">
        <label class="cc-label" for="cc-module">Module</label>
        <div class="cc-picker">
          <button class="cc-step" type="button" data-step="-1" aria-label="Previous module">${CHEVRON.prev}</button>
          <select id="cc-module" class="cc-select">${options}</select>
          <button class="cc-step" type="button" data-step="1" aria-label="Next module">${CHEVRON.next}</button>
        </div>
        <p class="cc-counts">${escapeHtml(describeCounts(counts))}</p>
        <div class="cc-actions">
          <button class="cc-action" type="button" data-action="reset"${controlColorsChanged(entry.id) ? '' : ' disabled'}>Reset to default</button>
          <button class="cc-action" type="button" data-action="all">Use on every module</button>
        </div>
        <p class="cc-status" role="status">${undo ? `${escapeHtml(undo.message)} <button class="cc-undo" type="button">Undo</button>` : ''}</p>
      </div>
    </div>
    ${parts.length ? parts.map((part) => partHtml(part, colors, entry)).join('') : '<p class="cc-note">This module has no keys, knobs or faders yet.</p>'}`;

  if (focusedPart) root.querySelector(`.cc-swatch[data-part="${focusedPart}"][aria-checked="true"]`)?.focus({ preventScroll: true });
}

function select(index, focus = null) {
  selected = (index + MODELS.length) % MODELS.length;
  render();
  if (focus) root.querySelector(focus)?.focus({ preventScroll: true });
}

function setStatus(message, snapshot) {
  clearTimeout(undoTimer);
  undo = message ? { message, snapshot } : null;
  if (undo) undoTimer = setTimeout(() => { undo = null; render(); }, 8000);
}

function onClick(event) {
  const swatch = event.target.closest('.cc-swatch');
  if (swatch) {
    if (swatch.getAttribute('aria-checked') === 'true') return;
    triggerHaptic(5);
    playUiClickSound('toggle', true);
    setControlColor(model().id, swatch.dataset.part, swatch.dataset.color);
    return;
  }
  const step = event.target.closest('.cc-step');
  if (step) {
    triggerHaptic(4);
    playUiClickSound('toggle', true);
    select(selected + Number(step.dataset.step), `.cc-step[data-step="${step.dataset.step}"]`);
    return;
  }
  const action = event.target.closest('.cc-action');
  if (action) {
    triggerHaptic(5);
    playUiClickSound('toggle', true);
    const snapshot = controlColorsSnapshot();
    if (action.dataset.action === 'reset') {
      setStatus(`${model().name} is back to the default colors.`, snapshot);
      resetControlColors(model().id);
      root.querySelector('.cc-action[data-action="all"]')?.focus({ preventScroll: true });
    } else {
      setStatus(`Every module now wears ${model().name}'s colors.`, snapshot);
      useControlColorsEverywhere(model().id, MODELS.map((m) => m.id));
    }
    return;
  }
  if (event.target.closest('.cc-undo')) {
    triggerHaptic(5);
    playUiClickSound('toggle', false);
    const { snapshot } = undo;
    setStatus(null);
    restoreControlColors(snapshot, MODELS.map((m) => m.id));
    root.querySelector('.cc-action[data-action="all"]')?.focus({ preventScroll: true });
  }
}

// Arrow keys move along a row of swatches and choose, like radio buttons
function onKeydown(event) {
  const swatch = event.target.closest('.cc-swatch');
  if (!swatch) return;
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  const all = [...swatch.parentElement.children];
  let index = all.indexOf(swatch);
  if (step) index = (index + step + all.length) % all.length;
  else if (event.key === 'Home') index = 0;
  else if (event.key === 'End') index = all.length - 1;
  else return;
  event.preventDefault();
  event.stopPropagation();
  const next = all[index];
  setControlColor(model().id, next.dataset.part, next.dataset.color);
  playUiClickSound('toggle', true);
}

// Settings opened: show the module on screen, with today's module list
function refreshColorsSettings() {
  selected = currentModelIndex;
  setStatus(null);
  render();
}

export function setupColorsSettings() {
  root = document.getElementById('control-colors');
  if (!root) return;
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKeydown);
  root.addEventListener('change', (event) => {
    if (event.target.id !== 'cc-module') return;
    playUiClickSound('toggle', true);
    select(Number(event.target.value), '#cc-module');
  });
  window.addEventListener('macropad:settings-open', refreshColorsSettings);
  window.addEventListener('macropad:control-colors-change', render);
  window.addEventListener('macropad:setting-change', (event) => {
    if (event.detail === 'owlKeycaps') render();
  });
  render();
}
