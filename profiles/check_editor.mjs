// Check that opening/saving these profiles in the current editor preserves gestures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tidyTriggers } from '../website/src/device/macros/catalog.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'catalog.json'), 'utf8'));
let checked = 0;
for (const row of catalog.profiles) {
  const pack = JSON.parse(fs.readFileSync(path.join(root, row.path), 'utf8'));
  for (const [platform, config] of Object.entries(pack.configs)) {
    for (const binding of config.profiles.at(-1).bindings) {
      const copy = structuredClone(binding);
      tidyTriggers(copy);
      assert.deepEqual(copy, binding, `${row.id}/${platform}/${binding.control}/${binding.layer}: editor changes gestures`);
      checked++;
    }
  }
}
console.log(`${checked} bindings survive the actual editor's trigger normalization unchanged.`);
