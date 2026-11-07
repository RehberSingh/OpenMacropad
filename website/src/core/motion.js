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
