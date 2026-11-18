// Light / dark studio theme.
import { gsap } from 'gsap';
import { themeToggleBtn } from './dom.js';
import { fillLight, ground, hemiLight, keyLight, rimLight } from './scene.js';

export let isDarkMode = false;

export function applyStudioTheme(dark, animate = true) {
  isDarkMode = Boolean(dark);
  document.documentElement.setAttribute('data-theme', isDarkMode ? 'dark' : 'light');
  if (themeToggleBtn) {
    themeToggleBtn.setAttribute(
      'aria-label',
      isDarkMode ? 'Switch to light studio' : 'Switch to obsidian stage',
    );
    themeToggleBtn.setAttribute(
      'title',
      isDarkMode ? 'Switch to light studio' : 'Switch to obsidian stage',
    );
  }

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', isDarkMode ? '#121215' : '#f4f3ef');
  }

  const hemiColor = isDarkMode ? 0xcbd5e1 : 0xfffdf8;
  const hemiGround = isDarkMode ? 0x0f172a : 0x706b60;
  const hemiIntensity = isDarkMode ? 0.34 : 0.48;

  const keyIntensity = isDarkMode ? 2.15 : 2.35;
  const fillIntensity = isDarkMode ? 0.38 : 0.55;

  const rimColor = isDarkMode ? 0x93c5fd : 0xffffff;
  const rimIntensity = isDarkMode ? 1.45 : 0.65;

  const groundColor = isDarkMode ? 0x000000 : 0x18181b;
  const groundOpacity = isDarkMode ? 0.35 : 0.1;

  if (animate) {
    gsap.to(hemiLight, { intensity: hemiIntensity, duration: 0.45, overwrite: true });
    gsap.to(keyLight, { intensity: keyIntensity, duration: 0.45, overwrite: true });
    gsap.to(fillLight, { intensity: fillIntensity, duration: 0.45, overwrite: true });
    gsap.to(rimLight, { intensity: rimIntensity, duration: 0.45, overwrite: true });
    gsap.to(ground.material, { opacity: groundOpacity, duration: 0.45, overwrite: true });
  } else {
    gsap.killTweensOf([hemiLight, keyLight, fillLight, rimLight, ground.material]);
    hemiLight.intensity = hemiIntensity;
    keyLight.intensity = keyIntensity;
    fillLight.intensity = fillIntensity;
    rimLight.intensity = rimIntensity;
    ground.material.opacity = groundOpacity;
  }

  hemiLight.color.setHex(hemiColor);
  hemiLight.groundColor.setHex(hemiGround);
  rimLight.color.setHex(rimColor);
  ground.material.color.setHex(groundColor);

  try {
    localStorage.setItem('macropad-theme', isDarkMode ? 'dark' : 'light');
  } catch {}

  window.dispatchEvent(
    new CustomEvent('macropad:theme-change', { detail: { dark: isDarkMode, animate } }),
  );
}

// Runs once from main.js, in the original load order
export function setupTheme() {
  let savedTheme = null;
  try { savedTheme = localStorage.getItem('macropad-theme'); } catch {}
  applyStudioTheme(savedTheme === 'dark', false);
}
