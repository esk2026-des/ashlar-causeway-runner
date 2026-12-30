/**
 * The choreography, as code. It compiles to the same on-disk
 * state JSON that Theatre.js Studio exports, so you can edit keyframes in
 * Studio, export, and pass that file to getProject() instead (see README).
 *
 * All clips share one 40 s timeline and each owns a slice of it:
 */
export const CLIPS = {
  intro: [0, 3.2],
  jump: [4, 4.6],
  land: [5, 5.4],
  corner: [6, 6.65],
  stumble: [7, 7.85],
  lunge: [8, 9.7],
  boostIn: [11, 11.5],
  boostOut: [11.5, 12.3],
  catch: [13, 15.4],
  mood: [20, 23], // 20 golden hour, 21 sunset, 22 torchlit night, 23 golden hour again
};

const EASE = {
  linear: [0.33, 0.33, 0.67, 0.67],
  inOut: [0.45, 0, 0.55, 1],
  out: [0.16, 0.84, 0.44, 1],
  in: [0.55, 0, 0.85, 0.36],
  back: [0.34, 1.56, 0.64, 1],
};

const rgb = (hex) => ({ r: ((hex >> 16) & 255) / 255, g: ((hex >> 8) & 255) / 255, b: (hex & 255) / 255, a: 1 });

let uid = 0;
const id = (p) => `${p}${(uid++).toString(36).padStart(6, '0')}`;

/** keys: [time, value, easeToNext?][] */
function track(name, keys) {
  return {
    type: 'BasicKeyframedTrack',
    __debugName: name,
    keyframes: keys.map(([position, value], i) => {
      const into = i > 0 ? EASE[keys[i - 1][2] ?? 'inOut'] : EASE.inOut;
      const from = EASE[keys[i][2] ?? 'inOut'];
      return { id: id('k'), position, connectedRight: true, handles: [into[2], into[3], from[0], from[1]], value };
    }),
  };
}

function object(props) {
  const trackData = {};
  const trackIdByPropPath = {};
  for (const [prop, keys] of Object.entries(props)) {
    const t = id('t');
    trackData[t] = track(prop, keys);
    trackIdByPropPath[JSON.stringify([prop])] = t;
  }
  return { trackData, trackIdByPropPath };
}

const c = (...hex) => hex.map((h, i) => [20 + i, rgb(h)]);
const n = (...v) => v.map((x, i) => [20 + i, x]);

const tracksByObject = {
  // Offsets from the running camera, in metres. All reach zero, so the swoop
  // lands exactly on the over-the-shoulder view wherever the runner is.
  'Intro Camera': object({
    side: [[0, 2.6, 'inOut'], [1.2, 4.1, 'inOut'], [3.2, 0]],
    height: [[0, -2.35, 'inOut'], [1.4, 0.4, 'inOut'], [3.2, 0]],
    back: [[0, -10.6, 'inOut'], [1.5, -3.2, 'inOut'], [3.2, 0]],
    lookSide: [[0, 1.75], [1.5, 0.2], [3.2, 0]],
    lookHeight: [[0, 0.55], [3.0, 0]],
    lookAhead: [[0, -7.6, 'inOut'], [2.1, -1.2, 'out'], [3.2, 0]],
    fov: [[0, -20, 'inOut'], [1.7, 7, 'inOut'], [3.2, 0]],
  }),
  'Runner Body': object({
    // jump: a two-frame crouch, then a long stretch. land: squash, overshoot, settle.
    squash: [[4, 0, 'out'], [4.05, 0.13, 'out'], [4.16, -0.1, 'inOut'], [4.6, 0], [5, 0, 'out'], [5.07, 0.2, 'out'], [5.22, -0.05, 'inOut'], [5.4, 0]],
    stretch: [[4, 0, 'out'], [4.05, -0.2, 'out'], [4.16, 0.2, 'inOut'], [4.6, 0], [5, 0, 'out'], [5.07, -0.27, 'out'], [5.22, 0.07, 'inOut'], [5.4, 0]],
    crouch: [[4, 0, 'out'], [4.05, 0.7, 'out'], [4.18, 0], [5, 0, 'out'], [5.08, 0.8, 'out'], [5.36, 0], [7, 0, 'out'], [7.12, 0.75, 'inOut'], [7.7, 0]],
    pitch: [[4, 0], [4.1, -0.12], [4.6, 0], [7, 0, 'out'], [7.1, 0.75, 'inOut'], [7.75, 0]],
  }),
  'Corner Bank': object({
    roll: [[6, 0, 'out'], [6.16, 7.5, 'inOut'], [6.65, 0]], // degrees, mirrored by turn direction
    dip: [[6, 0, 'out'], [6.18, -0.32, 'inOut'], [6.65, 0]],
    fov: [[6, 0, 'out'], [6.2, 4, 'inOut'], [6.65, 0]],
  }),
  'Stumble Shake': object({
    shake: [[7, 0, 'linear'], [7.03, 1, 'out'], [7.85, 0]],
    dip: [[7, 0, 'out'], [7.09, -0.42, 'inOut'], [7.5, 0.05], [7.85, 0]],
    flash: [[7, 0, 'linear'], [7.03, 1, 'out'], [7.6, 0]],
  }),
  'Warden Lunge': object({
    reach: [[8, 0], [8.35, 0.1, 'in'], [8.62, 1, 'out'], [9.0, 0.85, 'inOut'], [9.7, 0], [13, 0], [13.45, 0, 'in'], [13.75, 1]],
    rise: [[8, 0, 'out'], [8.3, 1], [8.85, 0.8, 'inOut'], [9.5, 0], [13, 0, 'out'], [13.4, 1]],
    jaw: [[8, 0, 'out'], [8.25, 1], [9.1, 0.9], [9.6, 0], [13, 0, 'out'], [13.3, 1], [15.4, 0.5]],
    flare: [[8, 0, 'out'], [8.3, 1, 'inOut'], [9.7, 0], [13, 0, 'out'], [13.5, 1.4], [15.4, 0.7]],
    close: [[8, 0, 'inOut'], [8.62, 1.15, 'inOut'], [9.7, 0], [13, 0], [13.45, 0.1, 'in'], [13.78, 1]],
    cameraBack: [[8, 0, 'out'], [8.4, 1.5, 'inOut'], [9.7, 0]],
    aberration: [[8, 0, 'out'], [8.6, 1, 'out'], [9.6, 0], [13, 0], [13.75, 1.6, 'out'], [15.2, 0.35]],
  }),
  'Boost Warp': object({
    fov: [[11, 0, 'back'], [11.5, 25, 'inOut'], [12.3, 0]],
    aberration: [[11, 0, 'out'], [11.14, 2.4, 'out'], [11.5, 1, 'inOut'], [12.3, 0]],
    rush: [[11, 0, 'out'], [11.35, 1, 'inOut'], [12.3, 0]],
    cameraBack: [[11, 0, 'inOut'], [11.5, -1.3, 'inOut'], [12.3, 0]],
  }),
  'Catch Camera': object({
    orbit: [[13, 0, 'inOut'], [14.3, 128, 'out'], [15.4, 142]], // degrees around the runner
    distance: [[13, 0, 'inOut'], [14.2, -2.1, 'out'], [15.4, -2.5]],
    height: [[13, 0, 'inOut'], [14.2, -2.35, 'out'], [15.4, -2.5]],
    shake: [[13, 0], [13.72, 0, 'linear'], [13.78, 1.3, 'out'], [14.8, 0]],
    fade: [[13, 0], [14.5, 0, 'inOut'], [15.4, 0.55]],
  }),
  Mood: object({
    sun: c(0xffdcae, 0xff9355, 0xa3c4ff, 0xffdcae),
    zenith: c(0x5c93b3, 0x4a3f78, 0x0c1530, 0x5c93b3),
    horizon: c(0xe9c39a, 0xd9715a, 0x25395a, 0xe9c39a),
    haze: c(0xffe3b0, 0xffa45c, 0x6f97cf, 0xffe3b0),
    ambientSky: c(0xb9d3de, 0xa88cb8, 0x5f7db8, 0xb9d3de),
    ambientGround: c(0x9a7656, 0x8a4a48, 0x33405f, 0x9a7656),
    sunIntensity: n(3.5, 3.0, 1.15, 3.5),
    ambient: n(1.15, 1.05, 0.95, 1.15),
    sunElevation: n(31, 15, 40, 31),
    sunAzimuth: n(38, 24, -34, 38),
    fogDensity: n(0.0098, 0.0118, 0.0132, 0.0098),
    shafts: n(0.55, 0.7, 0.3, 0.55),
    torches: n(0.35, 0.8, 1.5, 0.35),
    stars: n(0, 0.12, 1.3, 0),
    exposure: n(0.92, 0.95, 1.12, 0.92),
  }),
};

export const SHEET = 'AshlarRunner';

export const state = {
  sheetsById: {
    [SHEET]: {
      staticOverrides: { byObject: {} },
      sequence: { type: 'PositionalSequence', length: 40, subUnitsPerUnit: 30, tracksByObject },
    },
  },
  definitionVersion: '0.4.0',
  revisionHistory: ['ashlar-0001'],
};
