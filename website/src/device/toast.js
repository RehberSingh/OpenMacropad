// A console-style notification: a round badge pops in, stretches into a pill
// with the message, holds, then shrinks away into the flash button.
import { gsap } from 'gsap';
import { motion, motionReduced } from '../core/motion.js';
import { triggerHaptic } from '../core/util.js';
import { state } from '../state.js';
import { playDetectedSound } from './sounds.js';

const BADGE_PX = 52;
const HOLD_MS = 6000;
// The OpenMacropad mark (favicon and app icon), drawn in the theme's colours
const LOGO = '<svg class="device-toast-logo" viewBox="5 5 22 22" aria-hidden="true"><rect x="5" y="5" width="22" height="22" rx="7" class="device-toast-logo-body"/><rect x="12" y="12" width="8" height="8" rx="2" class="device-toast-logo-key"/></svg>';

let el = null;
let pill = null;
let closing = false;
let current = null; // { id, options }
const queue = [];
let holdTimer = null;
let hovered = false;
let timeline = null;
let flyTarget = null;

export function createToast(target) {
  flyTarget = target;
  el = document.createElement('div');
  el.className = 'device-toast';
  el.hidden = true;
  el.innerHTML = `
    <div class="device-toast-pill">
      <button type="button" class="device-toast-main">
        <span class="device-toast-badge">
          <svg class="device-toast-ring" viewBox="0 0 48 48" aria-hidden="true">
            <circle class="device-toast-ring-track" cx="24" cy="24" r="21"/>
            <circle class="device-toast-ring-value" cx="24" cy="24" r="21" pathLength="100"/>
          </svg>
          ${LOGO}
        </span>
        <span class="device-toast-copy">
          <span class="device-toast-title"></span>
          <span class="device-toast-subtitle"></span>
        </span>
        <span class="device-toast-action"><span class="device-toast-action-text"></span></span>
      </button>
    </div>
    <span class="device-toast-live" role="status" aria-live="polite"></span>`;
  pill = el.querySelector('.device-toast-pill');
  el.querySelector('.device-toast-main').addEventListener('click', activate);
  pill.addEventListener('pointerenter', () => { hovered = true; clearTimeout(holdTimer); });
  pill.addEventListener('pointerleave', () => { hovered = false; scheduleHold(); });
  pill.addEventListener('focusin', () => clearTimeout(holdTimer));
  pill.addEventListener('focusout', scheduleHold);
  window.addEventListener('keydown', onKey);
  return el;
}

function onKey(event) {
  if (!current || el.hidden || state.flashMode || event.defaultPrevented) return;
  const focus = document.activeElement;
  const typing = focus?.closest?.('input, select, textarea, [contenteditable="true"]');
  const ownFocus = el.contains(focus);
  if (event.key === 'Enter' && !typing && (ownFocus || !focus || focus === document.body || focus.tagName === 'CANVAS')) {
    event.preventDefault();
    activate();
  } else if (event.key === 'Escape' && ownFocus) {
    event.preventDefault();
    dismissToast(current.id);
  }
}

function activate() {
  if (!current?.options.onAction) return;
  triggerHaptic(6);
  current.options.onAction();
}

function render(options) {
  el.querySelector('.device-toast-title').textContent = options.title;
  const subtitle = el.querySelector('.device-toast-subtitle');
  subtitle.textContent = options.subtitle || '';
  subtitle.hidden = !options.subtitle;
  el.querySelector('.device-toast-main').title = [options.tooltip, options.action && 'Enter'].filter(Boolean).join(' · ');
  el.querySelector('.device-toast-action').hidden = !options.action;
  el.querySelector('.device-toast-action-text').textContent = options.action || '';
  el.classList.toggle('has-progress', options.progress != null);
  el.classList.toggle('is-success', options.tone === 'success');
  el.classList.toggle('is-error', options.tone === 'error');
  const ring = el.querySelector('.device-toast-ring-value');
  if (options.progress != null) ring.style.strokeDashoffset = String(100 - Math.round(options.progress * 100));
  el.querySelector('.device-toast-main').setAttribute('aria-label', [options.title, options.tooltip, options.action].filter(Boolean).join('. '));
}

function naturalWidth() {
  const previous = pill.style.width;
  pill.style.width = 'auto';
  const width = pill.offsetWidth;
  pill.style.width = previous;
  return width;
}

function scheduleHold() {
  clearTimeout(holdTimer);
  if (!current || hovered || el.contains(document.activeElement) || current.options.sticky) return;
  holdTimer = setTimeout(() => dismissToast(current.id, { toButton: true }), current.options.hold ?? HOLD_MS);
}

// Top of the view, or above the module controls like a console notification
export function refreshToastPlacement() {
  el?.classList.toggle('at-bottom', state.popupAtBottom);
}

function open(id, options) {
  current = { id, options };
  render(options);
  refreshToastPlacement();
  el.hidden = false;
  el.querySelector('.device-toast-live').textContent = options.title;
  timeline?.kill();
  const copy = el.querySelectorAll('.device-toast-copy, .device-toast-action');
  const ring = el.querySelector('.device-toast-ring-value');
  playDetectedSound();
  triggerHaptic(8);
  if (motionReduced()) {
    gsap.set(pill, { clearProps: 'all' });
    gsap.set(copy, { clearProps: 'opacity,x' });
    gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.2 });
    scheduleHold();
    return;
  }
  const width = naturalWidth();
  // Rises from below at the bottom, drops in from above at the top
  gsap.set(el, { opacity: 1, x: 0, y: state.popupAtBottom ? 18 : -18, scale: 1 });
  gsap.set(pill, { width: BADGE_PX, scale: 0.4, opacity: 0 });
  gsap.set(copy, { opacity: 0, x: -10 });
  if (options.progress == null) gsap.set(ring, { strokeDashoffset: 100 });
  timeline = gsap.timeline({ onComplete: () => { pill.style.width = ''; scheduleHold(); } })
    .to(pill, { scale: 1, opacity: 1, duration: motion.panel, ease: motion.spring })
    .to(el, { y: 0, duration: 0.5, ease: motion.enter }, 0)
    .to(ring, { strokeDashoffset: options.progress == null ? 0 : 100 - options.progress * 100, duration: 0.7, ease: 'power2.out' }, 0.05)
    .to(pill, { width, duration: motion.panel, ease: motion.enter }, 0.38)
    .to(copy, { opacity: 1, x: 0, duration: motion.base, stagger: motion.stagger, ease: 'power2.out' }, 0.55);
}

// Shows a notification, or queues it behind the one on screen
export function showToast(id, options) {
  if (current?.id === id) {
    updateToast(id, options);
    return;
  }
  if (current || closing) {
    const queued = queue.find((entry) => entry.id === id);
    if (queued) queued.options = options;
    else queue.push({ id, options });
    return;
  }
  open(id, options);
}

export function updateToast(id, patch) {
  if (current?.id === id) {
    const previousWidth = pill.offsetWidth;
    const fields = ['title', 'subtitle', 'tooltip', 'action', 'sticky', 'progress', 'tone', 'hold'];
    const changed = fields.some((key) => key in patch && patch[key] !== current.options[key]);
    current.options = { ...current.options, ...patch };
    // Polling the same device must not keep its popup alive indefinitely.
    if (!changed) return;
    render(current.options);
    if (!timeline?.isActive() && !motionReduced()) {
      const width = naturalWidth();
      if (Math.abs(width - previousWidth) > 1) gsap.fromTo(pill, { width: previousWidth }, { width, duration: 0.35, ease: motion.enter, onComplete: () => { pill.style.width = ''; } });
    }
    scheduleHold();
    return;
  }
  const queued = queue.find((entry) => entry.id === id);
  if (queued) queued.options = { ...queued.options, ...patch };
}

export function toastShowing(id) {
  return current?.id === id || queue.some((entry) => entry.id === id);
}

// Collapses back to the badge, then sinks away at the bottom, flies up into the
// flash button at the top, or just fades
export function dismissToast(id, { toButton = false } = {}) {
  const index = queue.findIndex((entry) => entry.id === id);
  if (index >= 0) queue.splice(index, 1);
  if (current?.id !== id) return;
  const { options } = current;
  const target = options.target || flyTarget;
  current = null;
  closing = true;
  clearTimeout(holdTimer);
  hovered = false;
  timeline?.kill();
  const next = () => {
    closing = false;
    el.hidden = true;
    gsap.set([el, pill], { clearProps: 'all' });
    options.onDismiss?.({ toButton });
    const queued = queue.shift();
    if (queued) open(queued.id, queued.options);
  };
  if (el.contains(document.activeElement)) target?.focus({ preventScroll: true });
  if (motionReduced()) {
    timeline = gsap.to(el, { opacity: 0, duration: 0.18, onComplete: next });
    return;
  }
  const copy = el.querySelectorAll('.device-toast-copy, .device-toast-action');
  timeline = gsap.timeline({ onComplete: next })
    .to(copy, { opacity: 0, x: -6, duration: motion.fast, ease: 'power2.in' })
    .to(pill, { width: BADGE_PX, duration: motion.reveal, ease: motion.travel }, 0.08);
  const button = toButton && !state.popupAtBottom && target?.getBoundingClientRect();
  if (toButton && state.popupAtBottom) {
    timeline
      .to(el, { y: 70, scale: 0.7, duration: 0.5, ease: motion.exit }, 0.42)
      .to(el, { opacity: 0, duration: 0.2 }, 0.72);
  } else if (button?.width) {
    const from = pill.getBoundingClientRect();
    // The pill stays centred as it narrows, so its centre is where the badge ends up
    const dx = button.left + button.width / 2 - (from.left + from.width / 2);
    const dy = button.top + button.height / 2 - (from.top + from.height / 2);
    timeline
      .to(el, { x: dx, y: dy, scale: 0.45, duration: 0.5, ease: motion.exit }, 0.42)
      .to(el, { opacity: 0, duration: 0.14 }, 0.82)
      .call(() => {
        target.classList.remove('received');
        void target.offsetWidth;
        target.classList.add('received');
      }, null, 0.86);
  } else {
    timeline.to(pill, { scale: 0.4, opacity: 0, duration: motion.base, ease: 'power2.in' }, 0.4);
  }
}
