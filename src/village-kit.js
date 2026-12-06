import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';

const TYPE_INFO = {
  chalet: { prefix: 'chalet__', height: 8.2 },
  chalet_large: { prefix: 'chalet_large__', height: 9.6 },
  chalet_plaster: { prefix: 'chalet_plaster__', height: 8.6 },
  chalet_wing: { prefix: 'chalet_wing__', height: 8.5 },
  shop: { prefix: 'shop__', height: 8.0 },
  barn: { prefix: 'barn__', height: 7.8 },
  townhall: { prefix: 'townhall__', height: 10.2 },
};

// Level 0 is the hero kit; levels 1 and 2 are the trim-less rebuilds of the same
// parametric model (no materials, matched to level 0 by node name).
const KIT_FILES = [
  'models/buildings/village_kit_ao_2k.glb',
  'models/props/village_kit_lod1.glb',
  'models/props/village_kit_lod2.glb',
];

// Placements are bucketed into square cells so every bucket can be frustum-culled by
// both cameras and switched between detail levels as a unit.
const CELL_SIZE = 150;
const LOD_RANGES = [120, 400];
const LOD_HYSTERESIS = 10;

const BODY = 'Body';
const GLASS = 'WindowGlass';
const GLASS_LIT = 'WindowGlassLit';
// Level-2 parts that carry the silhouette; they double as the shadow proxy.
const SHADOW_PARTS = ['Stone', 'Plaster', 'WeatheredWood', 'DarkWood', 'RoofPlanks', 'Snow'];
// Mean of the per-instance tint level 0 applies to each textured material.
const MEAN_TINT = {
  Plaster: [1.04, 1.0, 0.915],
  WeatheredWood: [1.1, 0.97, 0.78],
  DarkWood: [1.0, 0.89, 0.74],
  RoofPlanks: [0.88, 0.9, 0.94],
  Snow: [0.95, 0.975, 1.0],
};

// Materials shared by every detail level (set by loadVillageKit).
let shared = null;

function averageTextureColor(texture) {
  const image = texture?.image;
  if (!image) return null;
  const size = 8;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  try {
    ctx.drawImage(image, 0, 0, size, size);
  } catch (_) {
    return null;
  }
  const data = ctx.getImageData(0, 0, size, size).data;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < data.length; i += 4) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  const n = (data.length / 4) * 255;
  return new THREE.Color().setRGB(r / n, g / n, b / n, THREE.SRGBColorSpace);
}

function collectLevel(scene, type) {
  const list = [];
  scene.traverse((child) => {
    if (!child.isMesh) return;
    if (child.name.split('__')[0] !== type) return;
    list.push(child);
  });
  return list;
}

function mergeOrSingle(list) {
  if (!list.length) return null;
  if (list.length === 1) return list[0];
  const merged = BufferGeometryUtils.mergeGeometries(list, false);
  for (const geometry of list) geometry.dispose();
  return merged;
}

// Bake a flat albedo into the vertex colours (ambient occlusion is already in them).
function bakeFlat(geometry, color) {
  const attr = geometry.attributes.color;
  if (!attr || !color) return geometry;
  const out = new Float32Array(attr.count * 3);
  for (let i = 0; i < attr.count; i++) {
    out[i * 3] = attr.getX(i) * color.r;
    out[i * 3 + 1] = attr.getY(i) * color.g;
    out[i * 3 + 2] = attr.getZ(i) * color.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return geometry;
}

function buildTemplate(type, info, levels, materials, flatColor) {
  const hero = levels[0];
  const box = new THREE.Box3();
  for (const mesh of hero) box.union(new THREE.Box3().setFromObject(mesh));
  const size = box.getSize(new THREE.Vector3());
  const scale = info.height / Math.max(0.01, size.y);
  const center = box.getCenter(new THREE.Vector3());
  const normalize = new THREE.Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z));
  const bake = (mesh) => {
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(normalize, mesh.matrixWorld));
    return geometry;
  };
  const radiusOf = (geometry) => {
    geometry.computeBoundingSphere();
    return geometry.boundingSphere.radius;
  };

  // Level 0: one mesh per material.
  const heroByMaterial = new Map();
  for (const mesh of hero) {
    const name = mesh.material.name;
    if (!heroByMaterial.has(name)) heroByMaterial.set(name, []);
    heroByMaterial.get(name).push(bake(mesh));
  }
  const lod0 = [];
  for (const [name, list] of heroByMaterial) {
    const geometry = mergeOrSingle(list);
    if (!geometry || !materials[name]) continue;
    lod0.push({ name, geometry, material: materials[name], radius: radiusOf(geometry) });
  }

  // Level 1: untextured body + the two glass materials.
  const body = [];
  const glass = [];
  const lit = [];
  for (const mesh of levels[1] || []) {
    const name = mesh.name.split('__')[1];
    const geometry = bake(mesh);
    if (name === GLASS) glass.push(geometry);
    else if (name === GLASS_LIT) lit.push(geometry);
    else body.push(bakeFlat(geometry, flatColor[name]));
  }
  const lod1 = [];
  const addLevel = (list, name, material) => {
    const geometry = mergeOrSingle(list);
    if (!geometry) return;
    lod1.push({ name, geometry, material, radius: radiusOf(geometry) });
  };
  addLevel(body, BODY, materials[BODY]);
  addLevel(glass, GLASS, materials[GLASS]);
  addLevel(lit, GLASS_LIT, materials[GLASS_LIT]);

  // Level 2: everything but the lit windows collapses into one vertex-coloured mesh.
  const farBody = [];
  const farLit = [];
  const shadow = [];
  for (const mesh of levels[2] || []) {
    const name = mesh.name.split('__')[1];
    const geometry = bake(mesh);
    if (name === GLASS_LIT) {
      farLit.push(geometry);
      continue;
    }
    if (SHADOW_PARTS.includes(name)) shadow.push(geometry.clone());
    farBody.push(bakeFlat(geometry, flatColor[name]));
  }
  const lod2 = { body: mergeOrSingle(farBody), lit: mergeOrSingle(farLit) };
  if (lod2.body) radiusOf(lod2.body);

  return {
    type,
    height: info.height,
    sourceSize: size,
    footprint: { width: size.x * scale, depth: size.z * scale },
    radius: Math.max(...lod0.map((part) => part.radius), 1),
    lod0,
    lod1,
    lod2,
    shadow: mergeOrSingle(shadow),
  };
}

export async function loadVillageKit({ base, onProgress }) {
  const loader = new GLTFLoader();
  const [hero, mid, far] = await Promise.all([
    loader.loadAsync(`${base}${KIT_FILES[0]}`),
    loader.loadAsync(`${base}${KIT_FILES[1]}`).catch(() => null),
    loader.loadAsync(`${base}${KIT_FILES[2]}`).catch(() => null),
  ]);
  const scenes = [hero.scene, mid?.scene, far?.scene];
  for (const scene of scenes) scene?.updateMatrixWorld(true);

  // One material per kit material, shared by every building type.
  const materials = {};
  const flatColor = {};
  hero.scene.traverse((child) => {
    if (!child.isMesh) return;
    const source = Array.isArray(child.material) ? child.material[0] : child.material;
    const name = source.name;
    if (materials[name]) return;
    const material = source.clone();
    material.side = THREE.FrontSide;
    material.shadowSide = THREE.FrontSide;
    material.vertexColors = true;
    materials[name] = material;
    const color = source.color.clone();
    const average = averageTextureColor(source.map);
    if (average) color.multiply(average);
    const tint = MEAN_TINT[name];
    if (tint) color.setRGB(color.r * tint[0], color.g * tint[1], color.b * tint[2]);
    flatColor[name] = color;
  });
  materials[BODY] = new THREE.MeshStandardMaterial({
    name: 'KitBody',
    vertexColors: true,
    roughness: 0.88,
    metalness: 0,
  });
  shared = { body: materials[BODY], glass: materials[GLASS], lit: materials[GLASS_LIT] };

  const templates = {};
  for (const [type, info] of Object.entries(TYPE_INFO)) {
    const levels = scenes.map((scene) => (scene ? collectLevel(scene, type) : null));
    if (!levels[0].length) continue;
    templates[type] = buildTemplate(type, info, levels, materials, flatColor);
    onProgress?.(type);
  }
  return templates;
}

function instanceColor(name, p, level, out) {
  const seed = Math.sin(p.x * 12.9898 + p.z * 78.233) * 43758.5453;
  const r = seed - Math.floor(seed);
  if (level > 0) {
    if (name === GLASS_LIT) return out.setRGB(1.0, 0.8 + r * 0.2, 0.55 + r * 0.2);
    if (name === BODY) {
      const v = 0.95 + r * 0.1;
      return out.setRGB(v, v, v);
    }
    return out.setRGB(1, 1, 1);
  }
  if (name === 'Plaster') return out.setRGB(0.98 + r * 0.12, 0.94 + r * 0.12, 0.86 + r * 0.11);
  if (name === 'WeatheredWood') return out.setRGB(1.02 + r * 0.16, 0.9 + r * 0.14, 0.72 + r * 0.12);
  if (name === 'DarkWood') return out.setRGB(0.92 + r * 0.16, 0.82 + r * 0.14, 0.68 + r * 0.12);
  if (name === 'RoofPlanks') return out.setRGB(0.82 + r * 0.12, 0.84 + r * 0.12, 0.88 + r * 0.12);
  if (name === 'Snow') return out.setRGB(0.92 + r * 0.06, 0.95 + r * 0.05, 0.98 + r * 0.04);
  if (name === GLASS_LIT) return out.setRGB(1.0, 0.8 + r * 0.2, 0.55 + r * 0.2);
  return out.setRGB(1, 1, 1);
}

function placementMatrix(p) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(p.x, p.y + 0.02, p.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.rotation, 0)),
    new THREE.Vector3(p.scale || 1, p.scale || 1, p.scale || 1)
  );
}

// Bake an instance tint into a geometry's vertex colours so baked copies look
// the same as instanced ones.
function tintGeometry(geometry, color) {
  const attr = geometry.attributes.color;
  const out = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < out.length / 3; i++) {
    out[i * 3] = (attr ? attr.getX(i) : 1) * color.r;
    out[i * 3 + 1] = (attr ? attr.getY(i) : 1) * color.g;
    out[i * 3 + 2] = (attr ? attr.getZ(i) : 1) * color.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return geometry;
}

export function addKitBuildings(group, templates, placements) {
  const cells = new Map();
  for (const p of placements) {
    const type = typeof p.type === 'string' ? p.type : (p.type === 0 ? 'chalet' : p.type === 1 ? 'chalet_large' : 'shop');
    if (!templates[type]) continue;
    const key = `${Math.floor(p.x / CELL_SIZE)}:${Math.floor(p.z / CELL_SIZE)}`;
    if (!cells.has(key)) cells.set(key, new Map());
    const cell = cells.get(key);
    if (!cell.has(type)) cell.set(type, []);
    cell.get(type).push(p);
  }

  const shadowMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const color = new THREE.Color();
  const heroMeshes = [];
  const lod = { cells: [], update: null };
  const hasLods = Object.values(templates).some((t) => t.lod1.length && t.lod2.body);

  for (const byType of cells.values()) {
    const center = new THREE.Vector3();
    let count = 0;
    let radius = 0;
    const sets = [[], []];
    const farBody = [];
    const farLit = [];
    const shadow = [];
    // Level 1 is baked per cell and material: three meshes per cell instead of
    // three per building type, which removes most of the mid-range draw calls.
    const mid = { [BODY]: [], [GLASS]: [], [GLASS_LIT]: [] };
    for (const [type, list] of byType) {
      const template = templates[type];
      const matrices = list.map(placementMatrix);
      for (const p of list) {
        center.x += p.x;
        center.y += p.y + template.height * 0.5;
        center.z += p.z;
        count++;
      }
      for (const part of template.lod0) {
        const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
        for (let i = 0; i < list.length; i++) {
          mesh.setMatrixAt(i, matrices[i]);
          mesh.setColorAt(i, instanceColor(part.name, list[i], 0, color));
        }
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = true;
        mesh.computeBoundingSphere();
        if (hasLods) {
          mesh.castShadow = false;
          mesh.visible = false;
        } else {
          mesh.castShadow = true;
        }
        group.add(mesh);
        sets[0].push(mesh);
        heroMeshes.push(mesh);
      }
      for (const part of template.lod1) {
        if (!mid[part.name]) continue;
        for (let i = 0; i < list.length; i++) {
          const geometry = part.geometry.clone().applyMatrix4(matrices[i]);
          mid[part.name].push(tintGeometry(geometry, instanceColor(part.name, list[i], 1, color)));
        }
      }
      for (let i = 0; i < list.length; i++) {
        if (template.lod2.body) farBody.push(template.lod2.body.clone().applyMatrix4(matrices[i]));
        if (template.lod2.lit) farLit.push(template.lod2.lit.clone().applyMatrix4(matrices[i]));
        if (template.shadow) shadow.push(template.shadow.clone().applyMatrix4(matrices[i]));
      }
    }
    center.multiplyScalar(1 / count);
    for (const [type, list] of byType) {
      for (const p of list) {
        radius = Math.max(radius, Math.hypot(p.x - center.x, p.z - center.z) + templates[type].radius * (p.scale || 1));
      }
    }

    const addStatic = (list, material, { cast = false, receive = true, visible = true } = {}) => {
      if (!list.length) return null;
      const geometry = mergeOrSingle(list);
      if (!geometry) return null;
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      mesh.frustumCulled = true;
      mesh.visible = visible;
      group.add(mesh);
      return mesh;
    };
    sets.push([
      addStatic(farBody, shared?.body, { visible: false }),
      addStatic(farLit, shared?.lit, { visible: false }),
    ]);
    if (hasLods) {
      sets[1] = [
        addStatic(mid[BODY], shared?.body, { visible: false }),
        addStatic(mid[GLASS], shared?.glass, { visible: false }),
        addStatic(mid[GLASS_LIT], shared?.lit, { visible: false }),
      ];
    }
    // The proxy is drawn in the main pass with colour and depth writes off, so only the
    // shadow pass sees it. Its silhouettes come from the level-2 volumes.
    if (hasLods) addStatic(shadow, shadowMaterial, { cast: true, receive: false });

    lod.cells.push({ center, radius, level: hasLods ? 1 : 0, sets });
  }

  if (hasLods) {
    lod.update = (camera) => {
      const cam = camera.position;
      for (const cell of lod.cells) {
        const d = Math.max(0, cell.center.distanceTo(cam) - cell.radius);
        let level = cell.level;
        if (level === 0) {
          if (d > LOD_RANGES[0] + LOD_HYSTERESIS) level = 1;
        } else if (level === 1) {
          if (d < LOD_RANGES[0] - LOD_HYSTERESIS) level = 0;
          else if (d > LOD_RANGES[1] + LOD_HYSTERESIS) level = 2;
        } else if (d < LOD_RANGES[1] - LOD_HYSTERESIS) {
          level = 1;
        }
        if (level === cell.level) continue;
        cell.level = level;
        for (let i = 0; i < cell.sets.length; i++) {
          for (const mesh of cell.sets[i]) if (mesh) mesh.visible = i === level;
        }
      }
    };
  }
  group.userData.kitLod = lod;
  return heroMeshes;
}
