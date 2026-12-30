// Every gameplay number lives here so the feel can be tuned in one place.

export const STEP = 1 / 120; // simulation step (s)
export const MAX_FRAME = 0.05; // longest frame the sim will try to catch up on (s)

export const LANE = 2.3; // lane width (m)
export const ROW = 3; // length of one floor row (m)
export const HALF_WIDTH = LANE * 1.5; // half of the causeway width
export const MODULE_ROWS = 8; // rows per track module
export const LEAD_IN = 3; // clear rows after a corner
export const LEAD_OUT = 4; // clear rows before a corner
export const VIEW_AHEAD = 175; // generate track until this far ahead (m)
export const KEEP_BEHIND = 28; // recycle a segment this far behind (m)

export const SPEED_MIN = 12.5;
export const SPEED_MAX = 27;
export const SPEED_RAMP = 2300; // metres over which speed closes ~63% of the range

// The late game. Past LATE_START the run never levels off: speed keeps climbing,
// ever more slowly, and hazards and the Warden get meaner towards LATE_FULL.
export const LATE_START = 3000; // m
export const LATE_FULL = 15000; // m
export const LATE_SPEED = 4.2; // extra m/s each time (distance past start + LATE_SCALE) grows by a factor of e
export const LATE_SCALE = 4000; // m

export const GRAVITY = 31;
export const JUMP_V = 11;
export const SLIDE_TIME = 0.68;
export const JUMP_BUFFER = 0.16;
export const COYOTE = 0.09;

export const THREAT_TIME = 6.5; // how long a stumble keeps the Warden close (s)
export const THREAT_TIME_LATE = 11; // the same, once the late game is in full swing (s)
export const GAP_HOME = 6.6; // Warden's usual distance behind the runner (m)
export const GAP_NEAR = 3.1; // distance after a stumble (m)
export const LEAD_MAX = 8; // extra distance earned by clean running (m)

export const MOOD_PHASE = 55; // seconds per lighting phase

export const SAVE_KEY = 'ashlar_save_v1';
export const MAX_LEVEL = 5;
export const COSTS = [150, 400, 900, 2000]; // price of level 2, 3, 4, 5

// Per-level tables. Index 0 is level 1.
export const ABILITIES = [
  {
    id: 'magnet',
    name: 'Coin Magnet',
    color: '#ff6f59',
    cooldown: [6, 6, 6, 6, 6],
    duration: [8, 10, 12, 14, 17],
    radius: [5, 6, 7.2, 8.6, 10],
    describe: (l) => `Pulls coins from ${ABILITIES[0].radius[l]} m away for ${ABILITIES[0].duration[l]} s`,
  },
  {
    id: 'shield',
    name: 'Aegis Shield',
    color: '#5fe3d0',
    cooldown: [22, 18, 14, 11, 8],
    duration: [10, 13, 16, 20, 25],
    describe: (l) => `Absorbs one crash within ${ABILITIES[1].duration[l]} s. Recharges in ${ABILITIES[1].cooldown[l]} s`,
  },
  {
    id: 'boost',
    name: 'Shadow Boost',
    color: '#a78bff',
    cooldown: [8, 8, 8, 8, 8],
    duration: [2.6, 3.1, 3.6, 4.2, 5],
    speed: [1.6, 1.7, 1.8, 1.95, 2.1],
    describe: (l) => `Runs through everything at ${ABILITIES[2].speed[l]}x speed for ${ABILITIES[2].duration[l]} s`,
  },
  {
    id: 'multiplier',
    name: 'Coin Multiplier',
    color: '#ffc64a',
    cooldown: [6, 6, 6, 6, 6],
    duration: [8, 10, 12, 14, 17],
    tier: [2, 2, 2, 3, 3],
    describe: (l) => `Coins count ${ABILITIES[3].tier[l]}x for ${ABILITIES[3].duration[l]} s`,
  },
];

export const MAGNET = 0;
export const SHIELD = 1;
export const BOOST = 2;
export const MULTI = 3;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Running speed at a distance, before boosts and stumbles (m/s). */
export const cruiseAt = (distance) =>
  SPEED_MIN + (SPEED_MAX - SPEED_MIN) * (1 - Math.exp(-distance / SPEED_RAMP))
  + LATE_SPEED * Math.log(1 + Math.max(0, distance - LATE_START) / LATE_SCALE);

/** How far into the late game a distance is: 0 up to LATE_START, 1 from LATE_FULL. */
export const lateAt = (distance) => clamp((distance - LATE_START) / (LATE_FULL - LATE_START), 0, 1);
