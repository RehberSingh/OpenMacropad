// A segmented control whose thumb glides between options on a spring easing.
export function bindSegmented(root, key, onChange) {
  const thumb = root.querySelector(".segmented-thumb");
  const buttons = [...root.querySelectorAll("button")];
  const place = (button) => {
    thumb.style.width = `${button.offsetWidth}px`;
    thumb.style.translate = `${button.offsetLeft}px 0`;
  };
  const set = (value) => {
    for (const b of buttons) {
      const on = b.dataset[key] === value;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
      if (on) place(b);
    }
  };
  buttons.forEach((b) =>
    b.addEventListener("click", () => {
      if (b.getAttribute("aria-checked") === "true") return;
      set(b.dataset[key]);
      onChange(b.dataset[key]);
    }),
  );
  root.addEventListener("keydown", (e) => {
    const i = buttons.findIndex((b) => b.getAttribute("aria-checked") === "true");
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = buttons[(i + step + buttons.length) % buttons.length];
    next.focus();
    next.click();
  });
  // Place the thumb without animating on first layout.
  thumb.style.transition = "none";
  requestAnimationFrame(() => {
    set(buttons.find((b) => b.getAttribute("aria-checked") === "true")?.dataset[key]);
    requestAnimationFrame(() => (thumb.style.transition = ""));
  });
  new ResizeObserver(() => {
    const on = buttons.find((b) => b.getAttribute("aria-checked") === "true");
    if (on) place(on);
  }).observe(root);
  return { set };
}
