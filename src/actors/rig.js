import * as THREE from 'three';
import { shadowDepth } from '../render/materials.js';
import { merge } from '../render/geometry.js';

/**
 * Builds a one-draw-call character. Each part is rigidly bound to one bone, so
 * the whole figure is a single SkinnedMesh and still animates limb by limb.
 * bones: { name: [parent, x, y, z] }   parts: [boneName, geometry][]
 */
export function buildRig(bones, parts, material) {
  const names = Object.keys(bones);
  const map = {};
  const list = names.map((name) => {
    const b = new THREE.Bone();
    b.name = name;
    map[name] = b;
    return b;
  });
  for (const name of names) {
    const [parent, x, y, z] = bones[name];
    map[name].position.set(x, y, z);
    if (parent) map[parent].add(map[name]);
  }
  const root = map[names[0]];
  root.updateMatrixWorld(true);
  const geos = parts.map(([bone, g]) => {
    const n = g.attributes.position.count;
    const index = new Uint16Array(n * 4);
    const weight = new Float32Array(n * 4);
    const b = names.indexOf(bone);
    for (let i = 0; i < n; i++) {
      index[i * 4] = b;
      weight[i * 4] = 1;
    }
    g.applyMatrix4(map[bone].matrixWorld); // parts are modelled in bone space
    g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    return g;
  });
  const mesh = new THREE.SkinnedMesh(merge(geos), material);
  mesh.add(root);
  mesh.bind(new THREE.Skeleton(list));
  mesh.castShadow = true;
  mesh.customDepthMaterial = shadowDepth.skinned;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { mesh, bones: map };
}
