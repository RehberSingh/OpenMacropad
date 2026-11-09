// Desktop-only features (firmware flashing). The website build compiles them
// out (__DESKTOP_APP__ is false), and they only start inside the Tauri shell.

export function isDesktopApp() {
  return __DESKTOP_APP__ && typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

// Runs once from main.js, after settings are set up
export async function setupDesktopFeatures() {
  if (!__DESKTOP_APP__) return;
  if (!isDesktopApp()) return;
  const { setupDevice } = await import('./index.js');
  setupDevice();
}
