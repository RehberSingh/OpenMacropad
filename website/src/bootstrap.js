// Keep startup errors visible even when renderer construction or imports fail.
import('./main.js').catch((error) => {
  console.error('[Macropad startup]', error);
  document.getElementById('loading')?.classList.add('hidden');
  const display = document.getElementById('error-display');
  display.hidden = false;
  display.textContent = `The viewer could not start: ${error.message || error}`;
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = 'Reload viewer';
  retry.addEventListener('click', () => window.location.reload());
  display.append(document.createElement('br'), retry);
});
