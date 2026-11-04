// Loading screen and error display.
import { container, errorDisplay, loadingBar, loadingEl, loadingText } from '../core/dom.js';

export function setLoadingProgress(progress) {
  if (!loadingBar) return;
  const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
  loadingBar.style.width = `${pct}%`;
}

export function setLoading(visible, text) {
  if (text && loadingText) loadingText.textContent = text;
  if (visible) {
    container.classList.remove('ready');
  } else {
    setLoadingProgress(1);
    container.classList.add('ready');
  }
  loadingEl.classList.toggle('hidden', !visible);
}

export function showError(message) {
  const text = message instanceof Error ? message.message : String(message);
  console.error('[Macropad]', message);
  errorDisplay.textContent = text;
  errorDisplay.classList.add('visible');
}

function clearError() {
  errorDisplay.classList.remove('visible');
  errorDisplay.textContent = '';
}

// Runs once from main.js, in the original load order
export function setupLoading() {
  window.addEventListener('error', (event) => {
    showError(event.error?.message || event.message || 'Unknown error');
  });

  window.addEventListener('unhandledrejection', (event) => {
    showError(event.reason instanceof Error ? event.reason : String(event.reason));
  });
}
