import { currentModelId, loadedModels } from '../models/carousel.js';
import { state } from '../state.js';
import { hubAttachedIds } from '../hub/layout.js';
import { partStates } from '../models/interactive-parts.js';
import { controlRange, setControlOffset, subscribeControlValues } from '../interaction/control-values.js';
import { pressKey, releaseKey } from '../interaction/gestures.js';
import { setNodeHighlight } from './hover.js';
const inputs = new Map();
let subscribed = false;
export function updateAccessibleControls() {
  const host = document.getElementById('accessible-control-list');
  if (!host) return;
  host.replaceChildren();
  inputs.clear();
  if (!subscribed) {
    subscribeControlValues((node, part) => {
      const input = inputs.get(node);
      if (input) input.value = String(part.controlOffset * input.unitScale);
    });
    subscribed = true;
  }
  const records = state.hubConnected
    ? [...loadedModels.values()].filter((record) => hubAttachedIds.has(record.id))
    : [loadedModels.get(currentModelId)].filter(Boolean);
  records.forEach((record) => {
    record.interactiveNodes.forEach((node, name) => {
      const part = partStates.get(node);
      const type = part.definition.type;
      const label = document.createElement('label');
      label.textContent = `${record.id.replace(' Assembly', '')}: ${name} `;
      let input;
      if (type === 'key' || type === 'button') {
        input = document.createElement('button');
        input.type = 'button';
        input.textContent = `Press ${name}`;
        input.addEventListener('click', () => { pressKey(node, part); releaseKey(node, part); });
      } else {
        input = document.createElement('input');
        const [min, max] = controlRange(part.definition);
        const scale = type === 'fader' ? 1000 : 180 / Math.PI;
        input.unitScale = scale;
        input.type = type === 'encoder' ? 'number' : 'range';
        if (Number.isFinite(min)) { input.min = min * scale; input.max = max * scale; }
        input.step = type === 'encoder' ? 12 : type === 'fader' ? 0.5 : 1;
        input.value = String((part.controlOffset || 0) * scale);
        input.addEventListener('input', () => setControlOffset(node, part, input.valueAsNumber / scale));
        inputs.set(node, input);
      }
      input.setAttribute('aria-label', `${record.id}: ${name}${type === 'fader' ? ' offset in millimeters' : type === 'key' || type === 'button' ? '' : ' angle in degrees'}`);
      input.addEventListener('focus', () => setNodeHighlight(node, 0.42));
      input.addEventListener('blur', () => setNodeHighlight(node, 0));
      label.append(input);
      host.append(label);
    });
  });
}
