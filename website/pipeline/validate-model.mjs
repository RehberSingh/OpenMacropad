// Structural gate; image comparisons remain required before adopting candidates.
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
const [input, output, partsPath] = process.argv.slice(2);
assert(input && output && partsPath, 'usage: validate-model.mjs input.glb candidate.glb parts.json');
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const [before, after] = await Promise.all([io.read(input), io.read(output)]);
const nodes = (doc) => new Map(doc.getRoot().listNodes().map((node) => [node.getName(), node]));
const original = nodes(before), candidate = nodes(after);
const parts = JSON.parse(await readFile(partsPath, 'utf8'));
for (const { name } of parts.interactive || []) assert(candidate.get(name)?.getMesh(), `Missing interactive mesh: ${name}`);
for (const [name, node] of original) {
  assert(candidate.has(name), `Removed named node: ${name}`);
  assert.deepEqual(candidate.get(name).listChildren().map((child) => child.getName()).sort(),
    node.listChildren().map((child) => child.getName()).sort(), `Changed hierarchy: ${name}`);
}
const protectedNodes = [...original].filter(([name]) => /^Layer_(BaseCase|Faceplate)/.test(name));
assert(protectedNodes.some(([name]) => name.startsWith('Layer_BaseCase')), 'Missing protected case');
assert(protectedNodes.some(([name]) => name.startsWith('Layer_Faceplate')), 'Missing protected faceplate');
for (const [name, node] of protectedNodes) {
  const a = node.getMesh()?.listPrimitives() || [], b = candidate.get(name).getMesh()?.listPrimitives() || [];
  assert.equal(a.length, b.length, `Changed protected primitive count: ${name}`);
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].getAttribute('POSITION').getCount(), b[i].getAttribute('POSITION').getCount(), `Changed protected vertices: ${name}`);
    assert.deepEqual(a[i].listSemantics().sort(), b[i].listSemantics().sort(), `Changed attributes: ${name}`);
    assert.equal(a[i].getMaterial()?.getName(), b[i].getMaterial()?.getName(), `Changed material: ${name}`);
  }
  const oldBounds = getBounds(node), newBounds = getBounds(candidate.get(name));
  for (const key of ['min', 'max']) for (let axis = 0; axis < 3; axis++) {
    assert(Math.abs(oldBounds[key][axis] - newBounds[key][axis]) < 0.00001, `Changed protected bounds: ${name}`);
  }
}
assert((await stat(output)).size > 0, 'Empty output');
console.log('Structural validation passed. Candidate still requires visual and interaction review.');
