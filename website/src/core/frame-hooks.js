// Work that must run once per rendered frame after the camera moved, such as
// HTML pinned to a 3D position (the desktop app's macro markers). The render
// loop in main.js calls runFrameHooks after drawing.

const hooks = new Set();

// Returns a function that removes the hook again
export function addFrameHook(hook) {
  hooks.add(hook);
  return () => hooks.delete(hook);
}

export function runFrameHooks(timeMs) {
  hooks.forEach((hook) => hook(timeMs));
}
