// Module dots, info pane tabs and the hidden model selector.
import { state } from '../state.js';
import { modelSelector } from '../core/dom.js';
import { escapeHtml, triggerHaptic } from '../core/util.js';
import { currentModelIndex, loadModel } from '../models/carousel.js';
import { MODELS, MODULE_INFO_DATA } from '../models/manifest.js';
import { showError } from './loading.js';
import { openStudio } from '../studio/index.js';

export let moduleDotBtns = [];
export let infoTabBtns = [];

export function renderModuleDots() {
  const container = document.getElementById('module-dots');
  if (!container) return;
  container.innerHTML = MODELS.map((m, idx) => `
    <button class="module-dot ${m.custom ? 'custom' : ''} ${idx === currentModelIndex ? 'active' : ''}" type="button" data-index="${idx}" aria-label="${escapeHtml(m.name)}" aria-pressed="${idx === currentModelIndex ? 'true' : 'false'}" tabindex="${idx === currentModelIndex ? '0' : '-1'}"></button>
  `).join('');
  moduleDotBtns = Array.from(container.querySelectorAll('.module-dot'));
  // After the modules: build one of your own in the Layout Studio
  const add = document.createElement('button');
  add.className = 'module-dot-add';
  add.type = 'button';
  add.setAttribute('aria-label', 'Build your own module');
  add.title = 'Build your own module (B)';
  add.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v12M6 12h12" /></svg>';
  add.addEventListener('click', () => {
    triggerHaptic(5);
    openStudio();
  });
  container.append(add);
  moduleDotBtns.forEach((btn, idx) => {
    btn.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step && event.key !== 'Home' && event.key !== 'End') return;
      event.preventDefault();
      event.stopPropagation();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? moduleDotBtns.length - 1
        : (idx + step + moduleDotBtns.length) % moduleDotBtns.length;
      moduleDotBtns[next].focus();
      moduleDotBtns[next].click();
    });
    btn.addEventListener('click', () => {
      const model = MODELS[idx];
      if (!model || idx === currentModelIndex) return;
      const dir = idx > currentModelIndex ? 1 : -1;
      loadModel(model.id, dir).catch((error) => showError(error));
    });
  });
}

export function renderInfoTabBtns() {
  const container = document.querySelector('.info-pane-tabs');
  if (!container) return;
  container.innerHTML = MODULE_INFO_DATA.map((info, idx) => `
    <button class="info-tab-btn ${idx === currentModelIndex ? 'active' : ''}" type="button" data-index="${idx}" role="tab" aria-selected="${idx === currentModelIndex ? 'true' : 'false'}">${escapeHtml(info.name || 'Module ' + (idx + 1))}</button>
  `).join('');
  infoTabBtns = Array.from(container.querySelectorAll('.info-tab-btn'));
  infoTabBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      triggerHaptic(5);
      const model = MODELS[idx];
      if (!model || idx === currentModelIndex) return;
      const dir = idx > currentModelIndex ? 1 : -1;
      loadModel(model.id, dir).catch((error) => showError(error));
    });
  });
}

export function renderModelSelector() {
  if (!modelSelector) return;
  modelSelector.innerHTML = '';
  MODELS.forEach((model) => {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = `${model.name} — ${model.detail}`;
    modelSelector.appendChild(option);
  });
  if (MODELS[currentModelIndex]) {
    modelSelector.value = MODELS[currentModelIndex].id;
  }
}

export function updateModelAvailability() {
  moduleDotBtns.forEach((btn, index) => {
    const status = state.modelLoadStatus.get(MODELS[index].id) || 'pending';
    btn.dataset.loadStatus = status;
    btn.setAttribute('aria-busy', status === 'loading' ? 'true' : 'false');
    btn.title = status === 'failed' ? `${MODELS[index].name}: unavailable, select to retry` : `${MODELS[index].name}${status === 'loading' ? ': loading' : ''}`;
  });
}
