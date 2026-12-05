// Desktop arc colour picker.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { playUiClickSound } from '../audio/ui.js';
import { colorFields, setColorDropdownOpen } from './dropdown.js';
import {
  BAMBU_PLA_MATTE_COLORS,
  DEFAULT_FILAMENT_COLORS,
  applyFilamentColor,
  applyRecordFilamentColor,
  customFilamentColors,
  getColorByName,
} from './filaments.js';
import { colorArcEls, colorTriggerBtns } from '../core/dom.js';
import { DEG2RAD, triggerHaptic } from '../core/util.js';
import { currentModelId, currentModelIndex, loadedModels } from '../models/carousel.js';
import { activeThemePartColor } from '../themes/palette.js';

// ---------------------------------------------------------------------------
// Arc color picker
// ---------------------------------------------------------------------------
// Each side has a trigger button (base case on the left, faceplate on the
// right). Clicking it fans a flat, screen-space arc of swatches up and down
// out from under the button, which turns into the X that folds them back in.
// The swatches travel along the arc itself rather than cutting straight
// across. Hovering a swatch previews it on the model and clicking commits it.

const ARC_PART_LABELS = { baseCase: 'Base', faceplate: 'Faceplate' };
const ARC_PREFERRED_RADIUS = 440;
const ARC_MAX_PITCH = 38;
const ARC_MIN_PITCH = 24;
const ARC_SWATCH_GAP = 8;
const ARC_MIN_SWATCH_SIZE = 20;
const ARC_SCREEN_PAD = 16;
// Clearance for the top controls and the bottom module navigation.
const ARC_TOP_RESERVE = 72;
const ARC_BOTTOM_RESERVE = 100;
// Keep the arc from curling past this angle so the ends never hook back.
const ARC_MAX_ANGLE = 80 * DEG2RAD;
const ARC_OPEN_DURATION = 0.34;
const ARC_CLOSE_DURATION = 0.22;

export const colorArcs = colorArcEls.map((el) => {
  const part = el.dataset.part;
  const side = el.dataset.side === 'right' ? 'right' : 'left';
  const trigger = colorTriggerBtns.find((btn) => btn.dataset.part === part) || null;

  const swatches = BAMBU_PLA_MATTE_COLORS.map((color) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'arc-item arc-swatch';
    btn.dataset.color = color.name;
    btn.style.setProperty('--swatch', color.hex);
    btn.setAttribute('aria-label', `${ARC_PART_LABELS[part]}: ${color.name}`);
    const dot = document.createElement('span');
    dot.className = 'arc-dot';
    dot.setAttribute('aria-hidden', 'true');
    btn.appendChild(dot);
    el.appendChild(btn);
    return btn;
  });

  const label = document.createElement('div');
  label.className = 'arc-label';
  label.setAttribute('aria-hidden', 'true');
  el.appendChild(label);

  return {
    el,
    part,
    side,
    trigger,
    swatches,
    label,
    isOpen: false,
    isPreviewing: false,
    revertTimer: null,
    layout: null,
    // 0 = folded under the button, 1 = fully fanned out along the arc.
    motion: { progress: 0 },
    tween: null,
  };
});

function getCommittedColorName(part) {
  const colors = customFilamentColors[currentModelIndex] || DEFAULT_FILAMENT_COLORS;
  return colors[part];
}

function computeArcLayout(arc) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const swatchEl = arc.trigger?.querySelector('.color-trigger-swatch');
  const rect = swatchEl?.getBoundingClientRect();
  const bx = rect ? rect.left + rect.width / 2 : arc.side === 'left' ? 48 : w - 48;
  const by = rect ? rect.top + rect.height / 2 : h / 2;
  const buttonRadius = rect ? rect.width / 2 : 21;
  const dir = arc.side === 'left' ? 1 : -1;

  // The arc is a circle segment whose midpoint is the button; it bows away
  // from the screen center, so its ends curve inward by `bulge`.
  const halfCount = Math.ceil(arc.swatches.length / 2);
  const availHalfHeight = Math.max(80, Math.min(by - ARC_TOP_RESERVE, h - ARC_BOTTOM_RESERVE - by));
  const maxBulge = Math.max(40, dir * (w / 2 - bx) - 12);

  let chosen = null;
  for (let pitch = ARC_MAX_PITCH; pitch >= ARC_MIN_PITCH && !chosen; pitch--) {
    const size = Math.max(ARC_MIN_SWATCH_SIZE, pitch - ARC_SWATCH_GAP);
    const firstOffset = buttonRadius + ARC_SWATCH_GAP + size / 2;
    const reach = firstOffset + (halfCount - 1) * pitch;
    let best = null;
    for (let radius = 220; radius <= 4000; radius += 10) {
      const angle = reach / radius;
      if (angle > ARC_MAX_ANGLE) continue;
      const height = radius * Math.sin(angle);
      const bulge = radius * (1 - Math.cos(angle));
      if (height > availHalfHeight || bulge > maxBulge) continue;
      if (!best || Math.abs(radius - ARC_PREFERRED_RADIUS) < Math.abs(best - ARC_PREFERRED_RADIUS)) {
        best = radius;
      }
    }
    if (best) chosen = { pitch, size, firstOffset, radius: best };
  }
  if (!chosen) return null;

  const { pitch, size, firstOffset, radius } = chosen;
  const pointAt = (s) => {
    const angle = s / radius;
    return {
      x: bx + dir * radius * (1 - Math.cos(angle)),
      y: by + radius * Math.sin(angle),
    };
  };

  // Colors run top to bottom: the first half above the button, the rest below.
  const aboveCount = Math.floor(arc.swatches.length / 2);
  const offsets = arc.swatches.map((_, i) =>
    i < aboveCount
      ? -(firstOffset + (aboveCount - 1 - i) * pitch)
      : firstOffset + (i - aboveCount) * pitch,
  );
  return {
    offsets,
    positions: offsets.map(pointAt),
    pointAt,
    size,
    buttonRadius,
    center: { x: bx + dir * radius, y: by },
  };
}

// Places every swatch for the current fan-out progress. Each one slides along
// the circle to its slot (travel distance proportional to its offset), so the
// whole palette unrolls from the button as one piece; swatches fade and grow
// in as they clear the button's edge.
function renderArc(arc) {
  const layout = arc.layout;
  if (!layout) return;
  const P = arc.motion.progress;
  const { size, buttonRadius } = layout;
  const aboveCount = Math.floor(arc.swatches.length / 2);
  const maxStep = Math.max(aboveCount, arc.swatches.length - aboveCount) - 1;
  const staggerWindow = arc.isOpen ? 0.22 : 0.16;
  const itemSpan = 1 - staggerWindow;

  arc.swatches.forEach((item, i) => {
    const step = i < aboveCount ? aboveCount - 1 - i : i - aboveCount;
    const normDist = maxStep > 0 ? step / maxStep : 0;
    const start = normDist * staggerWindow;
    const p = THREE.MathUtils.clamp((P - start) / itemSpan, 0, 1);

    const travel = layout.offsets[i] * p;
    const pos = layout.pointAt(travel);
    const emerged = Math.min(
      1,
      Math.max(0, (Math.abs(travel) - buttonRadius + size * 0.3) / (size * 0.9)),
    );
    const scale = 0.55 + 0.45 * emerged;
    item.style.transform = `translate3d(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px, 0) scale(${scale.toFixed(3)})`;
    item.style.opacity = (emerged * p).toFixed(3);
  });
}

function applyArcLayout(arc, layout) {
  arc.layout = layout;
  arc.el.style.setProperty('--arc-size', `${layout.size}px`);
  renderArc(arc);
}

function relayoutOpenArcs() {
  document.body.classList.remove('compact-colors');
  const layouts = colorArcs.map(computeArcLayout);
  const compact = window.innerWidth >= 700 && layouts.some((layout) => !layout);
  document.body.classList.toggle('compact-colors', compact);
  colorArcs.forEach((arc, i) => {
    if (compact || !layouts[i]) setColorArcOpen(arc, false);
    else if (arc.isOpen || arc.tween) applyArcLayout(arc, layouts[i]);
  });
}

function animateArc(arc, open) {
  arc.tween?.kill();
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  arc.el.classList.add('animating');
  // Keep the trigger's caption hidden until the swatches are tucked away.
  arc.trigger?.classList.toggle('closing', !open);
  arc.tween = gsap.to(arc.motion, {
    progress: open ? 1 : 0,
    duration: reduceMotion ? 0 : open ? ARC_OPEN_DURATION : ARC_CLOSE_DURATION,
    ease: open ? 'power3.out' : 'power2.inOut',
    onUpdate: () => renderArc(arc),
    onComplete: () => {
      arc.tween = null;
      arc.el.classList.remove('animating');
      arc.trigger?.classList.remove('closing');
    },
  });

  // Tactile mechanical recoil on the trigger button
  const triggerSwatch = arc.trigger?.querySelector('.color-trigger-swatch');
  if (triggerSwatch && !reduceMotion) {
    gsap.fromTo(
      triggerSwatch,
      { scale: 0.88 },
      { scale: 1, duration: 0.3, ease: 'back.out(1.2)', clearProps: 'transform', overwrite: true },
    );
  }
}

function themedTitle(label) {
  return `Colours come from the ${label} theme. Turn it off in Settings > Appearance to pick your own.`;
}

export function updateColorPickerUI() {
  colorArcs.forEach((arc) => {
    const themed = activeThemePartColor(currentModelId, arc.part);
    if (themed && arc.isOpen) setColorArcOpen(arc, false);
    const committed = themed || getColorByName(getCommittedColorName(arc.part));
    if (arc.trigger) {
      arc.trigger.disabled = Boolean(themed);
      arc.trigger.classList.toggle('themed', Boolean(themed));
      arc.trigger
        .querySelector('.color-trigger-swatch')
        ?.style.setProperty('--swatch', committed.hex);
      const partName = ARC_PART_LABELS[arc.part].toLowerCase();
      const text = arc.isOpen
        ? `Close ${partName} colors`
        : `Choose ${partName} color (current: ${committed.name})`;
      arc.trigger.title = arc.isOpen ? 'Close (Esc)' : `${ARC_PART_LABELS[arc.part]} color: ${committed.name}`;
      arc.trigger.setAttribute('aria-label', text);
      if (themed) {
        arc.trigger.title = themedTitle(themed.themeLabel);
        arc.trigger.setAttribute('aria-label', `${ARC_PART_LABELS[arc.part]} color: ${themed.name}, from the ${themed.themeLabel} theme`);
      }
    }
    arc.swatches.forEach((btn) => {
      const isSelected = btn.dataset.color === committed.name;
      btn.classList.toggle('selected', isSelected);
      btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    });
  });

  colorFields.forEach((field) => {
    const themed = activeThemePartColor(currentModelId, field.part);
    const committed = themed || getColorByName(getCommittedColorName(field.part));
    field.dot?.style.setProperty('--swatch', committed.hex);
    if (field.name) field.name.textContent = committed.name;
    if (field.toggle) {
      field.toggle.disabled = Boolean(themed);
      field.toggle.title = themed ? themedTitle(themed.themeLabel) : '';
      if (themed) field.el.classList.remove('open');
    }
    field.swatches.forEach((btn) => {
      const isSelected = btn.dataset.color === committed.name;
      btn.classList.toggle('selected', isSelected);
      btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
    });
  });
}

function showArcLabel(arc, btn) {
  if (!arc.layout) return;
  const pos = arc.layout.positions[arc.swatches.indexOf(btn)];
  if (!pos) return;
  arc.label.innerHTML = '';
  const tag = document.createElement('small');
  tag.textContent = ARC_PART_LABELS[arc.part];
  arc.label.append(tag, document.createTextNode(btn.dataset.color));

  // Push the label outward from the arc's circle center so it never sits on
  // the neighbouring swatches, then keep it on screen.
  const labelW = arc.label.offsetWidth;
  const labelH = arc.label.offsetHeight;
  const dx = pos.x - arc.layout.center.x;
  const dy = pos.y - arc.layout.center.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = dx / len;
  const ny = dy / len;
  const reach = arc.layout.size * 0.64 + 10 + Math.abs(nx) * (labelW / 2) + Math.abs(ny) * (labelH / 2);
  const x = Math.min(window.innerWidth - labelW - 8, Math.max(8, pos.x + nx * reach - labelW / 2));
  const y = Math.min(window.innerHeight - labelH - 8, Math.max(8, pos.y + ny * reach - labelH / 2));
  arc.label.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  arc.label.classList.add('visible');
}

function previewArcColor(arc, colorName) {
  clearTimeout(arc.revertTimer);
  const record = loadedModels.get(currentModelId);
  if (!record) return;
  arc.previewRecord = record;
  arc.previewColor = getCommittedColorName(arc.part);
  arc.isPreviewing = true;
  applyRecordFilamentColor(record, arc.part, getColorByName(colorName), true, 0.09, 'power1.out');
}

export function revertArcPreview(arc, animate = true) {
  clearTimeout(arc.revertTimer);
  arc.label.classList.remove('visible');
  if (!arc.isPreviewing) return;
  arc.isPreviewing = false;
  const record = arc.previewRecord;
  arc.previewRecord = null;
  if (!record) return;
  applyRecordFilamentColor(
    record,
    arc.part,
    getColorByName(arc.previewColor),
    animate,
    0.16,
    'power2.out',
  );
}

export function setColorArcOpen(arc, open) {
  if (!arc || arc.isOpen === open) return;
  arc.isOpen = open;

  if (open) {
    const layout = computeArcLayout(arc);
    if (!layout) {
      arc.isOpen = false;
      document.body.classList.add('compact-colors');
      setColorDropdownOpen(true);
      colorFields.find((field) => field.part === arc.part)?.toggle?.focus();
      return;
    }
    applyArcLayout(arc, layout);
  } else {
    revertArcPreview(arc);
    if (arc.el.contains(document.activeElement)) {
      arc.trigger?.focus({ preventScroll: true });
    }
  }

  arc.el.classList.toggle('open', open);
  arc.el.setAttribute('aria-hidden', open ? 'false' : 'true');
  animateArc(arc, open);
  if (arc.trigger) {
    arc.trigger.classList.toggle('open', open);
    arc.trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  updateColorPickerUI();
}

export function closeAllColorArcs() {
  colorArcs.forEach((arc) => setColorArcOpen(arc, false));
}

// Runs once from main.js, in the original load order
export function setupArcPicker() {
  relayoutOpenArcs();
  colorArcs.forEach((arc) => {
    arc.trigger?.addEventListener('click', (event) => {
      const open = !arc.isOpen;
      triggerHaptic(5);
      playUiClickSound('drawer', open);
      setColorArcOpen(arc, open);
      // Keyboard activation (detail 0) moves focus into the arc.
      if (arc.isOpen && event.detail === 0) {
        arc.swatches.find((btn) => btn.classList.contains('selected'))?.focus({ preventScroll: true });
      }
    });

    arc.swatches.forEach((btn) => {
      const enter = () => {
        if (!arc.isOpen) return;
        previewArcColor(arc, btn.dataset.color);
        showArcLabel(arc, btn);
      };
      const leave = () => {
        clearTimeout(arc.revertTimer);
        // Short grace period so sliding between neighbouring swatches does not
        // flash the committed color in between.
        arc.revertTimer = setTimeout(() => revertArcPreview(arc), 140);
      };
      btn.addEventListener('pointerenter', enter);
      btn.addEventListener('pointerleave', leave);
      btn.addEventListener('focus', () => {
        if (btn.matches(':focus-visible')) enter();
      });
      btn.addEventListener('blur', leave);
      btn.addEventListener('click', () => {
        triggerHaptic(5);
        playUiClickSound('toggle', true);
        clearTimeout(arc.revertTimer);
        arc.isPreviewing = false;
        applyFilamentColor(arc.part, btn.dataset.color, true);
        btn.classList.add('selected-pulse');
        setTimeout(() => {
          btn.classList.remove('selected-pulse');
          setColorArcOpen(arc, false);
        }, 70);
      });
    });

    // Arrow keys walk along the arc while it has focus.
    arc.el.addEventListener('keydown', (event) => {
      const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (!keys.includes(event.key)) return;
      const index = arc.swatches.indexOf(document.activeElement);
      if (index === -1) return;
      event.preventDefault();
      event.stopPropagation();
      const last = arc.swatches.length - 1;
      let next = index;
      if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = last;
      else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = Math.min(last, index + 1);
      else next = Math.max(0, index - 1);
      arc.swatches[next].focus({ preventScroll: true });
    });
  });

  window.addEventListener('resize', relayoutOpenArcs);
}
