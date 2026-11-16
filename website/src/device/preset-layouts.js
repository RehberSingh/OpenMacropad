// The STM32 presets' control layouts (firmware plan §4.2, ADR 0006), with no
// other imports so the Node tests can check marketplace packs against them.

// Physical rows top to bottom, as seen from the front. Each row holds four
// keys, four encoders, four pots, or one fader.
export const PRESETS = [
  { number: 1, name: 'keys16', detail: '16 keys', rows: ['keys', 'keys', 'keys', 'keys'] },
  { number: 2, name: 'keys12_enc4', detail: '12 keys · 4 encoders', rows: ['encoders', 'keys', 'keys', 'keys'] },
  { number: 3, name: 'keys12_pot4', detail: '12 keys · 4 pots', rows: ['keys', 'keys', 'keys', 'pots'] },
  { number: 4, name: 'keys8_fader1_enc4', detail: '8 keys · 4 encoders · 1 fader', rows: ['encoders', 'keys', 'keys', 'fader'] },
  { number: 5, name: 'enc4_fader3', detail: '4 encoders · 3 faders', rows: ['encoders', 'fader', 'fader', 'fader'] },
  { number: 6, name: 'keys8_pot4_enc4', detail: '8 keys · 4 encoders · 4 pots', rows: ['encoders', 'keys', 'keys', 'pots'] },
];

// Every control with its ID: keys first, then pots or faders, then encoders,
// each group row-major from the top-left (plan §4.2, D21)
export function presetControls(preset) {
  const cells = { key: [], analog: [], encoder: [] };
  preset.rows.forEach((kind, row) => {
    if (kind === 'fader') {
      cells.analog.push({ type: 'fader', row, col: 0 });
      return;
    }
    for (let col = 0; col < 4; col++) {
      if (kind === 'keys') cells.key.push({ type: 'key', row, col });
      else if (kind === 'pots') cells.analog.push({ type: 'pot', row, col });
      else cells.encoder.push({ type: 'encoder', row, col });
    }
  });
  return [...cells.key, ...cells.analog, ...cells.encoder].map((cell, id) => ({ ...cell, id }));
}
