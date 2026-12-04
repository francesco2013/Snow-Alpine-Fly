import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

const MODELS = [
  { id: 'church', file: 'church_snow_ao.glb', height: 13.2, yaw: 0 },
  { id: 'lodge', file: 'tevy_ski_lodge_flat.glb', height: 10.6, yaw: 0, hero: true },
];

function buildTemplate(gltf, spec) {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const bbox = new THREE.Box3().setFromObject(scene);
  const size = bbox.getSize(new THREE.Vector3());
  const scale = spec.height / Math.max(0.001, size.y);
  const cx = (bbox.min.x + bbox.max.x) * 0.5;
  const cz = (bbox.min.z + bbox.max.z) * 0.5;
  const normalize = new THREE.Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new THREE.Matrix4().makeTranslation(-cx, -bbox.min.y, -cz));
  if (spec.yaw) normalize.premultiply(new THREE.Matrix4().makeRotationY(spec.yaw));

  const parts = [];
  scene.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    const geometry = child.geometry.clone();
    child.updateWorldMatrix(true, false);
    const matrix = new THREE.Matrix4().multiplyMatrices(normalize, child.matrixWorld);
    geometry.applyMatrix4(matrix);
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const rawMaterials = Array.isArray(child.material) ? child.material : [child.material];
    const hasVertexColor = !!geometry.attributes.color;
    const materials = rawMaterials.map((mat) => {
      const clone = mat.clone();
      clone.side = THREE.FrontSide;
      clone.shadowSide = THREE.FrontSide;
      if (hasVertexColor) clone.vertexColors = true;
      return clone;
    });
    parts.push({
      geometry,
      material: materials.length === 1 ? materials[0] : materials,
      name: child.name,
    });
  });
  return { ...spec, bbox, size, scale, parts };
}

export async function loadBuildingTemplates({ renderer, onProgress, base }) {
  const root = base || new URL('assets/', document.baseURI).href;
  const ktx2 = new KTX2Loader().setTranscoderPath(`${root}basis/`).detectSupport(renderer);
  const loader = new GLTFLoader();
  loader.setKTX2Loader(ktx2);
  const templates = {};
  let done = 0;
  for (const spec of MODELS) {
    const gltf = await loader.loadAsync(`${root}models/buildings/winterized/${spec.file}`);
    templates[spec.id] = buildTemplate(gltf, spec);
    done++;
    onProgress?.(done / MODELS.length, spec.id);
  }
  return templates;
}

function makeInstancesForTemplate(template, placements, group, tint, terrain) {
  const count = placements.length;
  if (!count) return;
  const matrices = placements.map((p) => {
    let ground = p.y;
    if (terrain?.sampleHeight) {
      const c = terrain.sampleHeight(p.x, p.z);
      const a = terrain.sampleHeight(p.x + 4.5, p.z + 4.5);
      const b = terrain.sampleHeight(p.x - 4.5, p.z + 4.5);
      const c2 = terrain.sampleHeight(p.x + 4.5, p.z - 4.5);
      const d = terrain.sampleHeight(p.x - 4.5, p.z - 4.5);
      ground = Math.min(c, a, b, c2, d) - 0.28;
    }
    return new THREE.Matrix4().compose(
      new THREE.Vector3(p.x, ground, p.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.rotation + template.yaw, 0)),
    new THREE.Vector3(p.scale, p.scale, p.scale)
    );
  });
  for (const part of template.parts) {
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, count);
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, matrices[i]);
      if (tint) mesh.setColorAt(i, tint);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
}

export function addVillageBuildings(village, templates, terrain) {
  const placements = village.placements;
  if (!placements?.length) return;
  const mint = placements.filter((p) => p.type === 0);
  const grab = placements.filter((p) => p.type === 1);
  const third = placements.filter((p) => p.type === 2);
  makeInstancesForTemplate(templates.mint, mint, village.group, null, terrain);
  makeInstancesForTemplate(templates.grab, grab, village.group, null, terrain);
  makeInstancesForTemplate(templates.mint, third, village.group, new THREE.Color(0.88, 0.9, 0.94), terrain);
  for (const mesh of village.meshes || []) {
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
  }
  if (village.church) village.church.visible = false;
}

function addSingleTemplate(template, group, { x, z, groundY, yaw = 0, scale = 1, name = '' }) {
  const holder = new THREE.Group();
  holder.name = name;
  holder.position.set(x, groundY - 0.22, z);
  holder.rotation.y = yaw + (template.yaw || 0);
  holder.scale.setScalar(scale);
  for (const part of template.parts) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    holder.add(mesh);
  }
  group.add(holder);
  return holder;
}

export function addChurch(village, template, terrain) {
  if (!template) return null;
  const x = 178;
  const z = 332;
  const groundY = terrain?.sampleHeight ? terrain.sampleHeight(x, z) : 44;
  return addSingleTemplate(template, village.group, { x, z, groundY, yaw: 0.16, scale: 1.05, name: 'Village church' });
}

export function addSkiLodges(village, template, terrain) {
  if (!template) return;
  const specs = [
    { x: 420, z: 340, yaw: -0.7, scale: 0.8 },
    { x: 250, z: 850, yaw: 0.35, scale: 0.72 },
    { x: 310, z: 640, yaw: Math.PI, scale: 0.72 },
  ];
  for (const spec of specs) {
    let ground = terrain.sampleHeight(spec.x, spec.z);
    for (const [dx, dz] of [[7, 7], [-7, 7], [7, -7], [-7, -7]]) {
      ground = Math.min(ground, terrain.sampleHeight(spec.x + dx, spec.z + dz));
    }
    addSingleTemplate(template, village.group, {
      x: spec.x,
      z: spec.z,
      groundY: ground - 0.2,
      yaw: spec.yaw,
      scale: spec.scale,
      name: 'Ski lodge',
    });
  }
}
