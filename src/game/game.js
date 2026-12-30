import * as THREE from 'three';
import * as C from '../config.js';
import { HURDLE, BEAM, BLOCK, NONE } from '../world/track.js';
import { Abilities } from './abilities.js';
import { shared } from '../render/materials.js';

const { LANE, clamp, damp } = C;

/**
 * The simulation. `step` runs at a fixed 1/120 s and owns every rule;
 * `present` runs once per rendered frame and only poses what is already decided.
 */
export class Game {
  constructor({ track, runner, guardian, particles, env, director, rig, sound, save, shield, onEvent }) {
    Object.assign(this, { track, runner, guardian, particles, env, director, rig, sound, save, shield, onEvent });
    this.abilities = new Abilities(save, (i) => this.abilityStart(i), (i) => this.abilityEnd(i));
    this.state = 'menu'; // menu, run, dying, over
    this.paused = false;
    this.prev = new THREE.Vector3();
    this.cur = new THREE.Vector3();
    this.view = new THREE.Vector3(); // interpolated runner position
    this.forward = new THREE.Vector3(0, 0, -1);
    this.wardenPos = new THREE.Vector3();
    this.pose = { speed: 0, airborne: false, vy: 0, sliding: false, idle: true, falling: false, beaten: false, lateral: 0, boost: 0 };
    this.time = 0;
    this.reset();
  }

  reset() {
    this.track.reset();
    this.director.reset();
    this.rig.reset();
    this.abilities.reset();
    this.seg = 0;
    this.d = 15;
    this.x = 0;
    this.y = 0;
    this.vy = 0;
    this.lane = 0; // -1, 0, 1
    this.prevLane = 0;
    this.grounded = true;
    this.offGround = 0;
    this.slideT = 0;
    this.slideQueued = false;
    this.jumpBuffer = 0;
    this.queuedTurn = 0;
    this.lastTurn = 1;
    this.headingYaw = 0;
    this.runnerYaw = 0;
    this.speed = C.SPEED_MIN;
    this.boostMul = 1;
    this.drag = 1; // speed lost to a stumble, recovers to 1
    this.safeT = 0; // brief invulnerability after a shield breaks
    this.distance = 0;
    this.coins = 0;
    this.pickups = 0;
    this.threat = 0;
    this.threatFull = C.THREAT_TIME; // length of the current threat
    this.lead = 0;
    this.gap = C.GAP_HOME - 0.6;
    this.dieT = 0;
    this.deathKind = '';
    this.rumble = 0;
    this.lateralLean = 0;
    this.boostGlow = 0;
    this.wardenX = 0;
    this.wardenY = 0;
    this.wardenYaw = 0;
    this.wardenSeg = null;
    this.wardenOff = new THREE.Vector3();
    this.stepSide = 1;
    this.emberT = 0;
    this.runDustT = 0;
    this.lastStep = 0;
    this.locate();
    this.prev.copy(this.cur);
    this.view.copy(this.cur);
    this.viewX = 0;
    this.wardenPos.set(this.cur.x, 0, this.cur.z + this.gap);
  }

  get score() {
    return Math.floor(this.distance) * 10 + this.coins * 25;
  }

  get section() {
    return this.track.live[this.seg];
  }

  start() {
    this.state = 'run';
    this.paused = false;
    this.director.playIntro();
    this.sound.growl();
  }

  // ---- input -------------------------------------------------------------

  act(action) {
    if (this.state !== 'run' || this.paused) return;
    if (action === 'left' || action === 'right') this.steer(action === 'left' ? -1 : 1);
    else if (action === 'jump') this.jumpBuffer = C.JUMP_BUFFER;
    else if (action === 'slide') this.slide();
    else if (action === 'ability' && !this.abilities.activate()) this.sound.deny();
  }

  steer(dir) {
    const s = this.section;
    const toCorner = s.len - this.d;
    if (toCorner < Math.max(8.5, this.speed * 0.62) && dir === s.turn && !this.queuedTurn) {
      this.queuedTurn = dir;
      this.sound.turn();
      return;
    }
    const lane = clamp(this.lane + dir, -1, 1);
    if (lane === this.lane) return;
    this.prevLane = this.lane;
    this.lane = lane;
    this.sound.jump();
  }

  slide() {
    if (!this.grounded) {
      this.vy = Math.min(this.vy, -19);
      this.slideQueued = true;
      return;
    }
    this.slideT = C.SLIDE_TIME;
    this.sound.slide();
    this.particles.dust(this.cur.x, 0, this.cur.z, 7, 1.6);
  }

  // ---- fixed step --------------------------------------------------------

  step(dt) {
    if (this.paused || this.state === 'menu' || this.state === 'over') return;
    this.prev.copy(this.cur);
    this.director.tick(dt);
    if (this.state === 'dying') this.stepDying(dt);
    else this.stepRun(dt);
    this.stepWarden(dt);
    this.locate();
  }

  stepRun(dt) {
    const ab = this.abilities;
    ab.tick(dt);
    const cruise = C.cruiseAt(this.distance);
    this.boostMul = damp(this.boostMul, ab.speed, 7, dt);
    this.drag = damp(this.drag, 1, 1.6, dt);
    this.speed = cruise * this.boostMul * this.drag;
    this.safeT = Math.max(0, this.safeT - dt);
    const move = this.speed * dt;
    this.d += move;
    this.distance += move;

    // Lane change: constant fast slide, so the runner answers on the same frame.
    const tx = this.lane * LANE;
    const dx = tx - this.x;
    const reach = (15 + this.speed * 0.22) * dt;
    this.x += clamp(dx, -reach, reach);
    this.lateral = clamp(dx * 9, -14, 14);

    this.stepVertical(dt);
    if (this.state !== 'run') return;
    this.stepCorner();
    if (this.state !== 'run') return;
    this.hitObstacles();
    if (this.state !== 'run') return;
    this.takeCoins(dt);
    this.seg -= this.track.update(this.seg, this.d, this.speed / this.boostMul);
  }

  supported(d) {
    const s = this.section;
    const mask = this.track.floorAt(s, d - 0.45) | this.track.floorAt(s, d + 0.3);
    for (let l = 0; l < 3; l++) {
      if (mask & (1 << l) && Math.abs(this.x - (l - 1) * LANE) < LANE / 2 + 0.24) return true;
    }
    return false;
  }

  stepVertical(dt) {
    const floating = this.abilities.boosting || this.boostMul > 1.12;
    const floor = floating || this.supported(this.d);
    this.jumpBuffer -= dt;
    this.slideT = Math.max(0, this.slideT - dt);

    if (this.grounded) {
      this.offGround = 0;
      if (!floor) this.grounded = false;
    } else this.offGround += dt;

    if (this.jumpBuffer > 0 && (this.grounded || (this.offGround < C.COYOTE && this.vy <= 0 && this.y > -0.3))) {
      this.jumpBuffer = 0;
      this.vy = C.JUMP_V;
      this.y = Math.max(this.y, 0);
      this.grounded = false;
      this.offGround = 1;
      this.slideT = 0;
      this.director.playJump();
      this.sound.jump();
      this.particles.dust(this.cur.x, 0, this.cur.z, 6, 1.3);
    }
    if (this.grounded) return;

    this.vy -= C.GRAVITY * dt;
    this.y += this.vy * dt;
    if (this.y <= 0 && this.vy <= 0 && floor && this.y > -0.6) {
      const hard = this.vy < -3;
      this.y = 0;
      this.vy = 0;
      this.grounded = true;
      if (hard) {
        this.director.playLand();
        this.sound.land();
        this.particles.dust(this.cur.x, 0, this.cur.z, 14, 2.5);
      }
      if (this.slideQueued) this.slide();
      this.slideQueued = false;
    } else if (this.y < -1.1) {
      if (this.absorb()) {
        this.y = 0.1;
        this.vy = C.JUMP_V * 1.05; // the shield throws the runner back up
      } else this.die('fall');
    }
  }

  stepCorner() {
    const s = this.section;
    const over = this.d - s.len;
    if (over < -LANE - 0.1) return;
    const auto = this.abilities.boosting || this.safeT > 0;
    if (!this.queuedTurn && auto) this.queuedTurn = s.turn;
    if (this.queuedTurn) {
      // Turning at this point keeps the runner in the same lane on the new heading.
      if (over >= -s.turn * this.lane * LANE) this.turn(over > LANE + 0.35 && !auto);
      return;
    }
    if (over > C.HALF_WIDTH - 0.5) {
      if (this.absorb()) this.turn(false);
      else this.die('wall');
    }
  }

  turn(late) {
    const s = this.section;
    const t = s.turn;
    const over = this.d - s.len;
    for (let i = 0; i < s.nCoins; i++) if (s.cState[i] === 2) this.gainCoin(s, i);
    this.d = t * this.x;
    this.x = -t * over;
    this.lane = clamp(Math.round(this.x / LANE), -1, 1);
    this.prevLane = this.lane;
    this.seg++;
    this.queuedTurn = 0;
    this.lastTurn = t;
    this.headingYaw -= (t * Math.PI) / 2;
    this.director.playCorner();
    this.particles.dust(this.cur.x, 0, this.cur.z, 9, 2);
    if (late) this.stumble();
  }

  hitObstacles() {
    const s = this.section;
    const ghost = this.abilities.boosting || this.boostMul > 1.12 || this.safeT > 0;
    for (let i = 0; i < s.nObs; i++) {
      const type = s.oType[i];
      if (type === NONE) continue;
      const dz = Math.abs(s.oD[i] - this.d);
      if (dz > 1.1) continue;
      const off = Math.abs(this.x - s.oX[i]);
      if (type === HURDLE) {
        if (dz > 0.55 || off > 1.32 || this.y > 0.5) continue;
        if (ghost) this.smash(s, i);
        else {
          s.oType[i] = NONE;
          this.stumble();
        }
      } else if (type === BEAM) {
        if (dz > 0.6 || (this.slideT > 0 && this.y < 0.35)) continue;
        if (ghost) this.smash(s, i);
        else this.crash(s, i);
      } else {
        const bite = 1.27 - off;
        if (dz > 0.85 || bite <= 0) continue;
        const shifting = Math.abs(this.x - this.lane * LANE) > 0.12;
        if (ghost) this.smash(s, i);
        else if (shifting && bite < 0.85) {
          // Clipped a corner of it: knocked back to the open side.
          s.oType[i] = NONE;
          if (Math.abs(this.lane * LANE - s.oX[i]) < 1) this.lane = this.prevLane;
          this.stumble();
        } else this.crash(s, i);
      }
      if (this.state !== 'run') return;
    }
  }

  smash(s, i) {
    const type = s.oType[i];
    s.oType[i] = NONE;
    this.track.hide(type === HURDLE ? 'hurdle' : type === BEAM ? 'beam' : 'blocker', s.oSlot[i]);
    this.track.hide('blob', s.oBlob[i]);
    const x = s.x(s.oD[i], s.oX[i]);
    const z = s.z(s.oD[i], s.oX[i]);
    this.particles.rubble(x, 0.4, z, 26);
    this.particles.burst(x, 1, z, 14, 1.6, 1.1, 4.2, 7);
    this.sound.smash();
    this.rumble = 1;
  }

  crash(s, i) {
    if (this.absorb()) this.smash(s, i);
    else this.die('crash');
  }

  /** Spends the shield, if there is one, and throws the Warden back. */
  absorb() {
    if (this.safeT > 0) return true;
    if (!this.abilities.shielded) return false;
    this.abilities.end(C.SHIELD);
    this.safeT = 1.3;
    this.threat = 0;
    this.lead = C.LEAD_MAX;
    this.gap = Math.max(this.gap, C.GAP_HOME) + 9;
    this.shield.material.uniforms.uHit.value = 1;
    this.particles.burst(this.cur.x, this.cur.y + 1, this.cur.z, 60, 0.4, 3.4, 2.9, 10);
    this.sound.smash();
    this.onEvent('toast', 'Shield broken');
    return true;
  }

  stumble() {
    if (this.safeT > 0 || this.abilities.boosting) return;
    if (this.absorb()) return;
    this.director.playStumble();
    this.sound.thud();
    this.particles.dust(this.cur.x, 0, this.cur.z, 16, 3);
    if (this.threat > 0) {
      this.die('caught');
      return;
    }
    this.threatFull = C.lerp(C.THREAT_TIME, C.THREAT_TIME_LATE, C.lateAt(this.distance));
    this.threat = this.threatFull;
    this.lead = 0;
    this.drag = 0.72;
    this.slideT = 0;
    this.director.playLunge();
    this.sound.growl();
    this.onEvent('toast', 'Stumble! The Warden closes in');
  }

  gainCoin(s, i) {
    s.cState[i] = 0;
    this.track.hide('coin', s.cSlot[i]);
    this.coins += this.abilities.worth;
    this.pickups++;
    this.lead = Math.min(C.LEAD_MAX, this.lead + 0.035);
    if (this.threat > 0) this.threat = Math.max(0.01, this.threat - 0.07);
    this.particles.coin(this.cur.x, this.cur.y + 1, this.cur.z, 7);
    this.sound.coin(this.time);
  }

  takeCoins(dt) {
    const s = this.section;
    const radius = this.abilities.radius;
    const px = this.x;
    const py = this.y + (this.slideT > 0 ? 0.55 : 0.95);
    for (let i = 0; i < s.nCoins; i++) {
      const st = s.cState[i];
      if (st === 0) continue;
      const dd = s.cD[i] - this.d;
      if (st === 1) {
        if (dd < -1.5 || dd > 14) continue;
        if (Math.abs(dd) < 0.95 && Math.abs(s.cX[i] - px) < 1 && Math.abs(s.cY[i] - py) < 1.2) {
          this.gainCoin(s, i);
        } else if (radius > 0) {
          const ex = s.cX[i] - px;
          if (dd * dd + ex * ex < radius * radius) s.cState[i] = 2;
        }
        continue;
      }
      // Magnetised: fly to the runner, faster the closer it gets.
      const dx = px - s.cX[i];
      const dy = py - s.cY[i];
      const dist = Math.hypot(dd, dx, dy);
      const pull = (this.speed + 16 + 26 / (dist + 0.6)) * dt;
      if (dist <= Math.max(0.55, pull)) {
        this.gainCoin(s, i);
        continue;
      }
      s.cD[i] -= (dd / dist) * pull;
      s.cX[i] += (dx / dist) * pull;
      s.cY[i] += (dy / dist) * pull;
      this.track.moveCoin(s, i);
    }

    const r = s.relic;
    if (r.type >= 0 && Math.abs(r.d - this.d) < 1.1 && Math.abs(r.x - px) < 1.2 && this.y < 2) {
      const type = r.type;
      r.type = -1;
      this.track.hide('relic', r.slot);
      this.sound.relic();
      this.particles.burst(this.cur.x, this.cur.y + 1.2, this.cur.z, 34, 3.2, 2.2, 1.1, 5);
      this.abilities.collect(type);
      this.onEvent('relic', type);
    }
  }

  abilityStart(i) {
    this.sound.activate();
    if (i === C.BOOST) {
      this.director.setBoost(true);
      this.particles.burst(this.cur.x, this.cur.y + 1, this.cur.z, 40, 1.8, 1.1, 4.6, 8);
      this.threat = 0;
    }
    this.onEvent('ability', i);
  }

  abilityEnd(i) {
    if (i === C.BOOST) {
      this.director.setBoost(false);
      this.safeT = Math.max(this.safeT, 0.9); // time to read the track again
    }
  }

  // ---- the Warden --------------------------------------------------------

  stepWarden(dt) {
    if (this.state === 'run') {
      this.threat = Math.max(0, this.threat - dt);
      this.lead = Math.min(C.LEAD_MAX, this.lead + dt * 0.13);
      let want;
      if (this.threat > 0) want = C.GAP_NEAR + (1 - this.threat / this.threatFull) * 1.3;
      else {
        // Early in a run it still surges to the bottom of the frame now and then.
        const surge = Math.max(0, Math.sin(this.time * 0.55)) ** 3 * Math.max(0, 1 - this.lead / 5);
        want = C.GAP_HOME + this.lead - surge * 1.5;
      }
      if (this.abilities.boosting) want += 12;
      this.gap = damp(this.gap, want, this.threat > 0 ? 4.5 : 1.2, dt);
    } else if (this.deathKind !== 'fall') this.gap = damp(this.gap, 1.9, 5, dt);

    let at = this.d - (this.gap - this.director.lunge.v.close * (this.state === 'dying' ? 0.55 : 0.75));
    let s = this.section;
    if (at < 0 && this.seg > 0) {
      s = this.track.live[this.seg - 1];
      at += s.len;
    }
    // While close it runs on the runner's open side, so neither hides the other.
    const beside = this.threat > 0 && this.state === 'run' ? (this.x > 0.4 ? -1.9 : 1.9) : 0;
    this.wardenX = damp(this.wardenX, clamp(this.x + beside, -2.5, 2.5), 10, dt);
    const nx = s.x(at, this.wardenX);
    const nz = s.z(at, this.wardenX);
    if (s !== this.wardenSeg) {
      if (this.wardenSeg) this.wardenOff.set(this.wardenPos.x - nx, 0, this.wardenPos.z - nz);
      this.wardenSeg = s;
    }
    const k = Math.exp(-9 * dt);
    this.wardenOff.multiplyScalar(k);
    this.wardenY = damp(this.wardenY, this.track.floorAt(s, at) ? 0 : 1.3, 9, dt);
    this.wardenPos.set(nx + this.wardenOff.x, this.wardenY, nz + this.wardenOff.z);
    const face = (-s.dir * Math.PI) / 2;
    const turn = Math.atan2(Math.sin(face - this.wardenYaw), Math.cos(face - this.wardenYaw));
    this.wardenYaw += turn * (1 - Math.exp(-8 * dt));
  }

  die(kind) {
    this.state = 'dying';
    this.deathKind = kind;
    this.dieT = 0;
    this.lateral = 0;
    this.abilities.time.fill(0);
    this.director.setBoost(false);
    if (kind === 'fall') this.sound.over();
    else {
      this.director.playStumble();
      this.director.playCatch(true);
      this.sound.smash();
      this.sound.growl();
      this.particles.dust(this.cur.x, this.cur.y, this.cur.z, 22, 3.6);
      this.vy = 0;
    }
    this.save.bank(this.coins);
    this.best = this.save.record(Math.floor(this.distance), this.score);
    this.onEvent('die', kind);
  }

  stepDying(dt) {
    this.dieT += dt;
    if (this.deathKind === 'fall') {
      this.vy -= C.GRAVITY * dt;
      this.y += this.vy * dt;
      this.speed = damp(this.speed, 5, 1.5, dt);
      this.d += this.speed * dt;
    } else {
      this.speed = damp(this.speed, 0, 16, dt);
      if (this.y > 0) {
        this.vy -= C.GRAVITY * dt;
        this.y = Math.max(0, this.y + this.vy * dt);
      }
      // The wall stops the runner where the wall stands.
      if (this.deathKind !== 'wall') this.d += this.speed * dt * (this.deathKind === 'crash' ? 0.1 : 1);
      if (this.dieT > 0.72 && this.dieT - dt <= 0.72) {
        this.particles.embers(this.cur.x, 1.2, this.cur.z, 60, 1.6, 3.4, 1.2);
        this.particles.dust(this.cur.x, 0, this.cur.z, 26, 4.5);
        this.sound.thud();
        this.sound.over();
      }
    }
    if (this.dieT > (this.deathKind === 'fall' ? 1.35 : 2.4)) {
      this.state = 'over';
      this.onEvent('over', this.deathKind);
    }
  }

  /** Banks an unfinished run, for example when the tab closes. */
  abandon() {
    if (this.state !== 'run') return;
    this.save.bank(this.coins);
    this.save.record(Math.floor(this.distance), this.score);
    this.coins = 0;
  }

  locate() {
    const s = this.section;
    this.cur.set(s.x(this.d, this.x), this.y, s.z(this.d, this.x));
    this.rightX = s.rx;
    this.rightZ = s.rz;
  }

  // ---- presentation ------------------------------------------------------

  present(dt, alpha) {
    const live = !this.paused && this.state !== 'over';
    const adt = this.paused ? 0 : dt;
    const { runner, guardian, particles, env, director, pose } = this;
    this.time += adt;
    shared.uTime.value = this.time;
    this.view.lerpVectors(this.prev, this.cur, live && this.state !== 'menu' ? alpha : 1);
    this.viewX = this.x;
    const menu = this.state === 'menu';

    this.runnerYaw = damp(this.runnerYaw, this.headingYaw, 13, adt);
    const g = runner.group;
    g.position.copy(this.view);
    g.rotation.y = this.runnerYaw;
    this.boostGlow = damp(this.boostGlow, this.abilities.boosting ? 1 : 0, 6, adt);
    this.lateralLean = damp(this.lateralLean, menu ? 0 : this.lateral || 0, 12, adt);
    this.rumble = damp(this.rumble, 0, 6, adt);
    const down = this.state === 'dying' || this.state === 'over';
    pose.speed = menu ? 0 : this.speed;
    pose.airborne = !this.grounded;
    pose.vy = this.vy;
    pose.sliding = this.slideT > 0 && this.grounded;
    pose.idle = menu || (down && this.deathKind !== 'fall');
    pose.falling = down && this.deathKind === 'fall';
    pose.beaten = down && this.deathKind !== 'fall' && (this.dieT > 0.6 || this.state === 'over');
    pose.lateral = this.lateral || 0;
    pose.boost = this.boostGlow;
    runner.animate(adt, pose, director.body.v);
    runner.rim.color.value.setRGB(0.35 + this.boostGlow * 0.5, 0.8 - this.boostGlow * 0.3, 1 + this.boostGlow * 1.6);
    runner.rim.strength.value = 0.42 + env.indoor * 0.75 + this.boostGlow * 1.5;

    // Footfall dust.
    if (this.state === 'run' && this.grounded && !this.paused) {
      const beat = Math.floor(runner.phase / Math.PI);
      if (beat !== this.lastStep) {
        this.lastStep = beat;
        this.sound.step();
        particles.dust(this.view.x, 0, this.view.z, pose.sliding ? 5 : 2, pose.sliding ? 1.4 : 0.8);
      }
      if (this.boostGlow > 0.3) particles.burst(this.view.x, this.view.y + 0.9, this.view.z, 2, 1.4, 0.8, 4, 1.6);
    }

    // Warden pose, stride dust and breath.
    const w = guardian.group;
    w.position.copy(this.wardenPos);
    if (menu) w.position.set(this.view.x - 0.9, 0, this.view.z + 4.7);
    w.rotation.y = this.wardenYaw;
    guardian.animate(adt, this.state === 'over' ? 0 : this.speed, director.lunge.v, menu || this.state === 'over' ? 1 : 0);
    guardian.rim.strength.value = 0.24 + env.indoor * 0.7 + director.lunge.v.flare * 0.7;
    if (guardian.stepped && live) {
      this.stepSide = -this.stepSide;
      const c = Math.cos(this.wardenYaw) * this.stepSide * 0.7;
      const s = -Math.sin(this.wardenYaw) * this.stepSide * 0.7;
      particles.dust(w.position.x + c, 0, w.position.z + s, this.threat > 0 ? 14 : 8, 2.8);
      if (this.gap < 7.5) this.rumble = Math.max(this.rumble, 0.7);
      if (this.threat > 0) this.sound.thud();
    }
    this.emberT -= adt;
    if (this.emberT <= 0 && live) {
      const hot = this.threat > 0 || down;
      this.emberT = hot ? 0.03 : 0.12;
      if (this.gap < 9 || menu) {
        const m = guardian.mouthPosition();
        particles.embers(m.x, m.y, m.z, hot ? 3 : 1, 0.35, hot ? 1.6 : 0.9, 1);
      }
      this.torchEmbers();
    }

    // Shield bubble.
    const sh = this.shield;
    const su = sh.material.uniforms;
    su.uHit.value = damp(su.uHit.value, 0, 5, adt);
    const left = this.abilities.time[C.SHIELD];
    const on = left > 0 ? (left < 2 ? 0.55 + 0.45 * Math.sin(this.time * 16) : 1) : 0;
    su.uPower.value = damp(su.uPower.value, Math.max(on, su.uHit.value * 1.4), 14, adt);
    sh.visible = su.uPower.value > 0.01;
    sh.position.set(this.view.x, this.view.y + 0.9, this.view.z);
    sh.scale.setScalar(1.12 + su.uHit.value * 1.1);

    this.track.groundShadow(0, this.view, 0.62 * clamp(1 - this.view.y / 3, 0, 1) * (this.view.y < -0.1 ? 0 : 1));
    this.track.groundShadow(1, w.position, 1.5 * clamp(1 - this.wardenY / 2, 0, 1));

    this.track.flush();
    this.forward.set(-Math.sin(this.rig.yaw), 0, -Math.cos(this.rig.yaw));
    env.indoor = damp(env.indoor, this.track.inTunnel(this.section, this.d + 3) ? 1 : 0, 4.5, adt);
    this.placeTorches(adt);
  }

  /** Nearest two braziers around the runner, from this segment and the next. */
  placeTorches(dt) {
    const near = this.nearest;
    near.fill(Infinity, 0, 2);
    for (let k = 0; k < 2; k++) {
      const s = this.track.live[this.seg + k];
      if (!s) break;
      for (let i = 0; i < s.nTorch; i++) {
        const dx = s.tX[i] - (this.view.x + this.forward.x * 5);
        const dz = s.tZ[i] - (this.view.z + this.forward.z * 5);
        const q = dx * dx + dz * dz;
        if (q < near[0]) {
          near[1] = near[0]; near[4] = near[2]; near[5] = near[3];
          near[0] = q; near[2] = s.tX[i]; near[3] = s.tZ[i];
        } else if (q < near[1]) {
          near[1] = q; near[4] = s.tX[i]; near[5] = s.tZ[i];
        }
      }
    }
    if (near[1] === Infinity) return;
    // Keep each light on the brazier it already has, if that one is still in the pair.
    const a = this.env.torches[0].position;
    const b = this.env.torches[1].position;
    const swap = (Math.abs(a.x - near[4]) < 0.1 && Math.abs(a.z - near[5]) < 0.1) || (Math.abs(b.x - near[2]) < 0.1 && Math.abs(b.z - near[3]) < 0.1);
    const i = swap ? 4 : 2;
    const j = swap ? 2 : 4;
    this.env.setTorch(0, near[i], 2.3, near[i + 1], dt);
    this.env.setTorch(1, near[j], 2.3, near[j + 1], dt);
  }

  torchEmbers() {
    for (const l of this.env.torches) {
      if (l.intensity > 4 && Math.random() < 0.4) this.particles.embers(l.position.x, 2.2, l.position.z, 1, 0.5, 1.7, 1);
    }
  }
}
Game.prototype.nearest = new Float64Array(6);
