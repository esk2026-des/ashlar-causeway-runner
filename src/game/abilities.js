import { ABILITIES, MAGNET, SHIELD, BOOST, MULTI } from '../config.js';

/**
 * Relics go into a single slot and fire on E. Picking up a second relic fires
 * the held one if it is ready, so grabbing another never feels like a loss.
 */
export class Abilities {
  constructor(save, onStart, onEnd) {
    this.save = save;
    this.onStart = onStart;
    this.onEnd = onEnd;
    this.held = -1;
    this.time = new Float32Array(4); // seconds left while active
    this.cool = new Float32Array(4); // seconds until it can fire again
  }

  reset() {
    this.held = -1;
    this.time.fill(0);
    this.cool.fill(0);
  }

  value(i, key) {
    return ABILITIES[i][key][this.save.level(i)];
  }

  active(i) {
    return this.time[i] > 0;
  }

  collect(i) {
    if (this.held >= 0) this.activate();
    this.held = i;
  }

  activate() {
    const i = this.held;
    if (i < 0 || this.cool[i] > 0) return false;
    this.held = -1;
    this.time[i] = this.value(i, 'duration');
    this.cool[i] = this.time[i] + this.value(i, 'cooldown');
    this.onStart(i);
    return true;
  }

  end(i) {
    if (this.time[i] <= 0) return;
    this.time[i] = 0;
    this.cool[i] = this.value(i, 'cooldown');
    this.onEnd(i);
  }

  tick(dt) {
    for (let i = 0; i < 4; i++) {
      if (this.cool[i] > 0) this.cool[i] -= dt;
      if (this.time[i] > 0) {
        this.time[i] -= dt;
        if (this.time[i] <= 0) {
          this.time[i] = 0;
          this.onEnd(i);
        }
      }
    }
  }

  get radius() { return this.active(MAGNET) ? this.value(MAGNET, 'radius') : 0; }
  get shielded() { return this.active(SHIELD); }
  get boosting() { return this.active(BOOST); }
  get speed() { return this.active(BOOST) ? this.value(BOOST, 'speed') : 1; }
  get worth() { return this.active(MULTI) ? this.value(MULTI, 'tier') : 1; }
}
