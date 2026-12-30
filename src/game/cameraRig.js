import * as THREE from 'three';
import { damp, clamp, SPEED_MIN, SPEED_MAX } from '../config.js';

const BACK = 6.3;
const HEIGHT = 3.65;
const AHEAD = 7;

/** Over-the-shoulder chase camera. Theatre.js channels add to it; they never replace it. */
export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.target = new THREE.Vector3();
    this.reset();
  }

  reset() {
    this.yaw = 0;
    this.offX = 0;
    this.offZ = 0;
    this.lift = 0;
    this.near = 0;
    this.time = 0;
    this.fovNow = 62;
  }

  update(dt, g, director, still) {
    const { intro, corner, stumble, lunge, boost } = director;
    const end = director.catch.v;
    this.time += dt;
    this.yaw = damp(this.yaw, g.headingYaw, 7.5, dt);
    this.offX = damp(this.offX, g.rightX * g.viewX * 0.52, 9, dt);
    this.offZ = damp(this.offZ, g.rightZ * g.viewX * 0.52, 9, dt);
    this.lift = damp(this.lift, clamp(g.view.y, -4, 3) * 0.34, 9, dt);
    this.near = damp(this.near, g.threat > 0 ? 1 : 0, 3.2, dt);

    const sway = still ? 1 : 0;
    const a = this.yaw + THREE.MathUtils.degToRad(end.orbit) + sway * Math.sin(this.time * 0.22) * 0.09;
    const fx = -Math.sin(a);
    const fz = -Math.cos(a);
    const rx = Math.cos(a);
    const rz = -Math.sin(a);
    const cx = g.view.x - this.offX;
    const cz = g.view.z - this.offZ;

    const cam = this.camera;
    const back = BACK + intro.v.back + this.near * 1.5 + lunge.v.cameraBack + boost.v.cameraBack + end.distance;
    const frame = Math.min(1, cam.aspect / 1.5); // portrait screens centre the title shot
    const side = intro.v.side + this.near * 0.5;
    const height = HEIGHT + intro.v.height + this.near * 0.75 + this.lift + corner.v.dip + stumble.v.dip + end.height + sway * Math.sin(this.time * 0.31) * 0.08;
    cam.position.set(cx - fx * back + rx * side, height, cz - fz * back + rz * side);

    const orbiting = clamp(Math.abs(end.orbit) / 60, 0, 1);
    const ahead = (AHEAD + intro.v.lookAhead) * (1 - orbiting) - this.near * 1.6 * (1 - orbiting);
    this.target.set(
      cx + fx * ahead + rx * intro.v.lookSide * frame,
      0.95 + intro.v.lookHeight - (still ? (1 - frame) * 1.5 : 0) + this.lift * 0.8 + orbiting * 0.35,
      cz + fz * ahead + rz * intro.v.lookSide * frame,
    );

    const shake = stumble.v.shake * 0.2 + end.shake * 0.24 + g.rumble * 0.05;
    if (shake > 0.0005) {
      const t = this.time;
      cam.position.x += Math.sin(t * 71) * shake;
      cam.position.y += Math.sin(t * 83 + 1) * shake * 0.8;
      this.target.x += Math.sin(t * 59 + 2) * shake * 0.6;
      this.target.y += Math.sin(t * 67 + 4) * shake * 0.6;
    }
    cam.lookAt(this.target);
    cam.rotateZ(THREE.MathUtils.degToRad(-g.lastTurn * corner.v.roll) - g.lateralLean * 0.012);

    const quick = clamp((g.speed - SPEED_MIN) / (SPEED_MAX - SPEED_MIN), 0, 1);
    const wide = cam.aspect < 0.8 ? 16 : cam.aspect < 1.2 ? 8 : 0;
    const fov = 61 + wide + quick * 7 + intro.v.fov + corner.v.fov + boost.v.fov;
    if (Math.abs(fov - this.fovNow) > 0.005) {
      this.fovNow = fov;
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }
}
