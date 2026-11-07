// Values are offsets from immutable mechanical origins, shared by all inputs.
const listeners = new Set();
export function subscribeControlValues(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export function controlRange(definition) {
  if (definition.type === 'fader') {
    const half = (definition.motion?.travel_mm ?? 60) / 2000;
    return [-half, half];
  }
  if (definition.type === 'pot') {
    const [min, max] = definition.motion?.limit_deg || [-150, 150];
    const half = (max - min) * Math.PI / 360;
    return [-half, half];
  }
  return [-Infinity, Infinity];
}
export function setControlOffset(node, part, value) {
  if (!Number.isFinite(value)) return;
  const [min, max] = controlRange(part.definition);
  part.controlOffset = Math.max(min, Math.min(max, value));
  if (part.definition.type === 'fader') {
    const motionAxis = part.definition.motion?.axis || '-y';
    const axis = motionAxis.replace(/^[+-]/, '').replace('up', 'y');
    node.position[axis] = part.basePosition[axis] + (motionAxis.startsWith('-') ? -1 : 1) * part.controlOffset;
  } else node.rotation.y = part.baseRotationY + part.controlOffset;
  listeners.forEach((listener) => listener(node, part));
}
