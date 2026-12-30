const SCALES = [1, 0.85, 0.72, 0.6, 0.5];
const WINDOW = 90;

/**
 * Keeps the frame rate at the display's refresh rate by trading resolution.
 * It learns the refresh interval from the fastest frames it sees, then steps
 * the render scale down when frames run late and back up when there is room.
 */
export class Quality {
  constructor(apply) {
    this.apply = apply;
    this.level = 0;
    this.auto = true;
    this.samples = new Float32Array(WINDOW);
    this.sorted = new Float32Array(WINDOW);
    this.n = 0;
    this.interval = 16.7;
    this.good = 0;
    this.patience = 5; // clean windows needed before trying a higher level
    this.fps = 0;
    this.ms = 0;
  }

  get scale() {
    return SCALES[this.level];
  }

  setMode(mode) {
    this.auto = mode === 'auto';
    this.level = mode === 'low' ? 3 : 0;
    this.n = 0;
    this.good = 0;
    this.apply(this.scale, mode);
  }

  frame(ms) {
    if (ms <= 0 || ms > 250) return; // tab switch or breakpoint
    this.ms += (ms - this.ms) * 0.08;
    this.fps = 1000 / this.ms;
    this.samples[this.n++] = ms;
    if (this.n < WINDOW) return;
    this.n = 0;
    this.sorted.set(this.samples);
    this.sorted.sort();
    const fast = this.sorted[Math.floor(WINDOW * 0.1)];
    this.interval = Math.min(this.interval, Math.max(fast, 1000 / 240));
    if (!this.auto) return;
    let sum = 0;
    for (let i = 0; i < WINDOW; i++) sum += this.samples[i];
    const mean = sum / WINDOW;
    if (mean > this.interval * 1.18 && this.level < SCALES.length - 1) {
      if (this.good > 0) this.patience = Math.min(this.patience * 2, 60);
      this.good = 0;
      this.level++;
      this.apply(this.scale, 'auto');
    } else if (mean < this.interval * 1.05 && this.level > 0) {
      if (++this.good >= this.patience) {
        this.good = 1;
        this.level--;
        this.apply(this.scale, 'auto');
      }
    }
  }
}
