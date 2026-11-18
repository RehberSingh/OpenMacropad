// Board rules, the layout document and its history. No rendering here.
//
// Rows are physical rows viewed from the front, 0 = top. A row holds four
// sockets, or the single string "fader" when one fader spans it:
//   row 0       keys and encoders, mixed freely
//   rows 1, 2   four keys, or one fader
//   row 3       keys and pots, mixed freely, or one fader
// (ADR 0006 with the mixed top/bottom rows confirmed by the hardware owner.)

export const BOARD = "openmacropad-unified-v1";
export const TYPES = Object.freeze({
  key: { name: "Key switch", short: "Switch", plural: "switches", where: "Any row" },
  encoder: { name: "Rotary encoder", short: "Encoder", plural: "encoders", where: "Top row" },
  pot: { name: "Potentiometer", short: "Pot", plural: "pots", where: "Bottom row" },
  fader: { name: "Fader", short: "Fader", plural: "faders", where: "Rows 2–4, whole row" },
});
const KINDS = Object.keys(TYPES);

export const allowed = (row, type) =>
  type === "key" ||
  (type === "encoder" && row === 0) ||
  (type === "pot" && row === 3) ||
  (type === "fader" && row > 0);

export function placeHint(type) {
  if (type === "encoder") return "Encoders fit the top row.";
  if (type === "pot") return "Pots fit the bottom row.";
  if (type === "fader") return "Faders fit rows 2 to 4.";
  return "";
}

const emptyRow = () => [null, null, null, null];
export const isFaderRow = (cells) => cells.length === 1;

export function createLayout(rows = null) {
  return {
    version: 1,
    board: BOARD,
    title: "Untitled layout",
    rows: rows ? rows.map((r) => [...r]) : [emptyRow(), emptyRow(), emptyRow(), emptyRow()],
    appearance: { dark: false },
  };
}

export function validateDocument(value) {
  if (!value || value.version !== 1 || value.board !== BOARD)
    throw new Error("This file is for a different board or a newer version of the studio.");
  if (typeof value.title !== "string" || value.title.length > 100)
    throw new Error("The layout name must be text of at most 100 characters.");
  if (!Array.isArray(value.rows) || value.rows.length !== 4) throw new Error("A layout has four rows.");
  value.rows.forEach((cells, r) => {
    if (!Array.isArray(cells)) throw new Error(`Row ${r + 1} is not a list.`);
    if (cells.length === 1 && cells[0] === "fader" && r > 0) return;
    const bad =
      cells.length !== 4 ||
      cells.some((t) => t !== null && (!KINDS.includes(t) || t === "fader" || !allowed(r, t)));
    if (bad) throw new Error(`Row ${r + 1} has a part that can't go there.`);
  });
  const dark = value.appearance?.dark;
  if (dark !== undefined && typeof dark !== "boolean") throw new Error("Invalid appearance settings.");
  return {
    version: 1,
    board: BOARD,
    title: value.title,
    rows: value.rows.map((r) => [...r]),
    appearance: { dark: Boolean(dark) },
  };
}

const clone = (doc) => ({ ...doc, rows: doc.rows.map((r) => [...r]), appearance: { ...doc.appearance } });

// Type at a socket (a fader reports for every column of its row).
export function typeAt(doc, row, col) {
  const cells = doc.rows[row];
  return isFaderRow(cells) ? "fader" : cells[col];
}

// Whether dropping `type` at row/col would cover an existing part.
export function occupied(doc, type, row, col) {
  const cells = doc.rows[row];
  if (type === "fader") return cells.some(Boolean);
  return isFaderRow(cells) || Boolean(cells[col]);
}

const sameSocket = (type, from, row, col) => from && from.row === row && (type === "fader" || from.col === col);

// Moving `type` from `from` onto an occupied row/col trades places when what
// is there also fits where the moved part came from.
export function canSwap(doc, type, from, row, col) {
  if (!from || !allowed(row, type) || sameSocket(type, from, row, col)) return false;
  const source = doc.rows[from.row];
  const target = doc.rows[row];
  if (type !== "fader") {
    if (isFaderRow(target)) return false;
    if (isFaderRow(source) || !target[col]) return false;
    return allowed(from.row, target[col]);
  }
  if (from.row === row) return false;
  if (isFaderRow(target)) return true;
  return target.some(Boolean) && target.every((t) => !t || allowed(from.row, t));
}

// What dropping would do, for live feedback while carrying:
//   place | swap | replace | same | taken | invalid
// `from` is the socket a placed part was picked up from; null for new parts.
export function verdict(doc, type, row, col, from = null) {
  if (!allowed(row, type)) return "invalid";
  if (sameSocket(type, from, row, col)) return "same";
  if (!occupied(doc, type, row, col)) return "place";
  if (from) {
    if (canSwap(doc, type, from, row, col)) return "swap";
    // Faders and keys sharing a row can't be swapped piecemeal.
    return "taken";
  }
  // Replacing a part with an identical one would change nothing.
  return typeAt(doc, row, col) === type ? "taken" : "replace";
}
export const ACCEPTS = new Set(["place", "swap", "replace"]);

// Apply a drop. Returns the next document, or throws with a readable reason.
export function drop(doc, type, row, col, from = null) {
  const v = verdict(doc, type, row, col, from);
  if (v === "same") return clone(doc);
  if (!ACCEPTS.has(v)) {
    if (v === "invalid") throw new Error(placeHint(type));
    throw new Error("That socket is taken.");
  }
  const next = clone(doc);
  if (v === "swap") {
    if (type === "fader") {
      next.rows[from.row] = [...doc.rows[row]];
      next.rows[row] = ["fader"];
    } else {
      next.rows[from.row][from.col] = doc.rows[row][col];
      next.rows[row][col] = type;
    }
    return validateDocument(next);
  }
  if (from) clearSocket(next, from.row, from.col);
  if (type === "fader") next.rows[row] = ["fader"];
  else {
    if (isFaderRow(next.rows[row])) next.rows[row] = emptyRow();
    next.rows[row][col] = type;
  }
  return validateDocument(next);
}

function clearSocket(doc, row, col) {
  if (isFaderRow(doc.rows[row])) doc.rows[row] = emptyRow();
  else doc.rows[row][col] = null;
}

export function remove(doc, row, col) {
  const next = clone(doc);
  clearSocket(next, row, col);
  return next;
}

export function clear(doc) {
  return { ...clone(doc), rows: createLayout().rows };
}

// Every placed part as { type, row, col }; a fader reports col 0.
export function parts(doc) {
  const out = [];
  doc.rows.forEach((cells, row) => {
    if (isFaderRow(cells)) out.push({ type: "fader", row, col: 0 });
    else cells.forEach((type, col) => type && out.push({ type, row, col }));
  });
  return out;
}

export function summary(doc, modules = []) {
  const counts = { key: 0, encoder: 0, pot: 0, fader: 0 };
  for (const p of parts(doc)) counts[p.type]++;
  const empty = doc.rows.reduce((n, cells) => n + (isFaderRow(cells) ? 0 : cells.filter((t) => !t).length), 0);
  const signature = JSON.stringify(doc.rows);
  const module = modules.find((m) => JSON.stringify(m.rows) === signature) ?? null;
  return { counts, empty, complete: empty === 0, total: Object.values(counts).reduce((a, b) => a + b, 0), module };
}

const PINS = { fader: ["", "PB0", "PA7", "PA6"], pot: ["PA0", "PA1", "PA4", "PA5"] };
export function placementReport(doc, modules = []) {
  const info = summary(doc, modules);
  return {
    layout: doc.title,
    board: doc.board,
    complete: info.complete,
    matchesModule: info.module ? `Macropad ${info.module.number}` : null,
    firmwarePreset: info.module?.firmwarePreset ?? null,
    parts: info.counts,
    placements: parts(doc).map(({ type, row, col }) => ({
      type,
      row: row + 1,
      column: type === "fader" ? null : col + 1,
      connection:
        type === "fader" ? PINS.fader[row] : type === "pot" ? PINS.pot[col] : `Matrix R${col + 1}C${row + 1}`,
      ...(type === "encoder" ? { encoderChannels: `Enc${col + 1}` } : {}),
    })),
  };
}

export class History {
  constructor(doc) {
    this.doc = validateDocument(doc);
    this.past = [];
    this.future = [];
  }
  commit(next) {
    next = validateDocument(next);
    if (JSON.stringify(next) === JSON.stringify(this.doc)) return false;
    this.past.push(this.doc);
    if (this.past.length > 200) this.past.shift();
    this.doc = next;
    this.future = [];
    return true;
  }
  undo() {
    if (!this.past.length) return false;
    this.future.push(this.doc);
    this.doc = this.past.pop();
    return true;
  }
  redo() {
    if (!this.future.length) return false;
    this.past.push(this.doc);
    this.doc = this.future.pop();
    return true;
  }
}
