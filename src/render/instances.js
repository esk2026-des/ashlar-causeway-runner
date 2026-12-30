import * as THREE from 'three';
import { shadowDepth } from './materials.js';

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * A fixed-size ring of instances behind one draw call. Track segments are built
 * and recycled in order, so slots are handed out at the head and reclaimed at
 * the tail with no searching and no allocation. Only changed slots are uploaded.
 */
export class InstancePool {
  constructor(name, geometry, material, capacity, { cast = false, receive = false, order = 0, extra = 0 } = {}) {
    this.capacity = capacity;
    this.extra = extra; // slots outside the ring, always drawn
    this.head = 0;
    this.tail = 0;
    this.live = 0;
    const m = new THREE.InstancedMesh(geometry, material, capacity + extra);
    m.name = name;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = cast;
    m.customDepthMaterial = shadowDepth.instanced;
    m.receiveShadow = receive;
    m.frustumCulled = false; // the ring always surrounds the camera
    m.matrixAutoUpdate = false;
    m.renderOrder = order;
    m.visible = false;
    for (let i = 0; i < capacity + extra; i++) m.setMatrixAt(i, ZERO);
    this.mesh = m;
    this.lo = 0;
    this.hi = capacity + extra - 1;
    this.range = { start: 0, count: 0 };
    // Forget changes only once the GPU has them. A hidden mesh uploads nothing,
    // so its pending slots must survive until it is next drawn.
    m.instanceMatrix.onUpload(() => {
      this.lo = capacity + extra;
      this.hi = -1;
    });
  }

  mark(i) {
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
  }

  alloc(matrix) {
    if (this.live === this.capacity) return -1;
    const i = this.head;
    this.head = (i + 1) % this.capacity;
    this.live++;
    this.set(i, matrix);
    return i;
  }

  set(i, matrix) {
    matrix.toArray(this.mesh.instanceMatrix.array, i * 16);
    this.mark(i);
  }

  hide(i) {
    if (i >= 0) this.set(i, ZERO);
  }

  release(count) {
    for (let n = 0; n < count; n++) {
      this.hide(this.tail);
      this.tail = (this.tail + 1) % this.capacity;
    }
    this.live -= count;
  }

  /** Hides scenery that a newly generated stretch of track would run through. */
  clearBox(minX, maxX, minZ, maxZ) {
    const a = this.mesh.instanceMatrix.array;
    for (let i = 0; i < this.capacity; i++) {
      const o = i * 16;
      if (a[o + 15] === 1 && a[o + 5] !== 0 && a[o + 12] > minX && a[o + 12] < maxX && a[o + 14] > minZ && a[o + 14] < maxZ) this.hide(i);
    }
  }

  flush() {
    this.mesh.visible = this.live > 0 || this.extra > 0;
    // Until the ring wraps, slots past the head have never been used.
    this.mesh.count = this.extra ? this.capacity + this.extra : this.tail + this.live <= this.capacity ? this.tail + this.live : this.capacity;
    if (this.hi < this.lo) return;
    const attr = this.mesh.instanceMatrix;
    this.range.start = this.lo * 16;
    this.range.count = (this.hi - this.lo + 1) * 16;
    attr.updateRanges.length = 0;
    attr.updateRanges.push(this.range);
    attr.needsUpdate = true;
  }
}
