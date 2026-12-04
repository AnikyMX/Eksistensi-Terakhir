// Bingkai letterbox: area render selalu mengikuti rasio dari data/config/render.json.
export class Stage {
  constructor(container, { aspect, letterboxColor }) {
    this.container = container;
    this.ratio = aspect[0] / aspect[1];
    container.style.background = letterboxColor;
    this.frame = document.createElement('div');
    this.frame.className = 'stage-frame';
    container.appendChild(this.frame);
    this.width = 1;
    this.height = 1;
    this.listeners = [];
    this.#fit();
    new ResizeObserver(() => this.#fit()).observe(container);
  }

  onResize(fn) {
    this.listeners.push(fn);
    fn(this.width, this.height);
  }

  #fit() {
    const cw = this.container.clientWidth;
    const ch = this.container.clientHeight;
    const w = Math.max(1, Math.floor(Math.min(cw, ch * this.ratio)));
    const h = Math.max(1, Math.floor(w / this.ratio));
    Object.assign(this.frame.style, {
      width: `${w}px`,
      height: `${h}px`,
      left: `${Math.floor((cw - w) / 2)}px`,
      top: `${Math.floor((ch - h) / 2)}px`,
    });
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    for (const fn of this.listeners) fn(w, h);
  }
}
