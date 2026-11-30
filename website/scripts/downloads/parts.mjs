// What a module or the hub is made of: the parts lists in the downloads, and
// which print files go in each module's zip. Pure, so the tests can check it.
//
// A layout is the module's rows from public/studio/catalog.json, top first:
// four parts ('key', 'encoder', 'pot') or a single 'fader'.

// Footprints on the module PCB (pcb/module), by column left to right as seen
// from the front. Keys are SW1-SW16 by column then row; an encoder takes the
// place of the top-row key in its column, and pots the bottom-row key.
const KEY_REF = (row, col) => `SW${col * 4 + row + 1}`;
const ENCODER_REFS = ['SW17', 'SW19', 'SW20', 'SW18'];
const POT_REFS = ['RV4', 'RV3', 'RV2', 'RV1'];
const FADER_REFS = { 1: 'R1', 2: 'R2', 3: 'R3' };

export const PRINT = {
  case: 'models/case/Base Case.stl',
  faceplate: (n) => `models/faceplates/Module ${n} Faceplate.stl`,
  keycaps: ['models/keycaps/Keycap - dot.3mf', 'models/keycaps/Keycap - underline.3mf', 'models/keycaps/Keycap - corner.3mf'],
  encoderKnob: ['models/knobs/encoder_knob.3mf', 'models/knobs/encoder_knob.stl', 'models/knobs/encoder_knob_indicator.stl'],
  potKnob: ['models/knobs/pot_knob.3mf', 'models/knobs/pot_knob.stl', 'models/knobs/pot_knob_indicator.stl'],
  faderHandle: ['models/fader/Fader handle.3mf', 'models/fader/Fader handle (one colour).stl'],
  stand: ['models/case/Backplate.stl', 'models/case/Plate clamp (print 4).stl'],
  hub: ['models/hub/Hub_Base_v2.stl', 'models/hub/Hub_Lid_v2.stl', 'models/hub/Hub_Base_v2.step', 'models/hub/Hub_Lid_v2.step', 'models/hub/hub_case_v2.py'],
};

/** Where each kind of control sits: [{ kind, row, col?, ref }] */
export function controls(rows) {
  const out = [];
  rows.forEach((parts, row) => {
    if (parts.length === 1 && parts[0] === 'fader') {
      out.push({ kind: 'fader', row, ref: FADER_REFS[row] });
      return;
    }
    parts.forEach((kind, col) => {
      const ref = kind === 'key' ? KEY_REF(row, col) : kind === 'encoder' ? ENCODER_REFS[col] : POT_REFS[col];
      out.push({ kind, row, col, ref });
    });
  });
  return out;
}

export function counts(rows) {
  const n = { key: 0, encoder: 0, pot: 0, fader: 0 };
  for (const { kind } of controls(rows)) n[kind]++;
  return n;
}

const byNumber = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const refsOf = (rows, kind) => controls(rows).filter((c) => c.kind === kind).map((c) => c.ref).sort(byNumber).join(' ');

/** The print files for a module, as repository paths */
export function printFiles(number, rows) {
  const n = counts(rows);
  return [
    PRINT.case,
    PRINT.faceplate(number),
    ...(n.key ? PRINT.keycaps : []),
    ...(n.encoder ? PRINT.encoderKnob : []),
    ...(n.pot ? PRINT.potKnob : []),
    ...(n.fader ? PRINT.faderHandle : []),
    ...PRINT.stand,
  ];
}

const row = (section, item, qty, spec = '', refs = '', file = '', notes = '') => ({ section, item, qty, spec, refs, file, notes });

/**
 * A module's parts list. smd: the JLCPCB assembly BOM rows
 * ({ value, refs, footprint, lcsc, qty }), the same on every module.
 */
export function moduleParts(number, rows, smd) {
  const n = counts(rows);
  const list = [
    row('Printed', 'Base case', 1, 'PLA', '', PRINT.case),
    row('Printed', `Faceplate (Macropad ${number})`, 1, 'PLA, printed face down', '', PRINT.faceplate(number),
      number > 5 ? 'Spliced from the rows of faceplates 1-5; not test-printed yet' : ''),
  ];
  if (n.key) list.push(row('Printed', 'Keycap', n.key, 'MX stem; or any MX keycap', '', 'models/keycaps/', 'Three accent styles, two-colour 3MF'));
  if (n.encoder) list.push(row('Printed', 'Encoder knob', n.encoder, 'Ø16, D-shaft', '', 'models/knobs/encoder_knob.3mf'));
  if (n.pot) list.push(row('Printed', 'Pot knob', n.pot, 'Ø15, D-shaft', '', 'models/knobs/pot_knob.3mf'));
  if (n.fader) list.push(row('Printed', 'Fader handle', n.fader, 'Fits the 4.0 × 1.2 mm lever', '', 'models/fader/Fader handle.3mf'));

  if (n.key) list.push(row('Controls', 'Key switch', n.key, 'MX-style, 3-pin, plate mount (Outemu Red or Blue on the website builds)', refsOf(rows, 'key')));
  if (n.encoder) list.push(row('Controls', 'Rotary encoder with push switch', n.encoder, 'Alps EC11E18244AU (or any EC11, 20 mm shaft)', refsOf(rows, 'encoder')));
  if (n.pot) list.push(row('Controls', 'Potentiometer', n.pot, 'Alps RK09K single, vertical, 10 kΩ linear (B10K)', refsOf(rows, 'pot')));
  if (n.fader) list.push(row('Controls', 'Slide fader', n.fader, 'Alps RS6011DP6003, 60 mm travel, 10 kΩ', refsOf(rows, 'fader')));

  list.push(
    row('PCB', 'Module PCB', 1, '4-layer, 1.6 mm (pcb/module/fab/Macropad_PCB_1-gerbers.zip)', '', 'pcb/module/', 'The same board for every module; fit only the controls listed above'),
    ...smd.map((p) => row('PCB (SMT assembly)', p.value, p.qty, `${p.footprint}${p.lcsc ? ` · LCSC ${p.lcsc}` : ''}`, p.refs, '', 'In the JLCPCB assembly BOM')),
    row('PCB (hand-soldered)', 'DIP switch, 4-way', 1, 'DSHP04TSGER · LCSC C3293144', 'U3', '', 'Sets the module address on the bus'),
    row('PCB (hand-soldered)', 'RJ45 jack', 2, 'OST PJ012-8P8CX, vertical', 'J1 J2', '', 'Bus and 5 V in and out'),
    row('PCB (hand-soldered)', 'Female header 1 × 4, 2.54 mm', 1, '', 'J4', '', 'For the RS-485 breakout'),
    row('PCB (hand-soldered)', 'Pin header 1 × 5, 2.54 mm', 1, '', 'J5', '', 'SWD, for flashing with an ST-Link'),
    row('PCB (hand-soldered)', 'Screw terminal, 3-way, 5.00 mm', 1, 'MaiXu MX126-5.0-03P', 'J3'),
    row('Modules', 'RS-485 breakout', 1, 'MAX485 TTL to RS-485 board with automatic flow control', '', '', 'Plugs into J4'),
    row('Hardware', 'Disc magnet', 16, '2 × 1 mm', '', '',
      '8 in closed pockets in the case walls (pause the print at 15.6 mm), 8 glued in the faceplate notches; mind the polarity'),
    row('Hardware', 'Heat-set insert', 4, 'M2, for a Ø3.2 × 4.5 mm hole', '', '', 'Case PCB standoffs'),
    row('Hardware', 'Screw', 4, 'M2 × 5', '', '', 'PCB to case'),
    row('Hardware', 'Patch cable', 1, 'RJ45 (Cat5e or better), short', '', '', 'To the next module or the hub'),
    row('Stand (optional)', 'Backplate', 1, 'PLA, prints without supports as saved', '', PRINT.stand[0]),
    row('Stand (optional)', 'Plate clamp', 4, 'PLA', '', PRINT.stand[1]),
    row('Stand (optional)', 'Steel plate', 1, '3 × 4 in × 4 mm (76.2 × 101.6 × 4 mm)', '', '', 'Weight'),
    row('Stand (optional)', 'Heat-set insert', 4, 'M2, for a Ø3.2 × 4.5 mm hole'),
    row('Stand (optional)', 'Screw', 4, 'M2 × 6', '', '', 'Plate clamps'),
  );
  return list;
}

/** The hub's parts list (one per system) */
export function hubParts() {
  return [
    row('Printed', 'Hub base', 1, 'PLA', '', PRINT.hub[0]),
    row('Printed', 'Hub lid', 1, 'PLA', '', PRINT.hub[1]),
    row('PCB', 'Hub PCB', 1, 'pcb/hub/fab/Main_Hub-gerbers.zip', '', 'pcb/hub/'),
    row('PCB', 'Raspberry Pi Pico', 1, 'RP2040, with 2 × 20-pin headers', 'A1', '', 'Connects to the computer over USB'),
    row('PCB', 'RJ45 jack', 1, 'OST PJ012-8P8CX, vertical', 'J1', '', 'To the first module'),
    row('PCB', 'Female header 1 × 4, 2.54 mm', 1, '', 'J2', '', 'For the RS-485 breakout'),
    row('PCB', 'Screw terminal, 3-way, 5.00 mm', 1, 'MaiXu MX126-5.0-03P', 'J3'),
    row('PCB', 'Pin header 1 × 8, 2.54 mm', 2, '', 'J6 J7', '', 'For the displays'),
    row('PCB', 'Resistor 3.3 kΩ', 1, 'Axial, 1/4 W', 'R1', '', 'RX divider'),
    row('PCB', 'Resistor 6.8 kΩ', 1, 'Axial, 1/4 W', 'R2', '', 'RX divider'),
    row('Modules', 'RS-485 breakout', 1, 'MAX485 TTL to RS-485 board with automatic flow control'),
    row('Modules', 'Display', 2, '1.8 in ST7735, 8-pin, 128 × 160 (34.5 × 58 mm board)'),
    row('Hardware', 'Heat-set insert', 8, 'M2, for a Ø3.2 × 4.5 mm hole', '', '', '4 PCB standoffs, 4 lid tabs'),
    row('Hardware', 'Heat-set insert', 8, 'M2 × 3', '', '', 'Displays, in the lid'),
    row('Hardware', 'Screw', 16, 'M2 × 5', '', '', 'PCB, lid and displays'),
    row('Hardware', 'USB cable', 1, 'Micro-USB to your computer'),
  ];
}

const csvCell = (value) => {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function toCsv(list) {
  const header = ['Section', 'Item', 'Qty', 'Part / spec', 'PCB refs', 'File', 'Notes'];
  const lines = [header, ...list.map((p) => [p.section, p.item, p.qty, p.spec, p.refs, p.file, p.notes])];
  return `${lines.map((cells) => cells.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** The JLCPCB assembly BOM (Comment, Designator, Footprint, LCSC, Quantity): rows with an LCSC number */
export function parseJlcBom(text) {
  const parse = (line) => {
    const cells = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { cells.push(cell); cell = ''; }
      else cell += ch;
    }
    cells.push(cell);
    return cells;
  };
  const [head, ...lines] = text.trim().split(/\r?\n/).map(parse);
  const at = (name) => head.indexOf(name);
  return lines
    .map((c) => ({
      value: c[at('Comment')],
      refs: c[at('Designator')].split(',').sort(byNumber).join(' '),
      footprint: c[at('Footprint')],
      lcsc: c[at('LCSC')],
      qty: Number(c[at('Quantity')]),
    }))
    .filter((p) => p.lcsc);
}
