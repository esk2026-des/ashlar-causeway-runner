import * as THREE from 'three';
import {
  LANE, ROW, HALF_WIDTH, MODULE_ROWS, LEAD_IN, LEAD_OUT, VIEW_AHEAD, KEEP_BEHIND, clamp, lerp, lateAt,
} from '../config.js';
import { InstancePool } from '../render/instances.js';
import * as kit from '../render/geometry.js';

export const NONE = 0;
export const HURDLE = 1; // jump over
export const BEAM = 2; // slide under
export const BLOCK = 3; // go around

const FULL = 0b111;
const SCENERY = ['tree', 'stack'];
const MAX_ROWS = 64;
const MAX_OBS = 48;
const MAX_COINS = 200;
const DIR_X = [0, 1, 0, -1];
const DIR_Z = [-1, 0, 1, 0];

const rnd = Math.random;
const chance = (p) => rnd() < p;
const pick = (n) => Math.floor(rnd() * n);

/** One straight run between two corners. Pooled and rebuilt in place, never reallocated. */
class Segment {
  constructor(pools) {
    this.floor = new Uint8Array(MAX_ROWS); // bit per lane
    this.style = new Uint8Array(MAX_ROWS); // module type of each row
    this.oType = new Uint8Array(MAX_OBS);
    this.oD = new Float32Array(MAX_OBS);
    this.oX = new Float32Array(MAX_OBS);
    this.oSlot = new Int16Array(MAX_OBS);
    this.oBlob = new Int16Array(MAX_OBS);
    this.cD = new Float32Array(MAX_COINS);
    this.cX = new Float32Array(MAX_COINS);
    this.cY = new Float32Array(MAX_COINS);
    this.cSlot = new Int16Array(MAX_COINS);
    this.cState = new Uint8Array(MAX_COINS); // 0 gone, 1 waiting, 2 flying to the runner
    this.tX = new Float32Array(16); // torch positions, world space
    this.tZ = new Float32Array(16);
    this.used = new Uint16Array(pools);
    this.relic = { type: -1, d: 0, x: 0, slot: -1 };
  }

  x(d, side) { return this.ox + this.fx * d + this.rx * side; }
  z(d, side) { return this.oz + this.fz * d + this.rz * side; }
}

const STRAIGHT = 0;
const COLONNADE = 1;
const LEDGE = 2;
const BRIDGE = 3;
export const TUNNEL = 4;

export class Track {
  constructor(scene, mats) {
    const p = (name, geo, mat, cap, o) => new InstancePool(name, geo, mat, cap, o);
    const cast = { cast: true, receive: true };
    const receive = { receive: true };
    // Only pieces whose shadows fall across the path cast one: each caster is a second draw.
    this.pools = [
      p('slab', kit.slab(), mats.paving, 600, receive),
      p('curb', kit.curb(), mats.stone, 250, receive),
      p('pier', kit.pier(), mats.stone, 60),
      p('pillar', kit.pillar(), mats.stone, 60, cast),
      p('arch', kit.arch(), mats.stone, 24, cast),
      p('tunnel', kit.tunnel(), mats.stone, 60, cast),
      p('hurdle', kit.hurdle(), mats.stone, 48, receive),
      p('beam', kit.beam(), mats.stone, 14, cast),
      p('blocker', kit.blocker(), mats.stone, 48, cast),
      p('endWall', kit.endWall(), mats.stone, 10, receive),
      p('brazier', kit.brazier(), mats.stone, 40, receive),
      p('tree', kit.tree(), mats.foliage, 54, receive),
      p('stack', kit.stack(), mats.stone, 28),
      p('coin', kit.coin(), mats.coin, 320),
      p('relic', kit.relic(), mats.relic, 6),
      p('flame', kit.flamePlane(), mats.flame, 40, { order: 20 }),
      p('shaft', kit.shaftCone(), mats.shaft, 36, { order: 22 }),
      p('blob', kit.blobPlane(), mats.blob, 84, { order: 10, extra: 2 }),
    ];
    this.id = {};
    this.pools.forEach((pool, i) => {
      this.id[pool.mesh.name] = i;
      scene.add(pool.mesh);
    });
    const relics = this.pools[this.id.relic];
    this.relicType = new THREE.InstancedBufferAttribute(new Float32Array(relics.capacity), 1);
    relics.mesh.geometry.setAttribute('aType', this.relicType);

    this.free = [];
    for (let i = 0; i < 8; i++) this.free.push(new Segment(this.pools.length));
    this.live = []; // oldest first
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.pos = new THREE.Vector3();
    this.scl = new THREE.Vector3();
  }

  // Instance placement, in the segment's own frame: d along, side across, y up.
  put(seg, name, d, side, y, yaw = 0, sx = 1, sy = sx, sz = sx, pitch = 0, roll = 0) {
    const i = this.id[name];
    this.e.set(pitch, yaw - (seg.dir * Math.PI) / 2, roll, 'YXZ');
    this.m.compose(this.pos.set(seg.x(d, side), y, seg.z(d, side)), this.q.setFromEuler(this.e), this.scl.set(sx, sy, sz));
    const slot = this.pools[i].alloc(this.m);
    if (slot >= 0) seg.used[i]++;
    return slot;
  }

  /** Contact shadow under a character, kept in the two slots past the end of the ring. */
  groundShadow(i, p, radius) {
    const pool = this.pools[this.id.blob];
    this.m.makeScale(radius, 1, radius).setPosition(p.x, 0.03, p.z);
    pool.set(pool.capacity + i, this.m);
  }

  /** Moves a coin that is flying to the runner. */
  moveCoin(seg, i) {
    const slot = seg.cSlot[i];
    if (slot < 0) return;
    this.m.makeTranslation(seg.x(seg.cD[i], seg.cX[i]), seg.cY[i], seg.z(seg.cD[i], seg.cX[i]));
    this.pools[this.id.coin].set(slot, this.m);
  }

  hide(name, slot) {
    this.pools[this.id[name]].hide(slot);
  }

  reset() {
    while (this.live.length) this.recycle();
    this.lastTurn = 0;
    this.sameTurns = 0;
    this.lastModule = STRAIGHT;
    this.lastCombo = false;
    this.endsInJump = false; // the module just laid leaves the runner in the air
    this.built = 0; // metres generated so far
    this.untilRelic = 90;
    this.lane = 1;
    this.addSegment(0, 0, 0, 12.5, true);
  }

  recycle() {
    const seg = this.live.shift();
    for (let i = 0; i < seg.used.length; i++) {
      this.pools[i].release(seg.used[i]);
      seg.used[i] = 0;
    }
    this.free.push(seg);
  }

  /** Keeps the live window around the runner. Returns how many segments were retired. */
  update(current, d, speed) {
    let gone = 0;
    if (current > 0 && d > KEEP_BEHIND) {
      this.recycle();
      gone = 1;
    }
    let ahead = -d;
    for (let i = current - gone; i < this.live.length; i++) ahead += this.live[i].len;
    if (ahead < VIEW_AHEAD && this.free.length) {
      const last = this.live[this.live.length - 1];
      const dir = (last.dir + last.turn + 4) % 4;
      this.addSegment(last.ox + last.fx * last.len, last.oz + last.fz * last.len, dir, speed, false);
    }
    return gone;
  }

  flush() {
    for (let i = 0; i < this.pools.length; i++) this.pools[i].flush();
  }

  /** Picks an exit that cannot run back into track that is still alive. */
  chooseTurn(seg) {
    let turn = chance(0.5) ? 1 : -1;
    if (turn === this.lastTurn && this.sameTurns >= 2) turn = -turn;
    const ex = seg.ox + seg.fx * seg.len;
    const ez = seg.oz + seg.fz * seg.len;
    if (this.blocked(seg, ex, ez, turn)) turn = -turn;
    this.sameTurns = turn === this.lastTurn ? this.sameTurns + 1 : 1;
    this.lastTurn = turn;
    return turn;
  }

  blocked(from, ex, ez, turn) {
    const dir = (from.dir + turn + 4) % 4;
    const far = 175;
    const pad = 16;
    const x1 = Math.min(ex, ex + DIR_X[dir] * far) - pad;
    const x2 = Math.max(ex, ex + DIR_X[dir] * far) + pad;
    const z1 = Math.min(ez, ez + DIR_Z[dir] * far) - pad;
    const z2 = Math.max(ez, ez + DIR_Z[dir] * far) + pad;
    for (const s of this.live) {
      if (s === from) continue;
      const sx = s.ox + s.fx * s.len;
      const sz = s.oz + s.fz * s.len;
      if (Math.max(s.ox, sx) > x1 && Math.min(s.ox, sx) < x2 && Math.max(s.oz, sz) > z1 && Math.min(s.oz, sz) < z2) return true;
    }
    return false;
  }

  addSegment(ox, oz, dir, speed, first) {
    const seg = this.free.pop();
    const modules = first ? 4 : 2 + pick(speed > 19 ? 4 : 3);
    seg.dir = dir;
    seg.fx = DIR_X[dir];
    seg.fz = DIR_Z[dir];
    seg.rx = DIR_X[(dir + 1) % 4];
    seg.rz = DIR_Z[(dir + 1) % 4];
    seg.ox = ox;
    seg.oz = oz;
    seg.rows = LEAD_IN + modules * MODULE_ROWS + LEAD_OUT;
    seg.len = HALF_WIDTH * 2 + seg.rows * ROW;
    seg.nObs = 0;
    seg.nCoins = 0;
    seg.nTorch = 0;
    seg.relic.type = -1;
    seg.floor.fill(FULL);
    seg.style.fill(STRAIGHT);
    seg.turn = this.chooseTurn(seg);

    // Clear scenery that stands where this run is about to go.
    const pad = 6.5;
    const x2 = ox + seg.fx * seg.len;
    const z2 = oz + seg.fz * seg.len;
    for (const name of SCENERY) {
      this.pools[this.id[name]].clearBox(Math.min(ox, x2) - pad, Math.max(ox, x2) + pad, Math.min(oz, z2) - pad, Math.max(oz, z2) + pad);
    }

    this.endsInJump = false; // a corner is room enough to land
    for (let m = 0; m < modules; m++) {
      const row = LEAD_IN + m * MODULE_ROWS;
      const type = first && m < 2 ? m : this.chooseModule(speed);
      seg.style.fill(type, row, row + MODULE_ROWS);
      this.fillModule(seg, row, type, speed, first && m < 2);
      this.lastModule = type;
    }
    this.dress(seg, first);
    this.placeRelic(seg);
    this.built += seg.len;
    this.live.push(seg);
    return seg;
  }

  chooseModule(speed) {
    const hard = clamp((speed - 12.5) / 10, 0, 1);
    const w = [2.2 - hard, 1.7, 0.9 + hard * 0.8, 1.1 + hard * 0.8, 1.1];
    // A fast jump covers most of a module, so leave room to land before the next one.
    if (this.endsInJump && lateAt(this.built) > 0) w[BRIDGE] = 0;
    let total = 0;
    for (let i = 0; i < w.length; i++) {
      if (i === this.lastModule) w[i] *= 0.25;
      total += w[i];
    }
    let r = rnd() * total;
    for (let i = 0; i < w.length; i++) if ((r -= w[i]) <= 0) return i;
    return STRAIGHT;
  }

  rowD(row) {
    return HALF_WIDTH + (row + 0.5) * ROW;
  }

  /**
   * Lays out one 24 m module. Hazards sit at rows 2 and 6 at low speed and only
   * at row 4 at high speed, which keeps the reaction window near one second.
   */
  fillModule(seg, row, type, speed, calm) {
    const fast = speed > 17;
    const late = lateAt(this.built);
    const n = calm ? 0 : fast ? 1 : 2;
    const landing = late > 0 && this.endsInJump; // no second jump straight after one
    this.endsInJump = false;
    const at = (i) => row + (fast ? 4 : 2 + i * 4);
    const from = this.lane;
    // Never two combos in a row, so each one is followed by room to recover.
    const combo = late > 0 && type !== LEDGE && type !== BRIDGE && !this.lastCombo && chance(0.15 + late * 0.6);
    this.lastCombo = combo;
    if (combo) {
      this.combo(seg, row, landing);
      return;
    }

    if (type === LEDGE) {
      // The path narrows to two lanes, sometimes to one, then opens out again.
      const side = chance(0.5) ? 0 : 2; // lane that falls away
      const two = FULL & ~(1 << side);
      const single = speed > 15 && chance(0.55);
      const keep = single ? (chance(0.5) ? 1 : 2 - side) : 1;
      for (let r = 1; r < 7; r++) seg.floor[row + r] = single && r >= 4 ? 1 << keep : two;
      this.lane = keep;
      this.coinPath(seg, this.rowD(row) - 1, this.rowD(row + 3), from, keep);
      if (!single && !calm) {
        const r = row + 5;
        if (chance(0.5)) {
          this.endsInJump = true;
          for (let l = 0; l < 3; l++) if (two & (1 << l)) this.obstacle(seg, HURDLE, r, l);
          this.coinArc(seg, this.rowD(r), keep, speed);
        } else {
          this.obstacle(seg, BLOCK, r, keep);
          const other = 2 - side;
          this.lane = other;
          this.coinLine(seg, this.rowD(r) - 3, 5, other);
        }
      } else this.coinLine(seg, this.rowD(row + 4), 5, keep);
      return;
    }

    if (type === BRIDGE) {
      const gap = row + 3;
      seg.floor[gap] = 0;
      this.endsInJump = true;
      if (speed > 15) seg.floor[gap + 1] = 0;
      if (speed > 22) seg.floor[gap + 2] = 0;
      const rows = speed > 22 ? 3 : speed > 15 ? 2 : 1;
      this.coinArc(seg, this.rowD(gap) + ((rows - 1) * ROW) / 2, this.lane, speed);
      // Past the main gap a lane or two may be missing as well.
      if (!fast && chance(0.6)) {
        const lost = pick(3);
        seg.floor[row + 7] = FULL & ~(1 << lost);
        if (this.lane === lost) this.lane = lost === 1 ? (chance(0.5) ? 0 : 2) : 1;
      }
      return;
    }

    for (let i = 0; i < n; i++) {
      const r = at(i);
      const d = this.rowD(r);
      const roll = rnd();
      const prev = this.lane;
      if (roll < (landing ? 0.46 : 0.24)) {
        this.obstacle(seg, BEAM, r, 1);
        this.coinLine(seg, d - 3, 5, prev, 0.55);
      } else if (roll < 0.46) {
        for (let l = 0; l < 3; l++) this.obstacle(seg, HURDLE, r, l);
        this.endsInJump = true;
        this.coinArc(seg, d, prev, speed);
      } else {
        // Shrines close one or two lanes. The open lane may still need a jump.
        const open = pick(3);
        const both = chance(fast ? 0.65 + late * 0.25 : 0.45);
        const other = (open + 1 + pick(2)) % 3;
        for (let l = 0; l < 3; l++) {
          if (l === open) continue;
          if (both || l === other) this.obstacle(seg, BLOCK, r, l);
          else if (chance(0.5)) this.obstacle(seg, HURDLE, r, l);
        }
        const jump = both && !landing && chance(0.25 + late * 0.25);
        if (jump) {
          this.obstacle(seg, HURDLE, r, open);
          this.endsInJump = true;
        }
        this.lane = open;
        const lead = fast ? 11 : 7.5;
        this.coinPath(seg, d - lead, d - 2.4, prev, open);
        if (jump) this.coinArc(seg, d, open, speed);
        else this.coinLine(seg, d - 1, 4, open);
      }
    }
    if (calm && row > LEAD_IN) this.coinLine(seg, this.rowD(row), 8, this.lane);
    else if (fast && chance(0.4)) this.coinLine(seg, this.rowD(row), 6, from);
  }

  /**
   * Late game: two hazards in one module, 12 m apart. The second always asks for
   * a different move, and it can always be reached from the way out of the first.
   */
  combo(seg, row, landing) {
    const a = row + 2;
    const b = row + 6;
    const roll = landing ? 0.3 + rnd() * 0.7 : rnd();
    if (roll < 0.3) {
      // Jump, then drop into a slide.
      for (let l = 0; l < 3; l++) this.obstacle(seg, HURDLE, a, l);
      this.obstacle(seg, BEAM, b, 1);
      this.coinLine(seg, this.rowD(b) - 1.6, 4, this.lane, 0.55);
    } else if (roll < 0.55) {
      // Slide, then jump out of it.
      this.obstacle(seg, BEAM, a, 1);
      for (let l = 0; l < 3; l++) this.obstacle(seg, HURDLE, b, l);
      this.endsInJump = true;
      this.coinLine(seg, this.rowD(a) - 1.6, 4, this.lane, 0.55);
    } else {
      // Weave: one open lane, then the lane next to it.
      const first = this.lane === 1 ? pick(3) : chance(0.5) ? 1 : this.lane;
      const second = first === 1 ? (chance(0.5) ? 0 : 2) : 1;
      for (let l = 0; l < 3; l++) {
        if (l !== first) this.obstacle(seg, BLOCK, a, l);
        if (l !== second) this.obstacle(seg, BLOCK, b, l);
      }
      this.coinPath(seg, this.rowD(a) + 1.5, this.rowD(b) - 1.5, first, second);
      this.coinLine(seg, this.rowD(b), 3, second);
      this.lane = second;
    }
  }

  obstacle(seg, type, row, lane) {
    if (seg.nObs === MAX_OBS) return;
    const i = seg.nObs++;
    const d = this.rowD(row);
    const x = type === BEAM ? 0 : (lane - 1) * LANE;
    seg.oType[i] = type;
    seg.oD[i] = d;
    seg.oX[i] = x;
    const flip = chance(0.5) ? Math.PI : 0;
    const name = type === HURDLE ? 'hurdle' : type === BEAM ? 'beam' : 'blocker';
    seg.oSlot[i] = this.put(seg, name, d, x, 0, flip, 1, type === BLOCK ? 0.92 + rnd() * 0.16 : 1, 1);
    seg.oBlob[i] = this.put(seg, 'blob', d, x, 0.02, 0, type === BEAM ? 3.9 : 1.45, 1, type === BLOCK ? 1.35 : 1);
  }

  addCoin(seg, d, x, y) {
    if (seg.nCoins === MAX_COINS || d < 5 || d > seg.len - 7) return;
    const i = seg.nCoins++;
    seg.cD[i] = d;
    seg.cX[i] = x;
    seg.cY[i] = y;
    seg.cState[i] = 1;
    seg.cSlot[i] = this.put(seg, 'coin', d, x, y);
  }

  coinLine(seg, d, n, lane, y = 0.95) {
    for (let i = 0; i < n; i++) this.addCoin(seg, d + i * 1.6, (lane - 1) * LANE, y);
  }

  /** Diagonal run that leads the player from one lane to another. */
  coinPath(seg, d0, d1, from, to) {
    const n = Math.max(3, Math.round((d1 - d0) / 1.6));
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const k = clamp((t - 0.15) / 0.7, 0, 1);
      this.addCoin(seg, d0 + (d1 - d0) * t, lerp(from - 1, to - 1, k) * LANE, 0.95);
    }
  }

  /** Follows the jump the player will make at the current speed. */
  coinArc(seg, centre, lane, speed) {
    const span = speed * 0.56;
    const n = clamp(Math.round(span / 1.5), 5, 9);
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * 2 - 1;
      this.addCoin(seg, centre + (t * span) / 2, (lane - 1) * LANE, 0.95 + 1.55 * (1 - t * t));
    }
  }

  placeRelic(seg) {
    this.untilRelic -= seg.len;
    if (this.untilRelic > 0) return;
    // Any fully paved row with no hazard near it will do.
    for (let tries = 0; tries < 24; tries++) {
      const row = 1 + pick(seg.rows - 3);
      if (seg.floor[row] !== FULL || seg.floor[row - 1] !== FULL || seg.floor[row + 1] !== FULL) continue;
      const d = this.rowD(row);
      const lane = pick(3);
      let ok = true;
      for (let i = 0; i < seg.nObs; i++) if (Math.abs(seg.oD[i] - d) < 5) ok = false;
      if (!ok) continue;
      const x = (lane - 1) * LANE;
      const type = pick(4);
      seg.relic.type = type;
      seg.relic.d = d;
      seg.relic.x = x;
      seg.relic.slot = this.put(seg, 'relic', d, x, 1.25);
      if (seg.relic.slot >= 0) {
        this.relicType.setX(seg.relic.slot, type);
        this.relicType.needsUpdate = true;
      }
      this.untilRelic = 190 + rnd() * 130;
      return;
    }
  }

  torch(seg, d, side, y = 0) {
    this.put(seg, 'brazier', d, side, y);
    this.put(seg, 'flame', d, side, y + 1.9, 0, 0.95 + rnd() * 0.25);
    if (seg.nTorch < seg.tX.length) {
      seg.tX[seg.nTorch] = seg.x(d, side * 0.82);
      seg.tZ[seg.nTorch] = seg.z(d, side * 0.82);
      seg.nTorch++;
    }
  }

  /** Everything that is only there to be looked at. */
  dress(seg, first) {
    const edge = HALF_WIDTH - 0.12;
    for (let r = 0; r < seg.rows; r++) {
      const d = this.rowD(r);
      const mask = seg.floor[r];
      const style = seg.style[r];
      const local = (r - LEAD_IN + MODULE_ROWS) % MODULE_ROWS;
      for (let l = 0; l < 3; l++) {
        if (mask & (1 << l)) this.put(seg, 'slab', d, (l - 1) * LANE, -rnd() * 0.035, chance(0.5) ? Math.PI : 0);
      }
      const solid = mask === FULL;
      if (solid && style !== TUNNEL) {
        const keep = style === BRIDGE ? 0.35 : 0.8;
        for (const s of [-1, 1]) if (chance(keep)) this.put(seg, 'curb', d, s * edge, 0, (chance(0.5) ? Math.PI : 0) + (rnd() - 0.5) * 0.05, 1, 0.8 + rnd() * 0.4, 1);
      }
      if (r % 4 === 1 && mask) this.put(seg, 'pier', d, 0, 0);

      if (style === TUNNEL && r >= LEAD_IN && r < seg.rows - LEAD_OUT) {
        if (local === 4 && seg.style[r - 1] === TUNNEL) {
          this.put(seg, 'shaft', d, (rnd() - 0.5) * 2, 0, 0, 1.1); // collapsed roof
        } else this.put(seg, 'tunnel', d, 0, 0);
        if (local === 2 || local === 6) this.torch(seg, d, local === 2 ? 3.05 : -3.05, -0.35);
      } else if (style === COLONNADE) {
        if (local === 1 || local === 5) {
          this.put(seg, 'arch', d, 0, 0);
          this.put(seg, 'shaft', d + 2.4, -1.6 + rnd() * 3.2, 0, 0, 0.8 + rnd() * 0.4, 1);
        } else if (local === 3 || local === 7) {
          for (const s of [-1, 1]) this.put(seg, 'pillar', d, s * 4.2, 0, rnd() * 6, 1, chance(0.25) ? 0.55 : 1, 1);
        }
        if (local === 6) this.torch(seg, d, chance(0.5) ? 4.1 : -4.1);
      } else if (style === STRAIGHT && r >= LEAD_IN) {
        if (local === 2 || local === 6) {
          for (const s of [-1, 1]) if (chance(0.62)) this.put(seg, 'pillar', d, s * 4.2, 0, rnd() * 6, 1, 0.45 + rnd() * 0.55, 1);
          if (chance(0.5)) this.put(seg, 'shaft', d, (rnd() - 0.5) * 5, 0, 0, 0.8 + rnd() * 0.5, 1);
        }
        if (local === 4) this.torch(seg, d, chance(0.5) ? 4.1 : -4.1);
      }

      if (style !== TUNNEL && (!first || r > 4)) {
        if (chance(style === BRIDGE ? 0.1 : 0.26)) {
          const s = chance(0.5) ? 1 : -1;
          this.put(seg, 'tree', d, s * (8 + rnd() * 3), -1.2 - rnd() * 2, rnd() * 6, 0.85 + rnd() * 0.45);
        }
      }
      if (r % 9 === 4) {
        const s = chance(0.5) ? 1 : -1;
        this.put(seg, 'stack', d, s * (20 + rnd() * 34), -3 - rnd() * 7, rnd() * 6, 0.9 + rnd() * 1.1);
      }
    }

    if (first) {
      // The run starts on a closed terrace, since nothing leads into it.
      for (let i = -1; i <= 1; i++) for (let l = -1; l <= 1; l++) this.put(seg, 'slab', i * LANE, l * LANE, 0, 0, 1, 1, LANE / ROW);
      this.put(seg, 'endWall', -HALF_WIDTH - 0.4, 0, 0);
      this.put(seg, 'arch', -0.6, 0, 0);
    }

    // Corner platform, its wall, and a lit gateway framing the way out.
    const c = seg.len;
    const t = seg.turn;
    for (let i = -1; i <= 1; i++) {
      for (let l = -1; l <= 1; l++) this.put(seg, 'slab', c + i * LANE, l * LANE, -rnd() * 0.02, chance(0.5) ? Math.PI : 0, 1, 1, LANE / ROW);
    }
    this.put(seg, 'pier', c, 0, 0);
    this.put(seg, 'endWall', c + HALF_WIDTH + 0.4, 0, 0, Math.PI);
    this.put(seg, 'endWall', c, -t * (HALF_WIDTH + 0.4), 0, (t * Math.PI) / 2);
    this.torch(seg, c + HALF_WIDTH + 0.55, t * (HALF_WIDTH + 0.6));
    this.torch(seg, c - HALF_WIDTH - 0.7, t * (HALF_WIDTH + 0.75));
    this.put(seg, 'arch', c, t * (HALF_WIDTH + 2.4), 0, Math.PI / 2);
    this.put(seg, 'shaft', c, 0, 0, 0, 1.2, 1);
  }

  /** Lane bitmask of the floor under distance d. Corner platforms are always solid. */
  floorAt(seg, d) {
    const r = Math.floor((d - HALF_WIDTH) / ROW);
    return r < 0 || r >= seg.rows ? FULL : seg.floor[r];
  }

  inTunnel(seg, d) {
    const r = Math.floor((d - HALF_WIDTH) / ROW);
    return r >= 0 && r < seg.rows && seg.style[r] === TUNNEL;
  }
}
