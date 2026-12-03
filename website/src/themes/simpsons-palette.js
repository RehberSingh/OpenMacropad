// Simpsons custom 5-module theme (Couch, Kwik-E-Mart, Bart, Krusty, Sector 7G), for Modules 1–5.
// Imports only state, so the filament code can ask about it without an import cycle.
import { state } from '../state.js';

export const SIMPSONS_MODULES = new Map([
  ['Macropad 1 Assembly', 1],
  ['Macropad 2 Assembly', 2],
  ['Macropad 3 Assembly', 3],
  ['Macropad 4 Assembly', 4],
  ['Macropad 5 Assembly', 5],
]);

// The filaments as the Simpsons 3D part builder names them
export const SIMPSONS_HEX = {
  yellow: '#FED90F',
  sky: '#62C7FA',
  blue: '#2364C4',
  pink: '#F47BB7',
  red: '#D62828',
  green: '#5DC234',
  orange: '#F27427',
  purple: '#7E5299',
  brown: '#7A4924',
  white: '#F5F5F0',
  black: '#161616',
  grey: '#8E9196',
};

const CASE_GREY = { name: 'Simpsons grey', hex: SIMPSONS_HEX.grey, dark: false };

// Case and faceplate colours per module, which the app colours on its own meshes
export const SIMPSONS_PARTS_BY_MODULE = {
  'Macropad 1 Assembly': {
    baseCase: CASE_GREY,
    faceplate: { name: 'Simpsons purple', hex: SIMPSONS_HEX.purple, dark: true },
  },
  'Macropad 2 Assembly': {
    baseCase: CASE_GREY,
    faceplate: { name: 'Simpsons brown', hex: SIMPSONS_HEX.brown, dark: true },
  },
  'Macropad 3 Assembly': {
    baseCase: CASE_GREY,
    faceplate: { name: 'Simpsons sky blue', hex: SIMPSONS_HEX.sky, dark: false },
  },
  'Macropad 4 Assembly': {
    baseCase: CASE_GREY,
    faceplate: { name: 'Simpsons brown', hex: SIMPSONS_HEX.brown, dark: true },
  },
  'Macropad 5 Assembly': {
    baseCase: CASE_GREY,
    faceplate: { name: 'Simpsons black', hex: SIMPSONS_HEX.black, dark: true },
  },
};

export function isSimpsonsModule(id) {
  return SIMPSONS_MODULES.has(id);
}

// The colour the Simpsons theme gives a case or faceplate part of this module, or null when off
export function simpsonsPartColor(id, part) {
  return state.simpsonsTheme && isSimpsonsModule(id) ? SIMPSONS_PARTS_BY_MODULE[id]?.[part] || null : null;
}
