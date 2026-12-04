import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAKE } from './valley-config.js';
import { createExactSampler, createSunSampler, getTerrain } from './water.js';
import { createShoreSnowMaterial, makeWoodTexture, tagSun } from './lake-shore.js';

// Everything that breaks the flat ice is painted by the lake shader (drifts,
// fractures, pressure ridges); the only geometry left here is two fishing huts.

function box(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const geometry = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  geometry.translate(x, y, z);
  return geometry;
}

function merge(parts) {
  const geometry = mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part)), false);
  for (const part of parts) part.dispose();
  return geometry;
}

function addFishingHuts(group, sample, terrain, sunAt) {
  const woodMap = makeWoodTexture({ vertical: true, seed: 21 });
  const boards = new THREE.MeshStandardMaterial({ map: woodMap, color: 0x8a6c56, roughness: 0.88 });
  const darkWood = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.86 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x30363a, roughness: 0.5, metalness: 0.55 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1d2b34, roughness: 0.12, emissive: 0xffb468, emissiveIntensity: 0.6 });
  const snow = createShoreSnowMaterial(terrain, { opaque: true });
  const parts = { boards: [], darkWood: [], iron: [], glass: [], snow: [] };

  // Slide each hut toward the middle until it stands on solid ice.
  const onIce = (x, z) => {
    for (let t = 0; t <= 1; t += 0.02) {
      const px = x + (LAKE.x - x) * t;
      const pz = z + (LAKE.z - z) * t;
      if (LAKE.waterLevel - sample(px, pz) > 1.2) return [px, pz];
    }
    return [x, z];
  };

  for (const [hx, hz, rot] of [[LAKE.x - 205, LAKE.z + 30, 0.4], [LAKE.x + 142, LAKE.z - 20, -0.8]]) {
    const [x, z] = onIce(hx, hz);
    const frame = new THREE.Matrix4().makeRotationY(rot).setPosition(x, LAKE.waterLevel + 0.06, z);
    const add = (bucket, geometry) => {
      geometry.applyMatrix4(frame);
      parts[bucket].push(bucket === 'snow' ? tagSun(geometry, sunAt) : geometry);
    };
    const pitch = 0.2;
    for (const s of [-1, 1]) add('darkWood', box(0.14, 0.14, 3.9, s * 1.0, 0.07, 0));
    add('boards', box(2.7, 2.1, 3.3, 0, 1.19, 0));
    add('darkWood', box(3.1, 0.1, 3.8, 0, 2.36, 0, pitch, 0, 0));
    add('snow', box(3.16, 0.2, 3.86, 0, 2.5, 0, pitch, 0, 0));
    add('darkWood', box(0.86, 1.5, 0.06, 0.35, 0.92, 1.67));
    add('glass', box(0.6, 0.5, 0.06, -0.65, 1.45, 1.67));
    add('darkWood', box(0.74, 0.08, 0.08, -0.65, 1.75, 1.68));
    add('darkWood', box(0.74, 0.08, 0.08, -0.65, 1.15, 1.68));
    for (const s of [-1, 1]) add('darkWood', box(0.1, 2.1, 0.1, s * 1.35, 1.19, 1.65));
    add('iron', new THREE.CylinderGeometry(0.07, 0.07, 1.0, 8).translate(0.9, 2.95, -0.7));
    add('iron', new THREE.ConeGeometry(0.16, 0.14, 8).translate(0.9, 3.52, -0.7));
    add('snow', box(2.9, 0.1, 0.5, 0, 0.2, 1.95));
  }

  for (const [key, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(merge(list), key === 'boards' ? boards : key === 'darkWood' ? darkWood : key === 'iron' ? iron : key === 'glass' ? glass : snow);
    mesh.name = `Fishing huts ${key}`;
    mesh.castShadow = key !== 'glass';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

export function addLakeIce(scene, assets, terrain = getTerrain()) {
  const group = new THREE.Group();
  group.name = 'Frozen lake detail';
  const sample = terrain ? createExactSampler(terrain) : null;
  if (sample) addFishingHuts(group, sample, terrain, createSunSampler(terrain));
  scene.add(group);
  return group;
}
