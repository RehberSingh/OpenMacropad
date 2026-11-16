// A small drawing of a layout: keys as rounded squares, knobs as circles,
// faders as a slot with a cap.
export function glyph(rows) {
  const cell = 10;
  const gap = 3;
  const shapes = rows
    .map((cells, r) => {
      const y = r * (cell + gap);
      if (cells.length === 1)
        return `<rect class="slot" x="1" y="${y + 3.5}" width="${4 * cell + 3 * gap - 2}" height="3" rx="1.5"/><rect class="cap" x="${(4 * cell + 3 * gap) / 2 - 4}" y="${y + 1}" width="8" height="8" rx="2"/>`;
      return cells
        .map((t, c) => {
          const x = c * (cell + gap);
          if (t === "key") return `<rect class="key" x="${x + 0.5}" y="${y + 0.5}" width="${cell - 1}" height="${cell - 1}" rx="2.4"/>`;
          if (t === "encoder" || t === "pot")
            return `<circle class="${t}" cx="${x + cell / 2}" cy="${y + cell / 2}" r="${cell / 2 - 0.6}"/>`;
          return `<rect class="empty" x="${x + 1}" y="${y + 1}" width="${cell - 2}" height="${cell - 2}" rx="2"/>`;
        })
        .join("");
    })
    .join("");
  const size = 4 * cell + 3 * gap;
  return `<svg class="glyph" viewBox="-1 -1 ${size + 2} ${size + 2}" aria-hidden="true">${shapes}</svg>`;
}
