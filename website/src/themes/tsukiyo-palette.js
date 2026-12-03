// Tsukiyo · Moonlit Mist: the two-colour printed set picked in the pattern studio, for Modules 1–5.
// Imports only state, so the filament code can ask about it without an import cycle.
import { state } from '../state.js';

export const TSUKIYO_MODULES = new Map([
  ['Macropad 1 Assembly', 1],
  ['Macropad 2 Assembly', 2],
  ['Macropad 3 Assembly', 3],
  ['Macropad 4 Assembly', 4],
  ['Macropad 5 Assembly', 5],
]);

// The filaments as the print files name them
export const TSUKIYO_HEX = { black: '#161616', red: '#C8202E', grey: '#8E9196' };

// Case and faceplate, which the app colours on its own meshes
export const TSUKIYO_PARTS = {
  baseCase: { name: 'Tsukiyo grey', hex: TSUKIYO_HEX.grey, dark: false },
  faceplate: { name: 'Tsukiyo black', hex: TSUKIYO_HEX.black, dark: true },
};

export function isTsukiyoModule(id) {
  return TSUKIYO_MODULES.has(id);
}

// The colour the theme gives a case or faceplate part of this module, or null when it doesn't
export function tsukiyoPartColor(id, part) {
  return state.tsukiyoTheme && isTsukiyoModule(id) ? TSUKIYO_PARTS[part] || null : null;
}
