import { SAVE_KEY, ABILITIES, MAX_LEVEL, COSTS, clamp } from '../config.js';

const fresh = () => ({
  banked: 0,
  bestDistance: 0,
  highScore: 0,
  levels: { magnet: 1, shield: 1, boost: 1, multiplier: 1 },
  settings: { muted: false, dof: true, fps: false, quality: 'auto' },
});

const whole = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** Progress and settings. Every change is written straight to localStorage. */
export class Save {
  constructor() {
    this.data = fresh();
    try {
      const raw = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (raw && typeof raw === 'object') {
        this.data.banked = whole(raw.banked);
        this.data.bestDistance = whole(raw.bestDistance);
        this.data.highScore = whole(raw.highScore);
        for (const a of ABILITIES) this.data.levels[a.id] = clamp(whole(raw.levels?.[a.id]), 1, MAX_LEVEL);
        for (const k of Object.keys(this.data.settings)) {
          if (typeof raw.settings?.[k] === typeof this.data.settings[k]) this.data.settings[k] = raw.settings[k];
        }
      }
    } catch {
      // Unreadable or blocked storage: play on with a fresh save.
    }
  }

  write() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.data));
    } catch {
      // Private mode or full storage: progress lasts for this visit only.
    }
  }

  /** Zero-based level, for indexing the ability tables. */
  level(index) {
    return this.data.levels[ABILITIES[index].id] - 1;
  }

  cost(index) {
    return COSTS[this.level(index)] ?? null;
  }

  buy(index) {
    const cost = this.cost(index);
    if (cost === null || this.data.banked < cost) return false;
    this.data.banked -= cost;
    this.data.levels[ABILITIES[index].id]++;
    this.write();
    return true;
  }

  bank(coins) {
    if (coins <= 0) return;
    this.data.banked += coins;
    this.write();
  }

  /** Records a finished run and reports which records it broke. */
  record(distance, score) {
    const best = { distance: distance > this.data.bestDistance, score: score > this.data.highScore };
    if (best.distance) this.data.bestDistance = distance;
    if (best.score) this.data.highScore = score;
    this.write();
    return best;
  }

  set(key, value) {
    this.data.settings[key] = value;
    this.write();
  }

  reset() {
    const { settings } = this.data;
    this.data = fresh();
    this.data.settings = settings;
    this.write();
  }
}
