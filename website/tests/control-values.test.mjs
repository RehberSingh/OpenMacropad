import test from 'node:test';
import assert from 'node:assert/strict';
import { controlRange, setControlOffset } from '../src/interaction/control-values.js';
const part = (type, motion) => ({ definition: { type, motion }, basePosition: { x: 0.2, y: 0.1, z: 0 }, baseRotationY: 0.3 });
test('repeated fader adjustments retain immutable origins and 60 mm stops', () => {
  const state = part('fader', { axis: 'x', travel_mm: 60 });
  const node = { position: { ...state.basePosition } };
  setControlOffset(node, state, 0.02);
  setControlOffset(node, state, state.controlOffset + 0.02);
  assert.equal(state.controlOffset, 0.03);
  assert.equal(node.position.x, 0.23);
  setControlOffset(node, state, -1);
  assert.equal(node.position.x, 0.17);
  assert.equal(state.basePosition.x, 0.2);
});
test('pot offsets clamp across drags while encoders keep rotating', () => {
  const state = part('pot', { limit_deg: [-150, 150] });
  const node = { rotation: { y: 0.3 } };
  setControlOffset(node, state, 1);
  setControlOffset(node, state, state.controlOffset + 20);
  assert.equal(state.controlOffset, 150 * Math.PI / 180);
  assert.equal(state.baseRotationY, 0.3);
  state.definition.type = 'encoder';
  setControlOffset(node, state, 20 * Math.PI);
  assert.equal(state.controlOffset, 20 * Math.PI);
  assert.deepEqual(controlRange(state.definition), [-Infinity, Infinity]);
  setControlOffset(node, state, NaN);
  assert.equal(state.controlOffset, 20 * Math.PI);
});
