// Panel info di pojok bingkai (teks antarmuka, bukan konten cerita).
export class Hud {
  constructor(parent) {
    this.el = document.createElement('div');
    this.el.className = 'hud';
    parent.appendChild(this.el);
    this.lines = new Map();
  }

  set(key, text) {
    this.lines.set(key, text);
    this.el.textContent = [...this.lines.values()].filter(Boolean).join('\n');
  }

  toggle() {
    this.el.classList.toggle('hidden');
  }
}

const SYMBOLS = { Backquote: '`', BracketLeft: '[', BracketRight: ']', NumpadDecimal: 'Num.' };

export function keyLabel(codes) {
  return []
    .concat(codes)
    .map((c) => SYMBOLS[c] ?? c.replace(/^Digit/, '').replace(/^Key/, '').replace(/^Numpad/, 'Num'))
    .join('/');
}
