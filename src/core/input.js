// Pemetaan tombol keyboard dari JSON (KeyboardEvent.code) ke aksi.
export class KeyBindings {
  constructor(target = window) {
    this.bindings = new Map();
    target.addEventListener('keydown', (e) => {
      if (e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const handlers = this.bindings.get(e.code);
      if (!handlers) return;
      e.preventDefault();
      for (const fn of handlers) fn(e);
    });
  }

  bind(codes, fn) {
    for (const code of [].concat(codes ?? [])) {
      if (!this.bindings.has(code)) this.bindings.set(code, []);
      this.bindings.get(code).push(fn);
    }
  }
}
