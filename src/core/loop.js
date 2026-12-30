import { STEP, MAX_FRAME } from '../config.js';

/**
 * Fixed-timestep loop. The simulation always advances in 1/120 s steps, and
 * rendering interpolates between the last two, so 60, 120 and 144 Hz displays
 * all play the same game.
 */
export class Loop {
  constructor(step, render) {
    this.step = step;
    this.render = render;
    this.last = 0;
    this.acc = 0;
    this.rawMs = 0; // unclamped time since the previous frame
    this.cpuMs = 0; // smoothed main-thread cost of a frame
    this.tick = this.tick.bind(this);
  }

  start() {
    this.last = performance.now();
    requestAnimationFrame(this.tick);
  }

  tick(now) {
    requestAnimationFrame(this.tick);
    const t0 = performance.now();
    this.rawMs = now - this.last;
    this.last = now;
    const dt = Math.min(Math.max(this.rawMs / 1000, 0), MAX_FRAME);
    this.acc += dt;
    while (this.acc >= STEP) {
      this.step(STEP);
      this.acc -= STEP;
    }
    this.render(dt, this.acc / STEP);
    this.cpuMs += (performance.now() - t0 - this.cpuMs) * 0.08;
  }
}
