// Read once before frame writes; input handlers can refresh invalidated bounds.
let rect = null;
export function invalidateCanvasRect() { rect = null; }
export function getCanvasRect(canvas) { return rect || (rect = canvas.getBoundingClientRect()); }
export function setupViewport(canvas) {
  new ResizeObserver(invalidateCanvasRect).observe(canvas);
  window.addEventListener('resize', invalidateCanvasRect);
  window.addEventListener('scroll', invalidateCanvasRect, true);
  window.visualViewport?.addEventListener('resize', invalidateCanvasRect);
  window.visualViewport?.addEventListener('scroll', invalidateCanvasRect);
}
