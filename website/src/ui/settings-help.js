// Settings help stays available independently of model Debug mode.
import { settingsEl } from '../core/dom.js';
let active = null;
let hideTimer = null;
let overTooltip = false;

export function hideSettingsHelp() {
  clearTimeout(hideTimer);
  if (active) active.tooltip.hidden = true;
  active = null;
  overTooltip = false;
}
function dismissAfterLeave() {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (!overTooltip && !active?.input.matches(':focus-visible')) hideSettingsHelp();
  }, 120);
}
function showHelp(input, tooltip) {
  clearTimeout(hideTimer);
  if (active?.input !== input) hideSettingsHelp();
  active = { input, tooltip };
  tooltip.hidden = false;
  const anchor = input.closest('.settings-row').getBoundingClientRect();
  const inputRect = input.getBoundingClientRect();
  tooltip.style.maxWidth = `${Math.min(280, Math.max(120, inputRect.left - 28), innerWidth - 32)}px`;
  const size = tooltip.getBoundingClientRect();
  const margin = 16;
  const left = Math.max(margin, Math.min(inputRect.left - size.width - 12, innerWidth - size.width - margin));
  const below = anchor.bottom + 8;
  const top = Math.max(margin, Math.min(
    below + size.height <= innerHeight - margin ? below : anchor.top - size.height - 8,
    innerHeight - size.height - margin,
  ));
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

export function setupSettingsHelp() {
  settingsEl.querySelectorAll('.settings-switch[data-help]').forEach((input) => {
    const tooltip = document.createElement('span');
    tooltip.className = 'settings-help-tooltip';
    tooltip.id = `${input.id}-help`;
    tooltip.setAttribute('role', 'tooltip');
    tooltip.textContent = input.dataset.help;
    tooltip.hidden = true;
    settingsEl.append(tooltip);
    input.setAttribute('aria-describedby', tooltip.id);
    const row = input.closest('.settings-row');
    row.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'touch') showHelp(input, tooltip);
    });
    row.addEventListener('pointerleave', dismissAfterLeave);
    input.addEventListener('focus', () => {
      showHelp(input, tooltip);
      requestAnimationFrame(() => {
        if (document.activeElement === input && settingsEl.classList.contains('open')) showHelp(input, tooltip);
      });
    });
    input.addEventListener('blur', dismissAfterLeave);
    tooltip.addEventListener('pointerenter', () => { overTooltip = true; clearTimeout(hideTimer); });
    tooltip.addEventListener('pointerleave', () => { overTooltip = false; dismissAfterLeave(); });
  });
  settingsEl.addEventListener('scroll', hideSettingsHelp, true);
  settingsEl.addEventListener('keydown', (event) => { if (event.key === 'Escape') hideSettingsHelp(); });
  window.addEventListener('resize', hideSettingsHelp);
}
