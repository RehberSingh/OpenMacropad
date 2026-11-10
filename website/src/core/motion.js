// Apply one policy to the full GSAP timeline, including nested hub callbacks.
import { gsap } from 'gsap';
import { state } from '../state.js';
let media;
export function motionReduced() {
  return Boolean(state.reduceMotion || media?.matches);
}
export function applyMotionPreference() {
  const reduced = motionReduced();
  // Preserve tween direction, callback ordering and nested timeline ownership.
  gsap.globalTimeline.timeScale(reduced ? 10000 : 1);
  document.documentElement.toggleAttribute('data-reduced-motion', reduced);
}
export function setupMotion() {
  media = window.matchMedia('(prefers-reduced-motion: reduce)');
  media.addEventListener('change', applyMotionPreference);
  applyMotionPreference();
}

// Shared easing families for UI and 3D transitions. Spatial timing remains
// local so camera, particles and contact sounds keep their choreography.
export const motion = Object.freeze({
  fast: 0.16,
  base: 0.24,
  reveal: 0.36,
  panel: 0.48,
  stagger: 0.05,
  enter: 'power3.out',
  exit: 'power3.in',
  travel: 'power3.inOut',
  spring: 'back.out(1.9)',
});
