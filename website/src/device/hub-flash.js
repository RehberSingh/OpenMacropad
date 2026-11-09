// Installing hub firmware on the Pico. The toast and the flash panel both show
// the same job, so it lives here.
import { devices } from './devices.js';

const listeners = new Set();
// { state: 'idle' | 'running' | 'done' | 'failed', step, overall, message }
export const hubJob = { state: 'idle', step: null, overall: 0, message: '' };
const WEIGHTS = { reboot: 0.15, program: 0.6, verify: 0.17, reset: 0.08 };

export function onHubJobChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit() {
  listeners.forEach((listener) => listener(hubJob));
}

export function hubImage() {
  return devices.hub.source?.images().hub || null;
}

// Whether the connected Pico needs the bundled firmware
export function hubNeedsInstall() {
  const image = hubImage();
  if (devices.hub.state === 'bootsel') return Boolean(image);
  return devices.hub.state === 'running' && Boolean(image) && devices.hub.version !== image.version;
}

export async function startHubFlash(onLog = () => {}) {
  const { source } = devices.hub;
  if (!source || hubJob.state === 'running') return;
  const version = hubImage()?.version;
  const steps = devices.hub.state === 'bootsel' ? ['program', 'verify', 'reset'] : ['reboot', 'program', 'verify', 'reset'];
  const total = steps.reduce((sum, step) => sum + WEIGHTS[step], 0);
  Object.assign(hubJob, { state: 'running', step: steps[0], overall: 0, message: '' });
  emit();
  try {
    await source.flashHub({
      onProgress: ({ step, fraction }) => {
        const before = steps.slice(0, steps.indexOf(step)).reduce((sum, name) => sum + WEIGHTS[name], 0);
        Object.assign(hubJob, { step, overall: Math.min(1, (before + WEIGHTS[step] * fraction) / total) });
        emit();
      },
      onLog,
    });
    Object.assign(hubJob, { state: 'done', overall: 1, message: `Hub v${version ?? 'unknown'} installed` });
  } catch (error) {
    Object.assign(hubJob, { state: 'failed', message: error.message });
  }
  emit();
}

export function resetHubJob() {
  if (hubJob.state === 'running') return;
  Object.assign(hubJob, { state: 'idle', step: null, overall: 0, message: '' });
  emit();
}
