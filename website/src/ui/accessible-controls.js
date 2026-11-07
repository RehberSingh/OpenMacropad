import { currentModelId, loadedModels } from '../models/carousel.js';
import { state } from '../state.js';
import { hubAttachedIds } from '../hub/layout.js';
import { partStates } from '../models/interactive-parts.js';
import { controlRange, setControlOffset, subscribeControlValues } from '../interaction/control-values.js';
import { pressKey, releaseKey } from '../interaction/gestures.js';
import { setNodeHighlight } from './hover.js';

const inputs = new Map();
let subscribed = false;
const typeNames = { key: 'Key', button: 'Button', encoder: 'Encoder', pot: 'Potentiometer', fader: 'Fader' };
function controlName(definition) {
  const number = definition.name.match(/\d+$/)?.[0];
  return number ? `${typeNames[definition.type] || definition.type} ${number}` : definition.name.replace(/_/g, ' ');
}
function displayValue(value, type) {
  return `${Number(value.toFixed(1))}${type === 'fader' ? ' mm' : '°'}`;
}
function updateInput(node, part) {
  const field = inputs.get(node);
  if (!field) return;
  const value = field.toDisplay(part.controlOffset || 0);
  field.input.value = String(Number(value.toFixed(3)));
  field.output.value = displayValue(value, part.definition.type);
  if (field.input.type === 'range') field.input.setAttribute('aria-valuetext', field.output.value);
}
function makeValueControl(record, node, part) {
  const { definition } = part;
  const name = controlName(definition);
  const type = definition.type;
  const [min, max] = controlRange(definition);
  const scale = type === 'fader' ? 1000 : 180 / Math.PI;
  const origin = type === 'fader' ? -min * scale : 0;
  const row = document.createElement('div');
  row.className = 'control-row';
  const heading = document.createElement('div');
  heading.className = 'control-row-heading';
  const label = document.createElement('label');
  const id = `model-control-${record.index}-${definition.name.replace(/[^\w-]/g, '-')}`;
  label.htmlFor = id;
  label.textContent = name;
  const output = document.createElement('output');
  output.className = 'control-reading';
  output.htmlFor = id;
  heading.append(label, output);
  const input = document.createElement('input');
  input.id = id;
  input.type = type === 'encoder' ? 'number' : 'range';
  input.setAttribute('aria-label', `${record.id}: ${name} ${type === 'fader' ? 'position in millimeters' : 'angle in degrees'}`);
  input.step = type === 'encoder' ? 12 : type === 'fader' ? 0.5 : 1;
  if (Number.isFinite(min)) {
    input.min = min * scale + origin;
    input.max = max * scale + origin;
  }
  input.addEventListener('input', () => setControlOffset(node, part, (input.valueAsNumber - origin) / scale));
  input.addEventListener('focus', () => setNodeHighlight(node, 0.42));
  input.addEventListener('blur', () => { setNodeHighlight(node, 0); updateInput(node, part); });
  inputs.set(node, { input, output, toDisplay: (offset) => offset * scale + origin });
  updateInput(node, part);
  row.append(heading);
  if (type === 'encoder') {
    const stepper = document.createElement('div');
    stepper.className = 'control-stepper';
    const buttons = [-1, 1].map((direction) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = direction < 0 ? '−' : '+';
      button.setAttribute('aria-label', `${direction < 0 ? 'Decrease' : 'Increase'} ${name} on ${record.id}`);
      button.addEventListener('click', () => setControlOffset(node, part, (part.controlOffset || 0) + direction * 12 * Math.PI / 180));
      return button;
    });
    stepper.append(buttons[0], input, buttons[1]);
    row.append(stepper);
  } else {
    const limits = document.createElement('div');
    limits.className = 'control-limits';
    for (const value of [Number(input.min), Number(input.max)]) {
      const text = document.createElement('span');
      text.textContent = displayValue(value, type);
      limits.append(text);
    }
    row.append(input, limits);
  }
  return row;
}

export function updateAccessibleControls() {
  const host = document.getElementById('accessible-control-list');
  if (!host) return;
  host.replaceChildren();
  inputs.clear();
  if (!state.debugMode) return;
  if (!subscribed) {
    subscribeControlValues(updateInput);
    host.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        const panel = host.closest('details');
        panel.open = false;
        panel.querySelector('summary').focus();
      }
    });
    subscribed = true;
  }
  const records = state.hubConnected
    ? [...loadedModels.values()].filter((record) => hubAttachedIds.has(record.id))
    : [loadedModels.get(currentModelId)].filter(Boolean);
  for (const record of records) {
    const group = document.createElement('section');
    group.className = 'control-module';
    const title = document.createElement('h3');
    title.textContent = record.id.replace(' Assembly', '');
    const count = document.createElement('span');
    count.className = 'control-count';
    count.textContent = `${record.interactiveNodes.size} inputs`;
    title.append(count);
    group.append(title);
    const keys = document.createElement('div');
    keys.className = 'control-key-grid';
    const values = document.createElement('div');
    values.className = 'control-value-list';
    record.interactiveNodes.forEach((node) => {
      const part = partStates.get(node);
      if (part.definition.type === 'key' || part.definition.type === 'button') {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'control-key';
        button.textContent = controlName(part.definition);
        button.setAttribute('aria-label', `${record.id}: Press ${controlName(part.definition)}`);
        button.title = part.definition.switchLabel || 'Click to press';
        button.addEventListener('click', () => { pressKey(node, part); releaseKey(node, part); });
        button.addEventListener('focus', () => setNodeHighlight(node, 0.42));
        button.addEventListener('blur', () => setNodeHighlight(node, 0));
        keys.append(button);
      } else values.append(makeValueControl(record, node, part));
    });
    if (keys.childElementCount) group.append(keys);
    if (values.childElementCount) group.append(values);
    host.append(group);
  }
}
