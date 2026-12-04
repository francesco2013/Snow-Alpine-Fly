import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mulberry } from './rng.js';
import { riverDistance, roadDistance } from './valley-config.js';

async function loadAnimal(loader, base, file) {
  const gltf = await loader.loadAsync(`${base}models/props/${file}`);
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const center = box.getCenter(new THREE.Vector3());
  const normalize = new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z);
  const parts = [];
  scene.traverse((child) => {
    if (!child.isMesh) return;
    const geometry = child.geometry.clone();
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(normalize, child.matrixWorld));
    geometry.computeBoundingSphere();
    parts.push({ geometry, material: child.material });
  });
  return { parts, name: file };
}

export async function loadWildlife({ base, group, terrain, village }) {
  const loader = new GLTFLoader();
  const [deer, cow] = await Promise.all([
    loadAnimal(loader, base, 'deer.glb'),
    loadAnimal(loader, base, 'cow.glb'),
  ]);
  const random = mulberry(77441);
  const houses = village?.placements || [];
  const deerSpots = [
    [-60, 780], [80, 840], [-210, 900], [340, 760], [470, 690],
    [-20, 970], [420, 900], [120, 1000], [205, 620], [268, 684], [352, 612],
  ];
  const cows = [
    [-58, 500], [-38, 470], [32, 715], [48, 700], [-80, 760],
  ];
  const animals = [];
  for (const [x, z] of deerSpots) {
    if (riverDistance(x, z) < 16 || roadDistance(x, z) < 4) continue;
    if (houses.some((h) => (h.x - x) ** 2 + (h.z - z) ** 2 < 11 * 11)) continue;
    animals.push({ template: deer, x, z, y: terrain.sampleHeight(x, z) + 0.02, rotation: random() * Math.PI * 2, scale: 0.9 + random() * 0.25, phase: random() * 10 });
  }
  for (const [x, z] of cows) {
    animals.push({ template: cow, x, z, y: terrain.sampleHeight(x, z) + 0.02, rotation: random() * Math.PI * 2, scale: 0.85 + random() * 0.2, phase: random() * 10 });
  }

  // One instanced mesh per part and species instead of one per animal and part.
  const sets = [];
  for (const template of [deer, cow]) {
    const list = animals.filter((a) => a.template === template);
    if (!list.length) continue;
    const meshes = template.parts.map((part) => {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      group.add(mesh);
      return mesh;
    });
    sets.push({ meshes, list });
  }

  const dummy = new THREE.Object3D();
  const update = (time) => {
    for (const { meshes, list } of sets) {
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        dummy.position.set(a.x, a.y + Math.sin(time * 0.8 + a.phase) * 0.012, a.z);
        dummy.rotation.set(0, a.rotation, Math.sin(time * 0.55 + a.phase) * 0.008);
        dummy.scale.setScalar(a.scale);
        dummy.updateMatrix();
        for (const mesh of meshes) mesh.setMatrixAt(i, dummy.matrix);
      }
      for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    }
  };
  update(0);
  for (const { meshes } of sets) for (const mesh of meshes) mesh.computeBoundingSphere();

  return { update };
}
