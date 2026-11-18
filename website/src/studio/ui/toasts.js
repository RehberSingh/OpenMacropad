// Short confirmations with an optional action (usually Undo). One at a time:
// a new toast replaces the current one in place instead of stacking.
export class Toasts {
  constructor(root) {
    this.root = root;
    this.current = null;
  }
  show(text, { action, onAction, tone = "", timeout = 4200 } = {}) {
    this.dismiss();
    const el = document.createElement("div");
    el.className = "toast";
    el.dataset.tone = tone;
    el.setAttribute("role", "status");
    const label = document.createElement("span");
    label.textContent = text;
    el.append(label);
    if (action) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = action;
      button.addEventListener("click", () => {
        onAction?.();
        this.dismiss();
      });
      el.append(button);
    }
    this.root.append(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("in")));
    let timer = setTimeout(() => this.dismiss(el), timeout);
    el.addEventListener("pointerenter", () => clearTimeout(timer));
    el.addEventListener("pointerleave", () => (timer = setTimeout(() => this.dismiss(el), 1800)));
    this.current = el;
  }
  dismiss(el = this.current) {
    if (!el) return;
    if (el === this.current) this.current = null;
    el.classList.remove("in");
    el.classList.add("out");
    setTimeout(() => el.remove(), 320);
  }
}
