import test from 'node:test';
import assert from 'node:assert/strict';
import { SEAM_M, bounds, extents, fits, groupCount, joins, nextSpot, overlaps, resolve } from '../src/ar/board.js';

const W = 0.0922;
const D = 0.1072;
const piece = (key, x, z, rot = 0) => ({ key, x, z, rot, w: W, d: D });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≉ ${b}`);

test('a quarter turn swaps the footprint', () => {
  assert.deepEqual(extents(piece('a', 0, 0, 1)), { hw: D / 2, hd: W / 2 });
  assert.deepEqual(extents(piece('a', 0, 0, 2)), { hw: W / 2, hd: D / 2 });
  assert.deepEqual(extents(piece('a', 0, 0, -1)), { hw: D / 2, hd: W / 2 });
});

test('touching cases do not overlap, intersecting ones do', () => {
  assert.equal(overlaps(piece('a', 0, 0), piece('b', W + SEAM_M, 0)), false);
  assert.equal(overlaps(piece('a', 0, 0), piece('b', W, 0)), false);
  assert.equal(overlaps(piece('a', 0, 0), piece('b', W - 0.01, 0)), true);
  assert.equal(fits(piece('a', 0, 0), [piece('a', 0, 0)]), true, 'a piece never blocks itself');
});

test('a module held near another snaps flush against its side', () => {
  const placed = [piece('a', 0, 0)];
  const held = resolve(piece('b', W + 0.02, 0.01), placed);
  assert.equal(held.snapped, true);
  assert.equal(held.to, 'a');
  close(held.x, W + SEAM_M);
  close(held.z, 0);
  const far = resolve(piece('b', 0.4, 0.4), placed);
  assert.deepEqual(far, { x: 0.4, z: 0.4, snapped: false, to: null, valid: true });
});

test('snapping skips taken sides and reports a module held inside another', () => {
  const placed = [piece('a', 0, 0), piece('c', W + SEAM_M, 0)];
  const held = resolve(piece('b', W * 0.8, 0), placed, 0.2);
  assert.equal(held.snapped, true);
  assert.ok(Math.abs(held.x - (W + SEAM_M)) > 1e-6 || Math.abs(held.z) > 1e-6, 'the side c sits on is taken');
  assert.ok(fits(piece('b', held.x, held.z), placed));
  const inside = resolve(piece('b', 0, 0), [piece('a', 0, 0), piece('c', W + SEAM_M, 0), piece('d', -W - SEAM_M, 0), piece('e', 0, D + SEAM_M), piece('f', 0, -D - SEAM_M)], 0.001);
  assert.equal(inside.valid, false);
});

test('a module held off-centre beside another slides flush along its side', () => {
  const placed = [piece('a', 0, 0)];
  const held = resolve(piece('b', -W - 0.004, -0.058), placed);
  assert.equal(held.snapped, true);
  close(held.x, -W - SEAM_M);
  close(held.z, -0.058);
  // Close to lined up, it settles lined up
  const near = resolve(piece('b', -W - 0.004, -0.008), placed);
  close(near.z, 0);
  // Never so far along that the sides stop touching
  const far = resolve(piece('b', -W, -D + 0.005), placed);
  assert.ok(Math.abs(far.z) <= D - 0.02 + 1e-9);
  assert.equal(joins([placed[0], piece('b', far.x, far.z)]).length, 1);
});

test('turned modules join along their long side', () => {
  const placed = [piece('a', 0, 0)];
  const held = resolve(piece('b', W, 0, 1), placed);
  assert.equal(held.snapped, true);
  close(Math.abs(held.x), W / 2 + D / 2 + SEAM_M);
});

test('joins and groups follow the shared sides', () => {
  const pieces = [piece('a', 0, 0), piece('b', W + SEAM_M, 0), piece('c', 0, D + SEAM_M), piece('d', 0.5, 0.5)];
  const links = joins(pieces);
  assert.deepEqual(links.map((l) => `${l.a}-${l.b}-${l.along}`), ['a-b-z', 'a-c-x']);
  close(links[0].length, D);
  close(links[0].x, W / 2 + SEAM_M / 2);
  assert.equal(groupCount(pieces, links), 2);
  assert.equal(groupCount([]), 0);
  // Corners touching diagonally are not a join
  assert.equal(joins([piece('a', 0, 0), piece('b', W + SEAM_M, D + SEAM_M)]).length, 0);
});

test('a tapped module joins the right of the last one, then finds room', () => {
  assert.deepEqual(nextSpot(piece('a', 0, 0), [], { x: 0.1, z: 0 }), { x: 0.1, z: 0 });
  const first = [piece('a', 0, 0)];
  const spot = nextSpot(piece('b', 0, 0), first);
  close(spot.x, W + SEAM_M);
  close(spot.z, 0);
  const second = [...first, piece('b', spot.x, spot.z)];
  const third = nextSpot(piece('c', 0, 0), second);
  close(third.x, 2 * (W + SEAM_M));
  assert.ok(fits(piece('c', third.x, third.z), second));
});

test('bounds cover every case', () => {
  assert.equal(bounds([]), null);
  const b = bounds([piece('a', 0, 0), piece('b', W + SEAM_M, 0, 1)]);
  close(b.minX, -W / 2);
  close(b.maxX, W + SEAM_M + D / 2);
  close(b.d, D);
});
