// Shared palette lookup across the printed module themes (Tsukiyo and Simpsons) for Modules 1–5.
// Imports only state and the leaf palette files so filaments.js and arc-picker.js stay cycle-free.
import { state } from '../state.js';
import { simpsonsPartColor } from './simpsons-palette.js';
import { tsukiyoPartColor } from './tsukiyo-palette.js';

export function activeThemeKey() {
  if (state.simpsonsTheme) return 'simpsons';
  if (state.tsukiyoTheme) return 'tsukiyo';
  return null;
}

export function activeThemePartColor(id, part) {
  const key = activeThemeKey();
  if (key === 'simpsons') {
    const color = simpsonsPartColor(id, part);
    return color ? { ...color, themeKey: 'simpsons', themeLabel: 'Simpsons' } : null;
  }
  if (key === 'tsukiyo') {
    const color = tsukiyoPartColor(id, part);
    return color ? { ...color, themeKey: 'tsukiyo', themeLabel: 'Tsukiyo' } : null;
  }
  return null;
}
