// Where modules sit on the AR table and which of them are joined (pure, unit-tested).
// A piece is { key, x, z, rot, w, d }: its centre on the table in metres, a
// quarter-turn count and its case's footprint before turning. Modules join
// magnetically along any side, as they do on the hub.

// Hairline seam between joined cases, as on the hub table
export const SEAM_M = 0.0004;
// How close a carried module's centre has to come to a joined position to snap
export const SNAP_M = 0.045;
// Sides closer than this count as touching
const TOUCH_M = 0.002;
// Shared edge two sides need before the modules count as joined
const JOIN_MIN_M = 0.02;
// Lined-up positions pull this much harder than sliding along a side
const ALIGN_DETENT_M = 0.012;

export function extents(piece) {
  const turned = ((piece.rot % 2) + 2) % 2 === 1;
  return { hw: (turned ? piece.d : piece.w) / 2, hd: (turned ? piece.w : piece.d) / 2 };
}

function overlapLength(a0, a1, b0, b1) {
  return Math.min(a1, b1) - Math.max(a0, b0);
}

// Whether two pieces' cases intersect (touching sides do not)
export function overlaps(a, b) {
  const ea = extents(a);
  const eb = extents(b);
  return (
    Math.abs(a.x - b.x) < ea.hw + eb.hw - TOUCH_M / 2 &&
    Math.abs(a.z - b.z) < ea.hd + eb.hd - TOUCH_M / 2
  );
}

export function fits(piece, others) {
  return others.every((other) => other.key === piece.key || !overlaps(piece, other));
}

// Every position where `piece` sits flush against a side of `other`: centred on
// that side, or lined up with either of its ends.
export function joinPositions(piece, other) {
  const e = extents(piece);
  const o = extents(other);
  const out = [];
  const gapX = e.hw + o.hw + SEAM_M;
  const gapZ = e.hd + o.hd + SEAM_M;
  const alongZ = [other.z, other.z - o.hd + e.hd, other.z + o.hd - e.hd];
  const alongX = [other.x, other.x - o.hw + e.hw, other.x + o.hw - e.hw];
  for (const side of [-1, 1]) {
    alongZ.forEach((z) => out.push({ x: other.x + side * gapX, z }));
    alongX.forEach((x) => out.push({ x, z: other.z + side * gapZ }));
  }
  return out;
}

// Flush against a side of `other` wherever along that side the piece is held,
// keeping at least JOIN_MIN_M of shared edge
function slidePositions(piece, other) {
  const e = extents(piece);
  const o = extents(other);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const reachZ = o.hd + e.hd - JOIN_MIN_M;
  const reachX = o.hw + e.hw - JOIN_MIN_M;
  const z = clamp(piece.z, other.z - reachZ, other.z + reachZ);
  const x = clamp(piece.x, other.x - reachX, other.x + reachX);
  return [-1, 1].flatMap((side) => [
    { x: other.x + side * (e.hw + o.hw + SEAM_M), z },
    { x, z: other.z + side * (e.hd + o.hd + SEAM_M) },
  ]);
}

// Where a carried piece lands. Near another module it snaps flush against its
// side, wherever along it, with a detent where the two line up; otherwise it
// stays where it is held. `valid` is false while it would sit inside another.
export function resolve(piece, others, snap = SNAP_M) {
  const rest = others.filter((other) => other.key !== piece.key);
  let best = null;
  const consider = (spot, other, bonus) => {
    const distance = Math.hypot(spot.x - piece.x, spot.z - piece.z);
    const score = distance - bonus;
    if (distance > snap || (best && score >= best.score)) return;
    if (!fits({ ...piece, ...spot }, rest)) return;
    best = { ...spot, score, to: other.key };
  };
  for (const other of rest) {
    joinPositions(piece, other).forEach((spot) => consider(spot, other, ALIGN_DETENT_M));
    slidePositions(piece, other).forEach((spot) => consider(spot, other, 0));
  }
  if (best) return { x: best.x, z: best.z, snapped: true, to: best.to, valid: true };
  return { x: piece.x, z: piece.z, snapped: false, to: null, valid: fits(piece, rest) };
}

// Pairs of pieces whose sides touch along at least JOIN_MIN_M, with the seam
// between them: its centre and length and whether it runs along x or z.
export function joins(pieces) {
  const out = [];
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const a = pieces[i];
      const b = pieces[j];
      const ea = extents(a);
      const eb = extents(b);
      const dx = Math.abs(a.x - b.x) - (ea.hw + eb.hw);
      const dz = Math.abs(a.z - b.z) - (ea.hd + eb.hd);
      if (Math.abs(dx) <= TOUCH_M) {
        const length = overlapLength(a.z - ea.hd, a.z + ea.hd, b.z - eb.hd, b.z + eb.hd);
        if (length >= JOIN_MIN_M) {
          const edge = a.x < b.x ? a.x + ea.hw : a.x - ea.hw;
          const z0 = Math.max(a.z - ea.hd, b.z - eb.hd);
          out.push({ a: a.key, b: b.key, x: edge + Math.sign(b.x - a.x) * (dx / 2), z: z0 + length / 2, length, along: 'z' });
        }
      } else if (Math.abs(dz) <= TOUCH_M) {
        const length = overlapLength(a.x - ea.hw, a.x + ea.hw, b.x - eb.hw, b.x + eb.hw);
        if (length >= JOIN_MIN_M) {
          const edge = a.z < b.z ? a.z + ea.hd : a.z - ea.hd;
          const x0 = Math.max(a.x - ea.hw, b.x - eb.hw);
          out.push({ a: a.key, b: b.key, x: x0 + length / 2, z: edge + Math.sign(b.z - a.z) * (dz / 2), length, along: 'x' });
        }
      }
    }
  }
  return out;
}

// How many separate assemblies the pieces make
export function groupCount(pieces, links = joins(pieces)) {
  const parent = new Map(pieces.map((p) => [p.key, p.key]));
  const find = (k) => (parent.get(k) === k ? k : find(parent.get(k)));
  links.forEach(({ a, b }) => parent.set(find(a), find(b)));
  return new Set(pieces.map((p) => find(p.key))).size;
}

// A free spot for a module added with a tap: joined to the right of the last
// one placed, else anywhere around the assembly, else `fallback`.
export function nextSpot(piece, pieces, fallback = { x: 0, z: 0 }) {
  if (!pieces.length) return { ...fallback };
  const order = [...pieces].reverse();
  for (const other of order) {
    const spots = joinPositions(piece, other);
    // Right, left, behind, in front: centred ones first
    const preferred = [spots[6], spots[0], spots[3], spots[9], ...spots];
    for (const spot of preferred) {
      if (fits({ ...piece, ...spot }, pieces)) return spot;
    }
  }
  return { ...fallback };
}

// The assembly's bounding box on the table
export function bounds(pieces) {
  if (!pieces.length) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pieces) {
    const e = extents(p);
    minX = Math.min(minX, p.x - e.hw);
    maxX = Math.max(maxX, p.x + e.hw);
    minZ = Math.min(minZ, p.z - e.hd);
    maxZ = Math.max(maxZ, p.z + e.hd);
  }
  return { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, w: maxX - minX, d: maxZ - minZ };
}
