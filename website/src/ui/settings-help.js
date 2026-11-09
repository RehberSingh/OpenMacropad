// Settings help stays available independently of model Debug mode.
import { settingsEl } from '../core/dom.js';
const entries = [];
const OPEN_DELAY = 180;
const CLOSE_DELAY = 180;
const FADE_TIME = 160;
let active = null;
let pending = null;
let openTimer = null;
let closeTimer = null;
let showFrame = null;

function cancelPending() {
  clearTimeout(openTimer);
  pending = null;
}
function closeActive() {
  clearTimeout(closeTimer);
  cancelAnimationFrame(showFrame);
  if (!active) return;
  const entry = active;
  active = null;
  entry.pinned = false;
  entry.trigger.setAttribute('aria-expanded', 'false');
  entry.tooltip.classList.remove('is-visible');
  entry.finishTimer = setTimeout(() => { entry.tooltip.hidden = true; }, FADE_TIME);
}
export function hideSettingsHelp() {
  cancelPending();
  closeActive();
  for (const entry of entries) {
    clearTimeout(entry.finishTimer);
    entry.tooltip.hidden = true;
    entry.overTrigger = entry.overTip = entry.pinned = false;
  }
}
function keepOpen(entry) {
  return entry.pinned || entry.overTrigger || entry.overTip
    || (document.activeElement === entry.trigger && entry.trigger.matches(':focus-visible'));
}
function leave(entry) {
  if (pending === entry) cancelPending();
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => {
    if (active === entry && !keepOpen(entry)) closeActive();
  }, CLOSE_DELAY);
}
function open(entry) {
  cancelPending();
  clearTimeout(closeTimer);
  clearTimeout(entry.finishTimer);
  if (active === entry) return;
  closeActive();
  active = entry;
  const { trigger, tooltip, input } = entry;
  const anchor = trigger.getBoundingClientRect();
  const inputRect = input.getBoundingClientRect();
  const margin = 16;
  tooltip.hidden = false;
  tooltip.style.maxWidth = `${Math.min(280, Math.max(120, inputRect.left - 28), innerWidth - 32)}px`;
  const size = tooltip.getBoundingClientRect();
  const left = Math.max(margin, Math.min(anchor.left + anchor.width / 2 - size.width / 2, inputRect.left - size.width - 12, innerWidth - size.width - margin));
  const below = anchor.bottom + 10;
  const above = below + size.height > innerHeight - margin;
  const top = Math.max(margin, Math.min(above ? anchor.top - size.height - 10 : below, innerHeight - size.height - margin));
  tooltip.dataset.placement = above ? 'above' : 'below';
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
  trigger.setAttribute('aria-expanded', 'true');
  // Measure and place while invisible, then animate only opacity/transform.
  showFrame = requestAnimationFrame(() => {
    if (active === entry) tooltip.classList.add('is-visible');
  });
}

// Adds the info icon and tooltip for one switch that has data-help
export function attachSettingsHelp(input) {
  if (!input.dataset.help) return;
  const label = settingsEl.querySelector(`label[for="${input.id}"]`);
  const tooltip = document.createElement('span');
  tooltip.className = 'settings-help-tooltip';
  tooltip.id = `${input.id}-help`;
  tooltip.setAttribute('role', 'tooltip');
  tooltip.textContent = input.dataset.help;
  tooltip.hidden = true;
  settingsEl.append(tooltip);
  input.setAttribute('aria-describedby', tooltip.id);
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'settings-help-trigger';
  trigger.id = `${input.id}-help-trigger`;
  trigger.setAttribute('aria-label', `About ${label.textContent.trim()}`);
  trigger.setAttribute('aria-describedby', tooltip.id);
  trigger.setAttribute('aria-controls', tooltip.id);
  trigger.setAttribute('aria-expanded', 'false');
  trigger.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.25"/><path d="M10 9v5"/><circle cx="10" cy="6" r=".7" fill="currentColor" stroke="none"/></svg>';
  label.after(trigger);
  const entry = { input, tooltip, trigger, overTrigger: false, overTip: false, pinned: false, finishTimer: null };
  entries.push(entry);
  trigger.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch') return;
    entry.overTrigger = true;
    clearTimeout(closeTimer);
    cancelPending();
    if (active === entry) return;
    pending = entry;
    openTimer = setTimeout(() => open(entry), OPEN_DELAY);
  });
  trigger.addEventListener('pointerleave', () => { entry.overTrigger = false; leave(entry); });
  trigger.addEventListener('focus', () => {
    requestAnimationFrame(() => {
      if (document.activeElement === trigger && settingsEl.classList.contains('open')) open(entry);
    });
  });
  trigger.addEventListener('blur', () => { entry.pinned = false; leave(entry); });
  trigger.addEventListener('click', (event) => {
    if (event.detail !== 0 && active === entry && entry.pinned) { closeActive(); return; }
    open(entry);
    entry.pinned = event.detail !== 0;
  });
  tooltip.addEventListener('pointerenter', () => { entry.overTip = true; clearTimeout(closeTimer); });
  tooltip.addEventListener('pointerleave', () => { entry.overTip = false; leave(entry); });
}

export function setupSettingsHelp() {
  settingsEl.querySelectorAll('.settings-switch[data-help]').forEach(attachSettingsHelp);
  settingsEl.addEventListener('pointerdown', (event) => {
    if (active && !active.trigger.contains(event.target) && !active.tooltip.contains(event.target)) hideSettingsHelp();
  });
  settingsEl.addEventListener('scroll', hideSettingsHelp, true);
  settingsEl.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const dismissOnlyHelp = active && keepOpen(active);
    hideSettingsHelp();
    if (dismissOnlyHelp) { event.preventDefault(); event.stopImmediatePropagation(); }
  });
  window.addEventListener('resize', hideSettingsHelp);
}
