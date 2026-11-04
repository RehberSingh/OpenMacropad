// Phone colour dropdown.
import { playUiClickSound } from '../audio/ui.js';
import { closeAllColorArcs, updateColorPickerUI } from './arc-picker.js';
import { BAMBU_PLA_MATTE_COLORS, applyFilamentColor } from './filaments.js';
import { colorDropdownEl, colorToggleBtn } from '../core/dom.js';
import { triggerHaptic } from '../core/util.js';

// ---------------------------------------------------------------------------
// Phone color dropdown
// ---------------------------------------------------------------------------
// On narrow screens the arcs would sit on top of the model, so a palette
// button in the toolbar opens a dropdown with one field per part instead.
// Each field expands to its swatch grid; picking a swatch applies it and
// folds the field back up.

const COLOR_DROPDOWN_QUERY = window.matchMedia('(max-width: 699px)');
export let colorDropdownOpen = false;

export const colorFields = Array.from(colorDropdownEl?.querySelectorAll('.color-field') || []).map((el) => {
  const part = el.dataset.part;
  const toggle = el.querySelector('.color-field-toggle');
  const grid = el.querySelector('.color-field-grid');
  const swatches = BAMBU_PLA_MATTE_COLORS.map((color) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'color-field-swatch';
    btn.dataset.color = color.name;
    btn.style.setProperty('--swatch', color.hex);
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-label', color.name);
    btn.title = color.name;
    btn.tabIndex = -1;
    grid?.appendChild(btn);
    return btn;
  });
  return {
    el,
    part,
    toggle,
    swatches,
    dot: el.querySelector('.color-field-dot'),
    name: el.querySelector('.color-field-name'),
  };
});

function setColorFieldOpen(field, open) {
  field.el.classList.toggle('open', open);
  field.toggle?.setAttribute('aria-expanded', open ? 'true' : 'false');
  // Collapsed grids stay out of the tab order.
  field.swatches.forEach((btn) => {
    btn.tabIndex = open ? 0 : -1;
  });
}

export function setColorDropdownOpen(open) {
  if (!colorDropdownEl || colorDropdownOpen === open) return;
  colorDropdownOpen = open;
  colorDropdownEl.classList.toggle('open', open);
  colorDropdownEl.setAttribute('aria-hidden', open ? 'false' : 'true');
  if (colorToggleBtn) {
    colorToggleBtn.classList.toggle('active', open);
    colorToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  if (open) {
    updateColorPickerUI();
  } else {
    colorFields.forEach((field) => setColorFieldOpen(field, false));
    if (colorDropdownEl.contains(document.activeElement)) {
      colorToggleBtn?.focus({ preventScroll: true });
    }
  }
}

// Runs once from main.js, in the original load order
export function setupDropdown() {
  colorToggleBtn?.addEventListener('click', () => {
    triggerHaptic(5);
    playUiClickSound('drawer', !colorDropdownOpen);
    setColorDropdownOpen(!colorDropdownOpen);
  });

  colorFields.forEach((field) => {
    field.toggle?.addEventListener('click', () => {
      const open = !field.el.classList.contains('open');
      triggerHaptic(4);
      playUiClickSound('toggle', open);
      colorFields.forEach((other) => setColorFieldOpen(other, other === field && open));
    });

    field.swatches.forEach((btn) => {
      btn.addEventListener('click', () => {
        triggerHaptic(5);
        playUiClickSound('toggle', true);
        applyFilamentColor(field.part, btn.dataset.color, true);
        setColorFieldOpen(field, false);
        field.toggle?.focus({ preventScroll: true });
      });
    });
  });

  // Tapping anywhere outside the dropdown (including the model) dismisses it.
  // Registered on window in the capture phase ahead of the model's pointer
  // handler, which stops propagation when a tap lands on a control.
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (!colorDropdownOpen) return;
      if (colorDropdownEl.contains(event.target) || colorToggleBtn?.contains(event.target)) return;
      setColorDropdownOpen(false);
    },
    true,
  );

  // Switching between the phone and desktop layouts closes whichever picker
  // was open, since the other one replaces it.
  COLOR_DROPDOWN_QUERY.addEventListener('change', () => {
    closeAllColorArcs();
    setColorDropdownOpen(false);
  });
}
