import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry } from './rng.js';
import { addBridges } from './bridges.js';
import { addSkiSlope, addFunicular } from './ski.js';
import { smoothstep } from './noise.js';
import {
  VILLAGE, LAKE, CHURCH, PISTE, VILLAGE_ROADS, SQUARE, LODGE_SITES,
  riverDistance, pisteDistance, roadDistance,
} from './valley-config.js';
import {
  valueNoise, curveFrame, createStripRibbon, createDisc, createBatcher,
  createSurfaceSampler, createGroundMaterial, createMound,
} from './details.js';

// Carriageway: the strip texture is authored for this width, and the wheel
// tracks in it sit where the traffic's lanes put the cars' wheels.
const ROAD_WIDTH = 7.6;
const ROAD_LIFT = 0.045;
// Ploughed bank, as lateral distance from the road centre and height (fraction
// of the heap). The inner face is steep, the outer slope runs out gently and
// ends below the snow so the bank melts into the field instead of stopping at an
// edge.
const BANK_OFFSETS = [3.3, 3.65, 4.0, 4.45, 4.9, 5.6, 6.8];
const BANK_PROFILE = [-0.06, 0.45, 0.82, 1.0, 0.84, 0.42, -0.14];
// The inner face of a bank is the plough's working face: a little road dirt on it.
const BANK_TINT = [
  [0.84, 0.83, 0.81], [0.9, 0.895, 0.88], [0.96, 0.96, 0.955], [1, 1, 1],
  [1, 1, 1], [1, 1, 1], [1, 1, 1],
];
const DRIVEWAY_TAG = 1000;
// Steepest ground a house may stand on, as the height difference across its
// footprint. Beyond this the downhill half hangs in the air.
const MAX_FOOTPRINT_RELIEF = 2.4;

function makeSmokeTexture() {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.8)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.32)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function addBox(parts, material, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1)
  ));
  parts[material].push(geo);
}

function addGable(parts, material, width, depth, topY, height) {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(0, height);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    steps: 1,
    curveSegments: 2,
  });
  geo.translate(0, topY, -depth / 2);
  parts[material].push(geo);
}

function addWindow(parts, { x, y, z, w = 1.0, h = 1.1, face = 'front', shutters = true, sill = true }) {
  if (face === 'front' || face === 'back') {
    const dir = face === 'front' ? 1 : -1;
    addBox(parts, 'glass', w, h, 0.06, x, y, z + dir * 0.035);
    addBox(parts, 'trim', w + 0.28, 0.14, 0.12, x, y + h / 2 + 0.08, z + dir * 0.075);
    addBox(parts, 'trim', w + 0.28, 0.14, 0.12, x, y - h / 2 - 0.08, z + dir * 0.075);
    addBox(parts, 'trim', 0.14, h + 0.3, 0.12, x - w / 2 - 0.09, y, z + dir * 0.075);
    addBox(parts, 'trim', 0.14, h + 0.3, 0.12, x + w / 2 + 0.09, y, z + dir * 0.075);
    addBox(parts, 'trim', 0.07, h + 0.12, 0.1, x, y, z + dir * 0.105);
    addBox(parts, 'trim', w + 0.12, 0.065, 0.1, x, y + h * 0.16, z + dir * 0.105);
    if (shutters) {
      addBox(parts, 'trim', w * 0.38, h * 0.96, 0.07, x - w * 0.75, y, z + dir * 0.07);
      addBox(parts, 'trim', w * 0.38, h * 0.96, 0.07, x + w * 0.75, y, z + dir * 0.07);
    }
    if (sill) {
      addBox(parts, 'stone', w + 0.4, 0.11, 0.22, x, y - h / 2 - 0.24, z + dir * 0.1);
      addBox(parts, 'snow', w + 0.44, 0.07, 0.26, x, y - h / 2 - 0.17, z + dir * 0.12);
    }
  } else {
    const dir = face === 'right' ? 1 : -1;
    addBox(parts, 'glass', 0.06, h, w, x + dir * 0.035, y, z);
    addBox(parts, 'trim', 0.12, 0.14, w + 0.28, x + dir * 0.075, y + h / 2 + 0.08, z);
    addBox(parts, 'trim', 0.12, 0.14, w + 0.28, x + dir * 0.075, y - h / 2 - 0.08, z);
    addBox(parts, 'trim', 0.12, h + 0.3, 0.14, x + dir * 0.075, y, z - w / 2 - 0.09);
    addBox(parts, 'trim', 0.12, h + 0.3, 0.14, x + dir * 0.075, y, z + w / 2 + 0.09);
    addBox(parts, 'trim', 0.1, h + 0.12, 0.07, x + dir * 0.105, y, z);
    addBox(parts, 'trim', 0.1, 0.065, w + 0.12, x + dir * 0.105, y + h * 0.16, z);
    if (shutters) {
      addBox(parts, 'trim', 0.07, h * 0.96, w * 0.38, x + dir * 0.07, y, z - w * 0.75);
      addBox(parts, 'trim', 0.07, h * 0.96, w * 0.38, x + dir * 0.07, y, z + w * 0.75);
    }
  }
}

function addBalcony(parts, { width, depth, frontZ, y }) {
  addBox(parts, 'trim', width, 0.16, depth, 0, y, frontZ + depth / 2);
  addBox(parts, 'trim', width, 0.1, 0.1, 0, y + 1.0, frontZ + depth);
  addBox(parts, 'trim', 0.1, 1.0, depth, -width / 2, y + 0.5, frontZ + depth / 2);
  addBox(parts, 'trim', 0.1, 1.0, depth, width / 2, y + 0.5, frontZ + depth / 2);
  const slats = Math.floor(width / 0.42);
  for (let i = 0; i <= slats; i++) {
    const x = -width / 2 + (i / slats) * width;
    addBox(parts, 'trim', 0.065, 0.95, 0.06, x, y + 0.52, frontZ + depth);
  }
  addBox(parts, 'snow', width + 0.08, 0.08, depth + 0.08, 0, y + 1.06, frontZ + depth / 2);
}


function addSnowRoof(parts, { width, depth, topY, gableH, overhang = 0.7 }) {
  const halfDepth = depth / 2 + overhang;
  const ridgeY = topY + gableH;
  const slope = Math.atan2(gableH, halfDepth);
  const panelLen = Math.hypot(halfDepth, gableH);
  for (const side of [-1, 1]) {
    addBox(parts, 'roof', width + 0.4, 0.1, panelLen, 0, (topY + ridgeY) / 2 - 0.05, side * halfDepth / 2, side * slope, 0, 0);
    addBox(parts, 'snow', width + 0.55, 0.28, panelLen + 0.04, 0, (topY + ridgeY) / 2 + 0.11, side * halfDepth / 2, side * slope, 0, 0);
    addBox(parts, 'trim', width + 0.7, 0.15, 0.18, 0, topY + 0.04, side * halfDepth);
    for (const edge of [-1, 1]) {
      addBox(parts, 'trim', 0.16, 0.14, panelLen + 0.06, edge * (width / 2 + 0.22), (topY + ridgeY) / 2 + 0.02, side * halfDepth / 2, side * slope, 0, 0);
    }
  }
  addBox(parts, 'trim', width + 0.6, 0.12, 0.24, 0, ridgeY + 0.12, 0);
  addBox(parts, 'snow', width + 0.7, 0.12, 0.32, 0, ridgeY + 0.24, 0);
}

function buildChalet(parts) {
  const w = 7.2;
  const d = 5.8;
  const wallH = 3.2;
  const gableH = 2.3;
  const baseY = 0.7;
  const topY = baseY + wallH;

  addBox(parts, 'snow', w + 0.65, 0.34, d + 0.65, 0, 0.17, 0);
  addBox(parts, 'stone', w + 0.35, baseY, d + 0.35, 0, baseY / 2, 0);
  addBox(parts, 'snow', w + 0.5, 0.22, d + 0.5, 0, 0.11, 0);
  addBox(parts, 'wood', w, wallH, d, 0, baseY + wallH / 2, 0);
  addGable(parts, 'wood', w, d, topY, gableH);
  addGable(parts, 'snow', w + 0.12, d * 0.98, topY + 0.02, gableH + 0.02);
  addBox(parts, 'trim', w + 0.18, 0.14, d + 0.18, 0, baseY + 0.2, 0);
  addBox(parts, 'trim', w + 0.18, 0.12, d + 0.18, 0, topY - 0.08, 0);

  const ridgeY = topY + gableH;
  addSnowRoof(parts, { width: w, depth: d, topY, gableH, overhang: 0.72 });

  const frontZ = d / 2;
  addWindow(parts, { x: 0, y: topY + gableH * 0.36, z: frontZ, w: 0.72, h: 0.82, shutters: false, sill: false });
  addBox(parts, 'trim', 0.14, gableH * 0.72, 0.1, 0, topY + gableH * 0.38, frontZ + 0.06);
  addBox(parts, 'trim', w * 0.72, 0.13, 0.1, 0, topY + gableH * 0.18, frontZ + 0.06);
  addWindow(parts, { x: -1.75, y: 2.1, z: frontZ, w: 1.0, h: 1.15 });
  addWindow(parts, { x: 1.75, y: 2.1, z: frontZ, w: 1.0, h: 1.15 });
  addWindow(parts, { x: -1.75, y: 3.55, z: frontZ, w: 0.8, h: 0.7, shutters: false });
  addWindow(parts, { x: 1.75, y: 3.55, z: frontZ, w: 0.8, h: 0.7, shutters: false });
  addWindow(parts, { x: w / 2, y: 2.15, z: -0.7, w: 1.0, h: 1.1, face: 'right' });

  addBox(parts, 'trim', 1.25, 2.1, 0.12, 0, 1.75, frontZ + 0.05);
  addBox(parts, 'trim', 1.45, 0.12, 0.2, 0, 2.85, frontZ + 0.08);
  addBalcony(parts, { width: w * 0.82, depth: 1.35, frontZ: frontZ + 0.1, y: 2.85 });

  addBox(parts, 'stone', 0.8, 2.2, 0.8, 2.15, ridgeY + 0.3, -0.9);
  addBox(parts, 'snow', 0.95, 0.16, 0.95, 2.15, ridgeY + 1.45, -0.9);
}

function buildPlasterHouse(parts) {
  const w = 6.6;
  const d = 5.2;
  const wallH = 3.5;
  const gableH = 2.0;
  const baseY = 0.6;
  const topY = baseY + wallH;

  addBox(parts, 'snow', w + 0.6, 0.32, d + 0.6, 0, 0.16, 0);
  addBox(parts, 'stone', w + 0.3, baseY, d + 0.3, 0, baseY / 2, 0);
  addBox(parts, 'plaster', w, wallH, d, 0, baseY + wallH / 2, 0);
  addBox(parts, 'wood', w + 0.06, 0.9, d + 0.06, 0, topY - 0.42, 0);
  addGable(parts, 'wood', w, d, topY, gableH);
  addGable(parts, 'snow', w + 0.12, d * 0.98, topY + 0.02, gableH + 0.02);
  addBalcony(parts, { width: w * 0.74, depth: 1.2, frontZ: d / 2 + 0.08, y: 2.7 });
  for (const x of [-w / 2 + 0.16, w / 2 - 0.16]) {
    for (const z of [-d / 2 + 0.16, d / 2 - 0.16]) {
      addBox(parts, 'trim', 0.16, wallH, 0.16, x, baseY + wallH / 2, z);
    }
  }
  addBox(parts, 'trim', w + 0.2, 0.16, d + 0.2, 0, baseY + 0.28, 0);
  addBox(parts, 'trim', w + 0.2, 0.12, d + 0.2, 0, topY - 0.1, 0);

  const ridgeY = topY + gableH;
  addSnowRoof(parts, { width: w, depth: d, topY, gableH, overhang: 0.64 });

  const frontZ = d / 2;
  addWindow(parts, { x: 0, y: topY + gableH * 0.34, z: frontZ, w: 0.68, h: 0.78, shutters: false, sill: false });
  addWindow(parts, { x: -1.55, y: 2.15, z: frontZ, w: 0.95, h: 1.2 });
  addWindow(parts, { x: 1.55, y: 2.15, z: frontZ, w: 0.95, h: 1.2 });
  addWindow(parts, { x: -1.55, y: 3.45, z: frontZ, w: 0.8, h: 0.7, shutters: false });
  addWindow(parts, { x: 1.55, y: 3.45, z: frontZ, w: 0.8, h: 0.7, shutters: false });
  addWindow(parts, { x: w / 2, y: 2.15, z: 0.7, w: 0.95, h: 1.1, face: 'right' });
  addWindow(parts, { x: -w / 2, y: 2.15, z: -0.7, w: 0.95, h: 1.1, face: 'left' });

  addBox(parts, 'trim', 1.2, 2.05, 0.12, 0, 1.68, frontZ + 0.05);
  addBox(parts, 'trim', 1.4, 0.1, 0.2, 0, 2.76, frontZ + 0.08);
  addBox(parts, 'trim', 2.5, 0.12, 1.15, 0, 2.95, frontZ + 0.62);
  addBox(parts, 'snow', 2.65, 0.15, 1.25, 0, 3.08, frontZ + 0.62);
  addBox(parts, 'trim', 0.14, 2.1, 0.14, -1.05, 1.45, frontZ + 1.1);
  addBox(parts, 'trim', 0.14, 2.1, 0.14, 1.05, 1.45, frontZ + 1.1);
  addBox(parts, 'stone', 0.75, 2.1, 0.75, 1.9, ridgeY + 0.2, -0.6);
  addBox(parts, 'snow', 0.9, 0.14, 0.9, 1.9, ridgeY + 1.32, -0.6);
}

function buildBarn(parts) {
  const w = 8.4;
  const d = 6.4;
  const wallH = 3.8;
  const gableH = 2.6;
  const baseY = 0.45;
  const topY = baseY + wallH;

  addBox(parts, 'snow', w + 0.6, 0.32, d + 0.6, 0, 0.16, 0);
  addBox(parts, 'stone', w + 0.35, baseY, d + 0.35, 0, baseY / 2, 0);
  addBox(parts, 'wood', w, wallH, d, 0, baseY + wallH / 2, 0);
  addGable(parts, 'wood', w, d, topY, gableH);
  addGable(parts, 'snow', w + 0.12, d * 0.98, topY + 0.02, gableH + 0.02);
  addBox(parts, 'trim', w + 0.24, 0.18, d + 0.24, 0, baseY + 0.12, 0);
  addBox(parts, 'trim', w + 0.3, 0.14, d + 0.3, 0, topY - 0.08, 0);
  for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) {
    for (const z of [-d / 2 + 0.1, d / 2 - 0.1]) {
      addBox(parts, 'trim', 0.16, wallH, 0.16, x, baseY + wallH / 2, z);
    }
  }

  const ridgeY = topY + gableH;
  addSnowRoof(parts, { width: w, depth: d, topY, gableH, overhang: 0.76 });

  const frontZ = d / 2;
  addBox(parts, 'trim', 3.0, 2.6, 0.14, 0, 1.7, frontZ + 0.05);
  addBox(parts, 'trim', 3.2, 0.14, 0.2, 0, 3.05, frontZ + 0.08);
  addBox(parts, 'trim', 0.12, 2.6, 0.16, -1.5, 1.7, frontZ + 0.09);
  addBox(parts, 'trim', 0.12, 2.6, 0.16, 1.5, 1.7, frontZ + 0.09);
  addWindow(parts, { x: -2.4, y: 2.6, z: frontZ, w: 0.72, h: 0.72, shutters: false });
  addWindow(parts, { x: 2.4, y: 2.6, z: frontZ, w: 0.72, h: 0.72, shutters: false });
  addBox(parts, 'stone', 0.8, 2.4, 0.8, 2.4, ridgeY + 0.4, -0.9);
  addBox(parts, 'snow', 0.95, 0.15, 0.95, 2.4, ridgeY + 1.58, -0.9);
}


function addVillageFences(group, terrain, materials, roads, placements) {
  const parts = [];
  const nearHouse = (x, z) => {
    for (const h of placements) {
      if ((h.x - x) ** 2 + (h.z - z) ** 2 < 7.2 * 7.2) return true;
    }
    return false;
  };
  const addPost = (x, y, z) => {
    const geo = new THREE.BoxGeometry(0.22, 1.35, 0.22);
    geo.translate(x, y + 0.62, z);
    parts.push(geo);
  };
  const addRail = (ax, ay, az, bx, by, bz, height) => {
    const dir = new THREE.Vector3(bx - ax, 0, bz - az);
    const length = dir.length();
    if (length < 0.3 || length > 5.2) return;
    const geo = new THREE.BoxGeometry(0.13, 0.12, length);
    geo.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3((ax + bx) / 2, Math.min(ay, by) + height, (az + bz) / 2),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize()),
      new THREE.Vector3(1, 1, 1)
    ));
    parts.push(geo);
  };
  const roadChoices = [0, 2, 3];
  for (const index of roadChoices) {
    const curve = roads[index]?.curve;
    if (!curve) continue;
    const length = curve.getLength();
    const count = Math.floor(length / 3.2);
    for (const side of [-1, 1]) {
      let previous = null;
      for (let i = 1; i < count; i++) {
        const t = i / count;
        if (t < 0.1 || t > 0.92) { previous = null; continue; }
        const point = curve.getPointAt(t);
        const tangent = curve.getTangentAt(t).normalize();
        const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);
        const x = point.x + normal.x * side * 8.3;
        const z = point.z + normal.z * side * 8.3;
        if (nearHouse(x, z)) { previous = null; continue; }
        const y = terrain.sampleHeight(x, z) + 0.15;
        addPost(x, y, z);
        if (previous) {
          addRail(previous.x, previous.y, previous.z, x, y, z, 0.48);
          addRail(previous.x, previous.y, previous.z, x, y, z, 0.9);
        }
        previous = { x, y, z };
      }
    }
  }
  if (!parts.length) return;
  const normalized = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const geo = BufferGeometryUtils.mergeGeometries(normalized, false);
  if (!geo) return;
  const mesh = new THREE.Mesh(geo, materials.wood);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
}

function createMaterials(textures, anisotropy) {
  for (const set of Object.values(textures)) {
    for (const tex of Object.values(set)) {
      if (tex && tex.isTexture) {
        tex.anisotropy = anisotropy;
        tex.needsUpdate = true;
      }
    }
  }
  return {
    wood: new THREE.MeshStandardMaterial({ map: textures.wood.map, normalMap: textures.wood.normalMap, roughnessMap: textures.wood.roughnessMap, roughness: 1, metalness: 0, color: 0xcdb396 }),
    plaster: new THREE.MeshStandardMaterial({ map: textures.plaster.map, normalMap: textures.plaster.normalMap, roughnessMap: textures.plaster.roughnessMap, roughness: 1, metalness: 0 }),
    roof: new THREE.MeshStandardMaterial({ map: textures.roof.map, normalMap: textures.roof.normalMap, roughnessMap: textures.roof.roughnessMap, roughness: 1, metalness: 0.05 }),
    trim: new THREE.MeshStandardMaterial({ map: textures.wood.map, normalMap: textures.wood.normalMap, roughness: 0.84, metalness: 0, color: 0x6b4f3a }),
    stone: new THREE.MeshStandardMaterial({ map: textures.stone.map, normalMap: textures.stone.normalMap, roughness: 0.95, metalness: 0 }),
    snow: new THREE.MeshStandardMaterial({ map: textures.snow.map, normalMap: textures.snow.normalMap, roughness: 0.8, metalness: 0 }),
    glass: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true }),
    road: new THREE.MeshStandardMaterial({ map: textures.road.map, normalMap: textures.road.normalMap, roughnessMap: textures.road.roughnessMap, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x5c646a, roughness: 0.42, metalness: 0.7 }),
    red: new THREE.MeshStandardMaterial({ color: 0x9f2f2c, roughness: 0.5, metalness: 0.2 }),
  };
}

function makeRoadCurves() {
  return VILLAGE_ROADS.map((road, index) => {
    const points = road.map((p) => new THREE.Vector3(p.x, 0, p.z));
    return { curve: new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.4), index };
  });
}

function makePlacements(terrain, roads) {
  const random = mulberry(77123);
  const sample = terrain.sampleHeight;
  const placements = [];
  const TYPES = {
    chalet: { w: 9.3, d: 10.1, h: 8.2, radius: 5.1 },
    chalet_large: { w: 11.4, d: 12.2, h: 9.6, radius: 6.2 },
    chalet_plaster: { w: 9.5, d: 10.4, h: 8.6, radius: 5.2 },
    chalet_wing: { w: 13.2, d: 10.5, h: 8.5, radius: 7.0 },
    shop: { w: 8.6, d: 8.4, h: 8.0, radius: 4.5 },
    barn: { w: 10.5, d: 13.5, h: 7.8, radius: 5.4 },
    townhall: { w: 11.6, d: 10.0, h: 10.2, radius: 5.9 },
  };
  const roadSamples = roads.map(({ curve }) => {
    const n = Math.max(8, Math.ceil(curve.getLength() / 4));
    const pts = [];
    for (let i = 0; i <= n; i++) pts.push(curve.getPointAt(i / n));
    return pts;
  });
  const distToRoad = (x, z, skip = -1) => {
    let best = Infinity;
    for (let r = 0; r < roadSamples.length; r++) {
      if (r === skip) continue;
      const pts = roadSamples[r];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const abx = b.x - a.x, abz = b.z - a.z;
        const apx = x - a.x, apz = z - a.z;
        const len2 = abx * abx + abz * abz || 1;
        const t = Math.max(0, Math.min(1, (apx * abx + apz * abz) / len2));
        const dx = apx - abx * t, dz = apz - abz * t;
        best = Math.min(best, Math.hypot(dx, dz));
      }
    }
    return best;
  };
  const oval = (x, z) => {
    const cos = Math.cos(VILLAGE.rot), sin = Math.sin(VILLAGE.rot);
    const lx = (x - VILLAGE.x) * cos - (z - VILLAGE.z) * sin;
    const lz = (x - VILLAGE.x) * sin + (z - VILLAGE.z) * cos;
    return Math.sqrt((lx / VILLAGE.rx) ** 2 + (lz / VILLAGE.rz) ** 2);
  };
  const tooClose = (x, z, radius) => {
    for (const p of placements) {
      const pr = TYPES[p.type]?.radius || 7;
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < (radius + pr + 0.4) ** 2) return true;
    }
    return false;
  };
  const valid = (x, z, type, skipRoad) => {
    const h = sample(x, z);
    const dx = (sample(x + 5, z) - sample(x - 5, z)) / 10;
    const dz = (sample(x, z + 5) - sample(x, z - 5)) / 10;
    const ny = 1 / Math.hypot(dx, 1, dz);
    const dims = TYPES[type];
    if (ny < 0.82) return false;
    if (oval(x, z) > 0.95) return false;
    if (riverDistance(x, z) < 18) return false;
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.rx * 1.05) return false;
    if (pisteDistance(x, z) < 38) return false;
    if (Math.hypot(x - SQUARE.x, z - SQUARE.z) < SQUARE.r + dims.radius + 3) return false;
    if (Math.hypot(x - CHURCH.x, z - CHURCH.z) < 33) return false;
    for (const lodge of LODGE_SITES) {
      if (Math.hypot(x - lodge.x, z - lodge.z) < 27 + dims.radius) return false;
    }
    // The building must sit outside every carriageway, not just its own road.
    if (distToRoad(x, z) < dims.d / 2 + 3.6) return false;
    if (tooClose(x, z, dims.radius)) return false;
    return { h, ny };
  };
  // Lowest and highest ground under a building's footprint. The village is built
  // on a hillside, so this is what decides whether a plot is buildable and how
  // deep the house sits.
  const footprint = (x, z, rotation, dims) => {
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const hw = dims.w / 2;
    const hd = dims.d / 2;
    let low = sample(x, z);
    let high = low;
    for (const lx of [-hw, 0, hw]) {
      for (const lz of [-hd, 0, hd]) {
        const h = sample(x + lx * cos + lz * sin, z - lx * sin + lz * cos);
        low = Math.min(low, h);
        high = Math.max(high, h);
      }
    }
    return { low, high };
  };
  const add = (x, z, type, rotation, drive = null) => {
    const dims = TYPES[type];
    const { low, high } = footprint(x, z, rotation, dims);
    placements.push({
      // Cut into the slope on the uphill side, basement wall on the downhill side.
      x, z, y: (low + high) / 2 - 0.3, rotation, type, low, high,
      scale: 1.0, width: dims.w, depth: dims.d, radius: dims.radius, drive,
    });
  };
  const pickType = (roadIndex, x, z) => {
    const nearSquare = Math.hypot(x - SQUARE.x, z - SQUARE.z) < 110;
    const roll = random();
    if (roadIndex === 0) {
      if (nearSquare) return roll < 0.42 ? 'shop' : roll < 0.72 ? 'chalet_large' : 'chalet';
      return roll < 0.42 ? 'chalet_large' : roll < 0.58 ? 'chalet_plaster' : roll < 0.68 ? 'chalet_wing' : roll < 0.9 ? 'chalet' : 'shop';
    }
    if (roadIndex === 4 && random() < 0.55) return 'barn';
    if (nearSquare) return roll < 0.36 ? 'chalet_large' : roll < 0.56 ? 'chalet_plaster' : roll < 0.66 ? 'chalet_wing' : roll < 0.84 ? 'chalet' : 'shop';
    return roll < 0.32 ? 'chalet' : roll < 0.48 ? 'chalet_plaster' : roll < 0.58 ? 'chalet_wing' : roll < 0.84 ? 'chalet_large' : 'barn';
  };

  // Street-front plots. Every plot fronts a carriageway and gets a short driveway.
  for (let roadIndex = 0; roadIndex < roads.length && placements.length < 280; roadIndex++) {
    const { curve } = roads[roadIndex];
    const length = curve.getLength();
    const step = 13.2;
    const count = Math.max(2, Math.floor(length / step));
    for (let i = 1; i < count && placements.length < 280; i++) {
      const t = i / count;
      const p = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t).normalize();
      const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);
      for (const side of [-1, 1]) {
        if (placements.length >= 280) break;
        if (random() < 0.08) continue;
        const type = pickType(roadIndex, p.x, p.z);
        const dims = TYPES[type];
        const setback = type === 'shop' ? 5.0 : 6.0;
        const offset = 3.2 + setback + dims.d / 2;
        const x = p.x + normal.x * side * offset;
        const z = p.z + normal.z * side * offset;
        const check = valid(x, z, type, roadIndex);
        if (!check) continue;
        const dir = new THREE.Vector3(p.x - x, 0, p.z - z).normalize();
        const rotation = Math.atan2(dir.x, dir.z) + (random() - 0.5) * 0.06;
        const roadEdge = new THREE.Vector3(p.x - dir.x * 3.2, 0, p.z - dir.z * 3.2);
        add(x, z, type, rotation, {
          endX: roadEdge.x, endZ: roadEdge.z,
          startX: x + dir.x * (dims.d / 2),
          startZ: z + dir.z * (dims.d / 2),
          width: type === 'shop' ? 2.8 : 2.3,
        });
      }
    }
  }

  // The market square: four formal frontages facing the fountain.
  const squarePlots = [
    { type: 'townhall', x: SQUARE.x, z: SQUARE.z + 54, rot: Math.PI },
    { type: 'chalet_large', x: SQUARE.x + 54, z: SQUARE.z, rot: -Math.PI / 2 },
    { type: 'shop', x: SQUARE.x - 54, z: SQUARE.z, rot: Math.PI / 2 },
    { type: 'shop', x: SQUARE.x, z: SQUARE.z - 54, rot: 0 },
  ];
  for (const plot of squarePlots) {
    if (tooClose(plot.x, plot.z, TYPES[plot.type].radius)) continue;
    add(plot.x, plot.z, plot.type, plot.rot, null);
  }

  // A farm cluster at the western bridge lane.
  const farmPlots = [
    { type: 'barn', x: -70, z: 485, rot: 0.2 },
    { type: 'chalet', x: -50, z: 460, rot: 0.35 },
    { type: 'barn', x: 20, z: 715, rot: 1.9 },
  ];
  for (const plot of farmPlots) {
    if (tooClose(plot.x, plot.z, TYPES[plot.type].radius)) continue;
    add(plot.x, plot.z, plot.type, plot.rot, null);
  }
  const clearance = (p) => {
    const dims = TYPES[p.type] || { d: 9, radius: 5 };
    return distToRoad(p.x, p.z) > dims.d / 2 + 4.2;
  };
  // A plot that falls ten metres from corner to corner is not a building site.
  const buildable = (p) => p.high - p.low <= MAX_FOOTPRINT_RELIEF;
  return placements.filter(clearance).filter(buildable);
}

function buildInstancedArchetypes(group, archetypes, placements, materials) {
  for (let type = 0; type < archetypes.length; type++) {
    const relevant = placements.filter((p) => p.type === type);
    if (!relevant.length) continue;
    const parts = archetypes[type];
    for (const materialName of Object.keys(parts)) {
      if (!parts[materialName].length) continue;
      const normalized = parts[materialName].map((g) => (g.index ? g.toNonIndexed() : g));
      const geo = BufferGeometryUtils.mergeGeometries(normalized, false);
      if (!geo) continue;
      const mesh = new THREE.InstancedMesh(geo, materials[materialName], relevant.length);
      for (let i = 0; i < relevant.length; i++) {
        const p = relevant[i];
        const matrix = new THREE.Matrix4().compose(
          new THREE.Vector3(p.x, p.y, p.z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.rotation, 0)),
          new THREE.Vector3(p.scale, p.scale, p.scale)
        );
        mesh.setMatrixAt(i, matrix);
        if (materialName === 'glass') {
          mesh.setColorAt(i, p.lit ? new THREE.Color(1.15, 0.55, 0.18) : new THREE.Color(0.02, 0.035, 0.055));
        } else if (materialName === 'wood') {
          mesh.setColorAt(i, new THREE.Color(0.84 + p.scale * 0.08, 0.87, 0.82));
        } else if (materialName === 'plaster') {
          mesh.setColorAt(i, new THREE.Color(0.96, 0.95, 0.9));
        } else if (materialName === 'roof') {
          mesh.setColorAt(i, new THREE.Color(0.9, 0.92, 0.95));
        } else if (materialName === 'snow') {
          mesh.setColorAt(i, new THREE.Color(0.94, 0.97, 1.0));
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
}

// ── Village ground ────────────────────────────────────────────────────────────
// Everything that lies on the snow is built against the triangulated terrain
// surface, merged into one mesh per material, and drawn in a fixed order of
// layers (shade, square, driveways, paths, road, banks) so that no decal has to
// be sorted against another.

function straightFrame(x, z, ux, uz, length) {
  return (t) => ({ x: x + ux * t * length, z: z + uz * t * length, nx: -uz, nz: ux });
}

function addDecal(group, parts, material, renderOrder) {
  if (!parts.length) return null;
  const geometry = BufferGeometryUtils.mergeGeometries(parts, false);
  if (!geometry) return null;
  for (const part of parts) part.dispose();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = renderOrder;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

// Dense points along every road (tag = road index) and every driveway
// (tag = DRIVEWAY_TAG) in a coarse grid, so ground geometry can ask how far it
// is from the things that have to cut through it.
function createRoadIndex(roads, driveways) {
  const cell = 8;
  const cells = new Map();
  const key = (ix, iz) => (ix + 2048) * 4096 + (iz + 2048);
  const insert = (x, z, tag) => {
    const k = key(Math.floor(x / cell), Math.floor(z / cell));
    let list = cells.get(k);
    if (!list) cells.set(k, (list = []));
    list.push({ x, z, tag });
  };
  roads.forEach(({ curve }, tag) => {
    const n = Math.ceil(curve.getLength() / 1.5);
    for (let i = 0; i <= n; i++) {
      const p = curve.getPointAt(i / n);
      insert(p.x, p.z, tag);
    }
  });
  for (const d of driveways) {
    const n = Math.max(2, Math.ceil(d.length / 0.75));
    for (let i = 0; i <= n; i++) {
      insert(d.startX + ((d.endX - d.startX) * i) / n, d.startZ + ((d.endZ - d.startZ) * i) / n, DRIVEWAY_TAG);
    }
  }
  // Smallest distance to a point the predicate accepts, or `radius` if none is
  // that close; `hit` receives the nearest point.
  const distance = (x, z, radius, accept, hit = null) => {
    let best = radius;
    const x0 = Math.floor((x - radius) / cell);
    const x1 = Math.floor((x + radius) / cell);
    const z0 = Math.floor((z - radius) / cell);
    const z1 = Math.floor((z + radius) / cell);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const list = cells.get(key(ix, iz));
        if (!list) continue;
        for (const p of list) {
          if (!accept(p.tag)) continue;
          const d = Math.hypot(p.x - x, p.z - z);
          if (d < best) {
            best = d;
            if (hit) Object.assign(hit, p);
          }
        }
      }
    }
    return best;
  };
  return { distance };
}

// Wind-drift shading over the whole village floor: one mesh on the terrain's own
// grid, so it is parallel to the ground everywhere, darkening the hollows between
// drifts with the terrain's own drift field.
function addGroundShading(group, surface, material) {
  const grid = surface.grid;
  if (!grid) return;
  const { minX, minZ, step, n, diagonal } = grid;
  const reach = Math.max(VILLAGE.rx, VILLAGE.rz) + 30;
  const ix0 = Math.max(0, Math.floor((VILLAGE.x - reach - minX) / step));
  const ix1 = Math.min(n - 1, Math.ceil((VILLAGE.x + reach - minX) / step));
  const iz0 = Math.max(0, Math.floor((VILLAGE.z - reach - minZ) / step));
  const iz1 = Math.min(n - 1, Math.ceil((VILLAGE.z + reach - minZ) / step));
  const cols = ix1 - ix0 + 1;
  const positions = [];
  const normals = [];
  const colors = [];
  const indices = [];
  const cos = Math.cos(VILLAGE.rot);
  const sin = Math.sin(VILLAGE.rot);
  for (let iz = iz0; iz <= iz1; iz++) {
    for (let ix = ix0; ix <= ix1; ix++) {
      const x = minX + ix * step;
      const z = minZ + iz * step;
      const lx = (x - VILLAGE.x) * cos - (z - VILLAGE.z) * sin;
      const lz = (x - VILLAGE.x) * sin + (z - VILLAGE.z) * cos;
      const oval = Math.sqrt((lx / VILLAGE.rx) ** 2 + (lz / VILLAGE.rz) ** 2);
      const patchy = 0.3 + 0.7 * valueNoise(x * 0.011 + 3.1, z * 0.011 - 7.7);
      positions.push(x, surface(x, z) + 0.02, z);
      if (surface.normals) {
        const i = (iz * n + ix) * 3;
        normals.push(surface.normals.array[i], surface.normals.array[i + 1], surface.normals.array[i + 2]);
      }
      colors.push(1, 1, 1, (1 - smoothstep(0.78, 1.02, oval)) * patchy);
    }
  }
  for (let iz = 0; iz < iz1 - iz0; iz++) {
    for (let ix = 0; ix < cols - 1; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      if (diagonal) indices.push(a, c, b, b, c, d);
      else indices.push(a, d, b, a, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (normals.length) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  if (!normals.length) geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -6;
  mesh.receiveShadow = true;
  group.add(mesh);
}

// Soft contact shade around every building, laid on the ground rather than
// floated over it: a patch per house, opaque under the footprint and fading out
// over three metres.
function addContactShade(group, surface, placements, material) {
  const parts = [];
  const cells = 4;
  const margin = 3.2;
  for (const p of placements) {
    const cos = Math.cos(p.rotation);
    const sin = Math.sin(p.rotation);
    const hw = (p.width || 9) / 2;
    const hd = (p.depth || 10) / 2;
    const positions = [];
    const uvs = [];
    const colors = [];
    const indices = [];
    for (let j = 0; j <= cells; j++) {
      for (let i = 0; i <= cells; i++) {
        const lx = ((i / cells) * 2 - 1) * (hw + margin);
        const lz = ((j / cells) * 2 - 1) * (hd + margin);
        const x = p.x + lx * cos + lz * sin;
        const z = p.z - lx * sin + lz * cos;
        positions.push(x, surface(x, z) + 0.03, z);
        uvs.push(i / cells, j / cells);
        const out = Math.hypot(Math.max(0, Math.abs(lx) - hw), Math.max(0, Math.abs(lz) - hd));
        colors.push(1, 1, 1, 1 - smoothstep(0, margin, out));
      }
    }
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        const a = j * (cells + 1) + i;
        const b = a + 1;
        const c = a + cells + 1;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    parts.push(geometry);
  }
  addDecal(group, parts, material, -6);
}

// Stone basement under the houses that stand on a slope: on the downhill side
// the ground falls away from the building's base, and this closes the gap with a
// wall instead of leaving the house hanging in the air. One mesh for all.
function addFoundations(group, placements, material) {
  const batch = createBatcher();
  const tile = 3.2;
  for (const p of placements) {
    if (p.low === undefined) continue;
    const base = p.y + 0.02;
    if (base - p.low < 0.12) continue;
    const top = base + 0.06;
    const bottom = p.low - 0.45;
    const w = (p.width || 9) - 0.5;
    const d = (p.depth || 10) - 0.5;
    const h = top - bottom;
    const geometry = new THREE.BoxGeometry(w, h, d);
    const uv = geometry.attributes.uv;
    const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) {
      for (let k = 0; k < 4; k++) {
        const i = f * 4 + k;
        uv.setXY(i, (uv.getX(i) * faces[f][0]) / tile, (uv.getY(i) * faces[f][1]) / tile);
      }
    }
    batch.add(geometry, material, p.x, (top + bottom) / 2, p.z, 0, p.rotation, 0);
  }
  batch.build(group);
}

function addWoodpiles(group, terrain, placements, materials) {
  const logs = [];
  const logGeo = new THREE.CylinderGeometry(0.1, 0.1, 1.7, 6);
  logGeo.rotateZ(Math.PI / 2);
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 5; i++) {
      const g = logGeo.clone();
      g.translate(0, 0.16 + row * 0.21, (i - 2) * 0.22 + (row % 2) * 0.10);
      logs.push(g);
    }
  }
  const woodGeo = BufferGeometryUtils.mergeGeometries(logs, false);
  const snowGeo = new THREE.BoxGeometry(1.7, 0.10, 1.30);
  snowGeo.translate(0, 0.80, 0);
  const random = mulberry(8843);
  const spots = [];
  for (const p of placements) {
    if (random() < 0.42) continue;
    if (p.type === 'townhall') continue;
    const w = p.width || 9;
    const d = p.depth || 10;
    const localSide = random() < 0.5 ? -1 : 1;
    const lx = localSide * (w * 0.36 + 1.1);
    const lz = -d * 0.36 - random() * 0.8;
    const c = Math.cos(p.rotation), sn = Math.sin(p.rotation);
    const x = p.x + lx * c + lz * sn;
    const z = p.z - lx * sn + lz * c;
    spots.push({ x, z, rot: p.rotation + (random() - 0.5) * 0.35, scale: 0.85 + random() * 0.3 });
  }
  const pile = new THREE.InstancedMesh(woodGeo, materials.wood, spots.length);
  const caps = new THREE.InstancedMesh(snowGeo, materials.snow, spots.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < spots.length; i++) {
    const p = spots[i];
    dummy.position.set(p.x, terrain.sampleHeight(p.x, p.z) + 0.02, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    pile.setMatrixAt(i, dummy.matrix);
    caps.setMatrixAt(i, dummy.matrix);
  }
  pile.instanceMatrix.needsUpdate = true;
  caps.instanceMatrix.needsUpdate = true;
  pile.castShadow = true;
  pile.receiveShadow = true;
  caps.receiveShadow = true;
  pile.frustumCulled = false;
  caps.frustumCulled = false;
  group.add(pile);
  group.add(caps);
}

// Trodden ways across the village: the square to the church and the lanes
// around it. One strip per way, all in one mesh.
function addFootpaths(group, surface, material, heaps, random) {
  // The ways out of the square start at the edge of the paving, not at the fountain.
  const fromSquare = (next) => {
    const dx = next[0] - SQUARE.x;
    const dz = next[1] - SQUARE.z;
    const d = Math.hypot(dx, dz);
    return [SQUARE.x + (dx / d) * 19, SQUARE.z + (dz / d) * 19];
  };
  const paths = [
    [fromSquare([310, 430]), [310, 430], [250, 380], [178, 332]],
    [fromSquare([330, 590]), [330, 590], [300, 650]],
    [fromSquare([250, 540]), [250, 540], [180, 560]],
    [fromSquare([390, 540]), [390, 540], [450, 500]],
    [[180, 332], [160, 450], [190, 530]],
  ];
  const parts = [];
  for (const pts of paths) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], 0, p[1])), false, 'catmullrom', 0.35);
    const length = curve.getLength();
    parts.push(createStripRibbon({
      length, frame: curveFrame(curve), width: 1.5, lift: 0.03, across: 3,
      uvLength: 6.6, sampleHeight: surface, step: 2.2, fade: 2, vOffset: random(),
    }));
    // A few heaps where the path has been shovelled clear.
    const frame = curveFrame(curve);
    const count = Math.floor(length / 34);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.3 + random() * 0.4) / count;
      const { x, z, nx, nz } = frame(t);
      const side = random() < 0.5 ? -1 : 1;
      const off = 1.5 + random() * 0.6;
      heaps.push({ x: x + nx * side * off, z: z + nz * side * off, radius: 0.6 + random() * 0.5, height: 0.32 + random() * 0.2 });
    }
  }
  addDecal(group, parts, material, -3);
}

function createChurch(terrain, materials) {
  const group = new THREE.Group();
  group.position.set(CHURCH.x, terrain.sampleHeight(CHURCH.x, CHURCH.z) - 0.2, CHURCH.z);
  group.rotation.y = 0.16;
  const parts = { stone: [], plaster: [], trim: [], roof: [], snow: [], glass: [] };
  const w = 9;
  const d = 15;
  const h = 5;
  addBox(parts, 'stone', w + 0.4, 0.8, d + 0.4, 0, 0.4, 0);
  addBox(parts, 'plaster', w, h, d, 0, 0.8 + h / 2, 0);
  addGable(parts, 'plaster', w, d, 0.8 + h, 2.8);
  addBox(parts, 'trim', w + 0.3, 0.24, d + 0.3, 0, 0.7, 0);
  const ridgeY = 0.8 + h + 2.8;
  addSnowRoof(parts, { width: w, depth: d, topY: 0.8 + h, gableH: 2.8, overhang: 0.56 });
  for (const x of [-2.6, 2.6]) {
    addWindow(parts, { x, y: 3.2, z: d / 2, w: 0.9, h: 1.6, shutters: false });
  }
  const towerX = 0;
  const towerZ = d / 2 + 1.3;
  addBox(parts, 'stone', 4.1, 0.8, 4.1, towerX, 0.4, towerZ);
  addBox(parts, 'plaster', 3.9, 15.5, 3.9, towerX, 0.8 + 7.75, towerZ);
  addBox(parts, 'trim', 4.2, 0.18, 4.2, towerX, 8.2, towerZ);
  addBox(parts, 'trim', 4.2, 0.18, 4.2, towerX, 15.8, towerZ);
  const spire = new THREE.ConeGeometry(3.1, 7.5, 4, 1, false);
  spire.rotateY(Math.PI / 4);
  spire.translate(towerX, 16.7 + 3.75, towerZ);
  parts.roof.push(spire);
  const crossV = new THREE.BoxGeometry(0.18, 2.2, 0.18);
  crossV.translate(towerX, 28.3, towerZ);
  parts.trim.push(crossV);
  const crossH = new THREE.BoxGeometry(1.2, 0.18, 0.18);
  crossH.translate(towerX, 28.65, towerZ);
  parts.trim.push(crossH);
  addWindow(parts, { x: towerX, y: 12.4, z: towerZ + 2.0, w: 1.0, h: 1.5, shutters: false });
  const clock = new THREE.CylinderGeometry(0.95, 0.95, 0.08, 24);
  clock.rotateX(Math.PI / 2);
  clock.translate(towerX, 10.7, towerZ + 2.01);
  parts.trim.push(clock);
  const clockHand = new THREE.BoxGeometry(0.08, 0.65, 0.06);
  clockHand.translate(towerX, 10.9, towerZ + 2.08);
  parts.trim.push(clockHand);
  for (const materialName of Object.keys(parts)) {
    if (!parts[materialName].length) continue;
    const normalized = parts[materialName].map((g) => (g.index ? g.toNonIndexed() : g));
    const geo = BufferGeometryUtils.mergeGeometries(normalized, false);
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, materials[materialName]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function addSkiLift(group, terrain, materials) {
  const points = PISTE.map((p) => new THREE.Vector3(p.x, 0, p.z));
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.25);
  const towerTs = [0.08, 0.25, 0.42, 0.59, 0.76, 0.93];
  const supportsLeft = [];
  const supportsRight = [];
  const random = mulberry(4902);
  // Pylons, cross-arms and both cables are static, so they are one mesh.
  const steel = createBatcher();
  const euler = new THREE.Euler();
  const up = new THREE.Vector3(0, 1, 0);
  const turn = new THREE.Quaternion();
  for (const t of towerTs) {
    const p = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);
    const ground = terrain.sampleHeight(p.x, p.z);
    const height = 19;
    steel.add(new THREE.CylinderGeometry(0.32, 0.55, height, 8), materials.metal, p.x, ground + height / 2, p.z);
    steel.add(new THREE.BoxGeometry(7.2, 0.28, 0.35), materials.metal, p.x, ground + height, p.z, 0, Math.atan2(tangent.x, tangent.z), 0);
    for (const side of [-1, 1]) {
      const support = new THREE.Vector3(p.x + normal.x * side * 3.25, ground + height + 0.2, p.z + normal.z * side * 3.25);
      (side > 0 ? supportsRight : supportsLeft).push(support);
      steel.add(new THREE.CylinderGeometry(0.08, 0.08, 0.6, 6), materials.metal, support.x, support.y, support.z);
    }
  }
  for (const list of [supportsLeft, supportsRight]) {
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i];
      const b = list[i + 1];
      const dir = b.clone().sub(a);
      const length = dir.length();
      euler.setFromQuaternion(turn.setFromUnitVectors(up, dir.normalize()));
      steel.add(new THREE.CylinderGeometry(0.065, 0.065, length, 5), materials.metal,
        (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, euler.x, euler.y, euler.z);
    }
  }
  steel.build(group);
  const leftCurve = new THREE.CatmullRomCurve3(supportsLeft, false, 'catmullrom', 0.2);
  // The cabins move, so they stay instanced: one draw call per part, not per cabin.
  const cabinParts = [
    [new THREE.BoxGeometry(2.4, 2.0, 3.1).translate(0, -2.2, 0), materials.red],
    [new THREE.BoxGeometry(2.7, 0.22, 3.3).translate(0, -1.08, 0), materials.snow],
    [new THREE.CylinderGeometry(0.08, 0.08, 2.3, 6).translate(0, -0.55, 0), materials.metal],
    [new THREE.BoxGeometry(2.0, 0.75, 0.06).translate(0, -2.0, 1.58), materials.glass],
  ].map(([geometry, material]) => {
    const mesh = new THREE.InstancedMesh(geometry, material, 4);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  });
  const matrix = new THREE.Matrix4();
  const point = new THREE.Vector3();
  const cabins = [];
  for (let i = 0; i < 4; i++) {
    cabins.push({ index: i, offset: i * 0.22, speed: 0.008 + random() * 0.003 });
  }
  return {
    update(time) {
      for (const c of cabins) {
        const t = (time * c.speed + c.offset) % 1;
        leftCurve.getPointAt(t, point);
        matrix.makeTranslation(point.x, point.y, point.z);
        for (const mesh of cabinParts) {
          mesh.setMatrixAt(c.index, matrix);
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    },
  };
}


// Ploughed banks along both sides of every road. The bank is broken wherever
// another road, a driveway or the square takes over, and at the ends of the road,
// by sinking it under the snow rather than by leaving a gap with an end cap.
function addSnowbanks(group, surface, roads, index, material) {
  const parts = [];
  const columns = BANK_OFFSETS.length;
  roads.forEach(({ curve }, roadIndex) => {
    const length = curve.getLength();
    const segments = Math.max(8, Math.ceil(length / 3.2));
    const frame = curveFrame(curve);
    for (const side of [-1, 1]) {
      const positions = [];
      const uvs = [];
      const colors = [];
      const indices = [];
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const s = t * length;
        const { x: cx, z: cz, nx, nz } = frame(t);
        const ends = smoothstep(0, 16, Math.min(s, length - s));
        const heap = 0.5 + 0.42 * valueNoise(s * 0.19 + side * 7.3, roadIndex * 3.1);
        for (let j = 0; j < columns; j++) {
          const wobble = j === 0 ? 0 : (valueNoise(s * 0.45 + j * 1.7, roadIndex + side * 5.1) - 0.5) * 0.4;
          const lateral = BANK_OFFSETS[j] + wobble;
          const x = cx + nx * side * lateral;
          const z = cz + nz * side * lateral;
          let open = smoothstep(4.4, 7.2, index.distance(x, z, 7.2, (tag) => tag !== roadIndex && tag < DRIVEWAY_TAG));
          open = Math.min(open, smoothstep(1.7, 3.3, index.distance(x, z, 3.3, (tag) => tag >= DRIVEWAY_TAG)));
          open = Math.min(open, smoothstep(SQUARE.r - 1, SQUARE.r + 4, Math.hypot(x - SQUARE.x, z - SQUARE.z)));
          open *= ends;
          const lump = BANK_PROFILE[j] > 0
            ? (valueNoise(s * 0.8 + j * 3.3, roadIndex * 1.7 + side) - 0.5) * 0.14
            : 0;
          positions.push(x, surface(x, z) + (BANK_PROFILE[j] * heap + lump) * open - (1 - open) * 0.16, z);
          uvs.push(j / (columns - 1), s / 4);
          colors.push(BANK_TINT[j][0], BANK_TINT[j][1], BANK_TINT[j][2], 1);
        }
        if (i < segments) {
          for (let j = 0; j < columns - 1; j++) {
            const a = i * columns + j;
            const b = a + 1;
            const c = a + columns;
            const d = c + 1;
            if (side > 0) indices.push(a, b, c, b, d, c);
            else indices.push(a, c, b, b, c, d);
          }
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      parts.push(geometry);
    }
  });
  // Opaque snow: the bank's inner face is in the depth buffer before the road
  // decals are drawn, so it covers the edge of the strip beneath it.
  const mesh = addDecal(group, parts, material, -1);
  if (mesh) mesh.castShadow = true;
}

function addStreetLamps(group, surface, materials, roads) {
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffd8a3, emissive: 0xffb050, emissiveIntensity: 1.6, roughness: 0.35 });
  const parts = createBatcher();
  for (const { curve } of roads) {
    const frame = curveFrame(curve);
    const n = Math.max(2, Math.floor(curve.getLength() / 42));
    for (let i = 0; i < n; i++) {
      const { x: px, z: pz, nx, nz } = frame((i + 0.35) / n);
      const side = i % 2 ? 1 : -1;
      // At the edge of the carriageway, in front of the bank.
      const x = px + nx * side * 3.05;
      const z = pz + nz * side * 3.05;
      const h = surface(x, z);
      parts.add(new THREE.CylinderGeometry(0.07, 0.12, 4.3, 6), materials.metal, x, h + 1.85, z);
      const yaw = Math.atan2(-nz * side, nx * side);
      parts.add(new THREE.BoxGeometry(0.75, 0.08, 0.08), materials.metal, x - nx * side * 0.35, h + 3.95, z - nz * side * 0.35, 0, yaw, 0);
      const lx = x - nx * side * 0.70;
      const lz = z - nz * side * 0.70;
      parts.add(new THREE.BoxGeometry(0.30, 0.48, 0.30), lampMat, lx, h + 3.78, lz);
      parts.add(new THREE.ConeGeometry(0.26, 0.25, 4), materials.metal, lx, h + 4.10, lz);
      parts.add(new THREE.ConeGeometry(0.27, 0.08, 4), materials.snow, lx, h + 4.23, lz);
    }
  }
  for (const mesh of parts.build(group)) mesh.receiveShadow = false;
}

// Every road is one strip of the ploughed-road texture, all of them in one mesh.
// Where a road runs into one with priority (a lower index) its surface dissolves
// into the other's, so the junction shows one set of wheel tracks, not two.
function addRoads(group, surface, roads, index, material) {
  const parts = [];
  roads.forEach(({ curve }, roadIndex) => {
    const length = curve.getLength();
    const segments = Math.max(2, Math.ceil(length / 3.5));
    const geometry = createStripRibbon({
      length, frame: curveFrame(curve), width: ROAD_WIDTH, lift: ROAD_LIFT, across: 6,
      uvLength: 13.2, sampleHeight: surface, step: 3.5, fade: Math.min(4, Math.ceil(segments / 4)),
      vOffset: roadIndex * 0.37,
    });
    const position = geometry.attributes.position;
    const color = geometry.attributes.color;
    for (let i = 0; i < position.count; i++) {
      const d = index.distance(position.getX(i), position.getZ(i), 5.2, (tag) => tag < roadIndex);
      if (d < 5.2) color.setW(i, color.getW(i) * smoothstep(2.6, 5.2, d));
    }
    parts.push(geometry);
  });
  addDecal(group, parts, material, -2);
}

// Driveways and the trodden path from each front door, plus the heaps of snow
// that come with them: one beside the door, two where the plough has broken
// through the bank.
function addDriveways(group, surface, placements, materials, heaps, random) {
  const driveParts = [];
  const pathParts = [];
  for (const p of placements) {
    if (!p.drive) continue;
    const { startX, startZ, endX, endZ, width } = p.drive;
    const dx = endX - startX;
    const dz = endZ - startZ;
    const length = Math.hypot(dx, dz);
    if (length < 0.8 || length > 20) continue;
    const ux = dx / length;
    const uz = dz / length;
    const lx = -uz;
    const lz = ux;
    const w = width || 2.3;
    driveParts.push(createStripRibbon({
      length, frame: straightFrame(startX, startZ, ux, uz, length), width: w + 0.5, lift: 0.03,
      across: 3, uvLength: 8.8, sampleHeight: surface, step: 2.2, vOffset: random(),
    }));
    const side = random() < 0.5 ? -1 : 1;
    const lateral = side * (w / 2 + 1.3);
    const px = startX + lx * lateral * 0.3;
    const pz = startZ + lz * lateral * 0.3;
    const qx = endX + lx * lateral;
    const qz = endZ + lz * lateral;
    const pathLength = Math.hypot(qx - px, qz - pz);
    pathParts.push(createStripRibbon({
      length: pathLength, frame: straightFrame(px, pz, (qx - px) / pathLength, (qz - pz) / pathLength, pathLength),
      width: 1.5, lift: 0.03, across: 3, uvLength: 6.6, sampleHeight: surface, step: 2.2, fade: 1, vOffset: random(),
    }));
    // beside the door
    if (random() < 0.6) {
      const along = pathLength * (0.3 + random() * 0.25);
      heaps.push({
        x: px + ((qx - px) / pathLength) * along + lx * side * 1.2,
        z: pz + ((qz - pz) / pathLength) * along + lz * side * 1.2,
        radius: 0.45 + random() * 0.3,
        height: 0.28 + random() * 0.18,
      });
    }
    // where the plough broke through
    for (const s of [-1, 1]) {
      heaps.push({
        x: endX - ux * 1.2 + lx * s * (w / 2 + 1.0),
        z: endZ - uz * 1.2 + lz * s * (w / 2 + 1.0),
        radius: 0.75 + random() * 0.45,
        height: 0.42 + random() * 0.3,
      });
    }
  }
  addDecal(group, driveParts, materials.ground.driveway, -3);
  addDecal(group, pathParts, materials.ground.path, -3);
}

// Shovelled heaps: one mesh, each tilted to lie on the slope it stands on.
function addHeaps(group, surface, heaps, material, random) {
  const batch = createBatcher();
  for (const heap of heaps) {
    const y = surface(heap.x, heap.z);
    const slopeX = (surface(heap.x + 0.6, heap.z) - surface(heap.x - 0.6, heap.z)) / 1.2;
    const slopeZ = (surface(heap.x, heap.z + 0.6) - surface(heap.x, heap.z - 0.6)) / 1.2;
    batch.add(
      createMound({ radius: heap.radius, height: heap.height, seed: random() * 50, rings: 3, segments: 7, tint: [0.985, 0.985, 0.98] }),
      material, heap.x, y, heap.z, -Math.atan(slopeZ), random() * Math.PI * 2, Math.atan(slopeX)
    );
  }
  batch.build(group);
}

function addSquare(group, surface, materials, index, heaps, random) {
  const ground = (x, z) => surface(x, z);
  // A road runs through the square, so anything that would stand on it is moved
  // to the nearest spot that is clear of the carriageway.
  const clear = (x, z, margin) => {
    const hit = {};
    const d = index.distance(x, z, margin, () => true, hit);
    if (d >= margin) return { x, z };
    const push = (margin - d) / Math.max(d, 0.01);
    return { x: x + (x - hit.x) * push, z: z + (z - hit.z) * push };
  };

  // Trodden snow over the whole square, wet flagstones around the fountain.
  const plaza = createDisc({
    x: SQUARE.x, z: SQUARE.z, radius: SQUARE.r - 2, rings: 16, segments: 72, lift: 0.03,
    sampleHeight: ground, uvScale: 0.1,
    alpha: (r, x, z) => 1 - smoothstep(SQUARE.r - 11, SQUARE.r - 2, r + (valueNoise(x * 0.17, z * 0.17) - 0.5) * 6),
  });
  addDecal(group, [plaza], materials.ground.plaza, -5);
  const paving = createDisc({
    x: SQUARE.x, z: SQUARE.z, radius: 17, rings: 14, segments: 64, lift: 0.05,
    sampleHeight: ground, uvScale: 1 / 6.4,
    alpha: (r, x, z) => 1 - smoothstep(10.5, 17, r + (valueNoise(x * 0.3 + 9, z * 0.3) - 0.5) * 3),
  });
  addDecal(group, [paving], materials.ground.paving, -4);

  const props = createBatcher();
  const stone = materials.stone;
  const ice = new THREE.MeshStandardMaterial({ color: 0x7faebe, roughness: 0.15, metalness: 0.12 });

  // Fountain. The square is on a hillside, so it stands on a round stone base
  // that is cut into the slope on the uphill side and shows as a low wall on the
  // downhill side.
  let high = -Infinity;
  let low = Infinity;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const h = ground(SQUARE.x + Math.cos(a) * 4.6, SQUARE.z + Math.sin(a) * 4.6);
    high = Math.max(high, h);
    low = Math.min(low, h);
  }
  const fy = ground(SQUARE.x, SQUARE.z);
  const rim = Math.max(fy + 0.95, high + 0.2);
  const baseTop = rim - 1.1;
  const baseBottom = low - 0.7;
  props.add(new THREE.CylinderGeometry(4.5, 4.7, baseTop - baseBottom, 36), stone, SQUARE.x, (baseTop + baseBottom) / 2, SQUARE.z);
  props.add(new THREE.CylinderGeometry(3.6, 3.9, 1.15, 36), stone, SQUARE.x, rim - 0.575, SQUARE.z);
  props.add(new THREE.TorusGeometry(3.4, 0.22, 8, 36).rotateX(Math.PI / 2), materials.snow, SQUARE.x, rim + 0.02, SQUARE.z);
  props.add(new THREE.CylinderGeometry(3.25, 3.3, 0.12, 36), ice, SQUARE.x, rim - 0.13, SQUARE.z);
  props.add(new THREE.CylinderGeometry(0.5, 0.68, 3.5, 16), stone, SQUARE.x, rim + 1.6, SQUARE.z);
  props.add(new THREE.CylinderGeometry(1.7, 1.25, 0.36, 24), stone, SQUARE.x, rim + 3.3, SQUARE.z);
  props.add(new THREE.CylinderGeometry(1.5, 1.45, 0.08, 24), ice, SQUARE.x, rim + 3.5, SQUARE.z);
  props.add(new THREE.ConeGeometry(0.4, 1.3, 12), stone, SQUARE.x, rim + 4.15, SQUARE.z);
  props.add(
    new THREE.SphereGeometry(1.7, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 0.22, 1),
    materials.snow, SQUARE.x, rim + 3.5, SQUARE.z
  );

  // Market stalls. Each stands level on its uphill posts.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35;
    const r = SQUARE.r - 7.5;
    const spot = clear(SQUARE.x + Math.cos(a) * r, SQUARE.z + Math.sin(a) * r, 8);
    const yaw = -a + Math.PI;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    let top = -Infinity;
    for (const lx of [-1.35, 1.35]) {
      for (const lz of [-0.75, 0.75]) {
        top = Math.max(top, ground(spot.x + lx * cos + lz * sin, spot.z - lx * sin + lz * cos));
      }
    }
    const put = (geometry, material, lx = 0, ly = 0, lz = 0) => {
      props.add(geometry.translate(lx, ly, lz), material, spot.x, top + 0.02, spot.z, 0, yaw, 0);
    };
    put(new THREE.BoxGeometry(3.0, 0.95, 1.0), materials.wood, 0, 0.55, 0);
    put(new THREE.BoxGeometry(3.2, 0.12, 1.25), materials.trim, 0, 1.07, 0.05);
    for (const lx of [-1.35, 1.35]) {
      for (const lz of [-0.75, 0.75]) put(new THREE.BoxGeometry(0.09, 3.1, 0.09), materials.wood, lx, 0.75, lz);
    }
    put(new THREE.BoxGeometry(3.6, 0.10, 2.4).rotateX(-0.10), materials.red, 0, 2.32, 0);
    put(new THREE.BoxGeometry(3.5, 0.06, 2.3).rotateX(-0.10), materials.snow, 0, 2.40, 0);
    for (let g = 0; g < 5; g++) {
      put(new THREE.BoxGeometry(0.28, 0.22, 0.26), g % 2 ? materials.red : materials.trim, -1.1 + g * 0.55, 1.20, 0.10);
    }
  }

  // Village Christmas tree.
  const tree = clear(SQUARE.x - 23, SQUARE.z + 22, 8.5);
  const ty = ground(tree.x, tree.z);
  props.add(new THREE.CylinderGeometry(0.28, 0.36, 2.4, 8), materials.wood, tree.x, ty + 0.8, tree.z);
  const green = new THREE.MeshStandardMaterial({ color: 0x15351f, roughness: 0.9 });
  const litGreen = new THREE.MeshStandardMaterial({ color: 0x22442a, roughness: 0.8, emissive: 0x100800, emissiveIntensity: 0.15 });
  for (let i = 0; i < 5; i++) {
    const r = 3.0 - i * 0.46;
    props.add(new THREE.ConeGeometry(r, 2.2, 12), i % 2 ? green : litGreen, tree.x, ty + 1.7 + i * 1.25, tree.z);
    props.add(new THREE.ConeGeometry(r * 0.98, 0.32, 12), materials.snow, tree.x, ty + 2.55 + i * 1.25, tree.z);
  }
  const lights = new THREE.MeshStandardMaterial({ color: 0xffd49a, emissive: 0xff9b42, emissiveIntensity: 2.0 });
  for (let i = 0; i < 22; i++) {
    const a = i * 2.4;
    const rr = 2.7 - (i % 5) * 0.45;
    props.add(new THREE.SphereGeometry(0.055, 5, 4), lights, tree.x + Math.cos(a) * rr, ty + 2.2 + (i % 5) * 1.05, tree.z + Math.sin(a) * rr);
  }

  // Benches and lamps around the square.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const r = SQUARE.r - 6.5;
    const spot = clear(SQUARE.x + Math.cos(a) * r, SQUARE.z + Math.sin(a) * r, 8);
    const yaw = -a + Math.PI / 2;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const top = Math.max(
      ground(spot.x + 0.9 * cos, spot.z - 0.9 * sin),
      ground(spot.x - 0.9 * cos, spot.z + 0.9 * sin)
    );
    props.add(new THREE.BoxGeometry(2.4, 0.12, 0.55), materials.wood, spot.x, top + 0.55, spot.z, 0, yaw, 0);
    for (const lx of [-0.9, 0.9]) {
      props.add(new THREE.BoxGeometry(0.12, 1.0, 0.5), materials.metal, spot.x + lx * cos, top + 0.15, spot.z - lx * sin, 0, yaw, 0);
    }
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = SQUARE.r - 2.2;
    const spot = clear(SQUARE.x + Math.cos(a) * r, SQUARE.z + Math.sin(a) * r, 6.5);
    const y = ground(spot.x, spot.z);
    props.add(new THREE.CylinderGeometry(0.08, 0.12, 4.0, 8), materials.metal, spot.x, y + 1.7, spot.z);
    props.add(new THREE.BoxGeometry(0.38, 0.52, 0.38), materials.glass, spot.x, y + 3.55, spot.z);
    props.add(new THREE.ConeGeometry(0.32, 0.35, 4), materials.metal, spot.x, y + 3.95, spot.z);
  }
  for (const mesh of props.build(group)) {
    if (mesh.material === materials.glass || mesh.material === lights) mesh.castShadow = false;
  }

  // Snow shovelled off the flagstones, heaped along their edge.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + random() * 0.5;
    const r = 14.5 + random() * 3;
    const spot = clear(SQUARE.x + Math.cos(a) * r, SQUARE.z + Math.sin(a) * r, 5.2);
    heaps.push({ x: spot.x, z: spot.z, radius: 0.8 + random() * 0.5, height: 0.42 + random() * 0.3 });
  }
}

const SMOKE_VERTEX = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  attribute vec2 aMotion;
  attribute vec2 corner;
  uniform float uTime;
  varying vec2 vUv;
  varying float vOpacity;
  void main() {
    float phase = aMotion.x;
    float p = fract(uTime * aMotion.y + phase);
    vec3 centre = position + vec3(
      sin(p * 8.0 + phase * 12.0) * (0.4 + p * 2.0),
      p * 12.0,
      cos(p * 7.0 + phase * 9.0) * (0.4 + p * 1.5));
    float size = 1.2 + p * 4.5;
    vOpacity = smoothstep(0.0, 0.1, p) * (1.0 - smoothstep(0.45, 1.0, p)) * 0.28;
    vUv = corner * 0.5 + 0.5;
    vec4 mvPosition = modelViewMatrix * vec4(centre, 1.0);
    mvPosition.xy += corner * size * 0.5;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const SMOKE_FRAGMENT = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D map;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vOpacity;
  void main() {
    vec4 tex = texture2D(map, vUv);
    gl_FragColor = vec4(uColor * tex.rgb, tex.a * vOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

// Chimney smoke. Every puff is a camera-facing quad animated in the vertex
// shader, so the whole plume of the village costs one draw call instead of one
// per puff.
function createSmoke(group, placements) {
  const random = mulberry(2121);
  const candidates = placements.filter(() => random() < 0.2).slice(0, 14);
  const puffs = [];
  for (const p of candidates) {
    for (let i = 0; i < 4; i++) {
      puffs.push({
        x: p.x + (random() - 0.5) * 0.4,
        y: p.y + ({ chalet: 8.2, chalet_large: 9.6, shop: 8.0, barn: 7.8, townhall: 10.2 }[p.type] || 8.0) + 0.8,
        z: p.z + (random() - 0.5) * 0.4,
        phase: i / 4 + random() * 0.1,
        speed: 0.05 + random() * 0.025,
      });
    }
  }
  const count = puffs.length;
  const position = new Float32Array(count * 12);
  const motion = new Float32Array(count * 8);
  const corner = new Float32Array(count * 8);
  const uv = new Float32Array(count * 8);
  const indices = [];
  const quad = [-1, 1, 1, 1, -1, -1, 1, -1];
  puffs.forEach((puff, i) => {
    for (let k = 0; k < 4; k++) {
      const v = i * 4 + k;
      position.set([puff.x, puff.y, puff.z], v * 3);
      motion.set([puff.phase, puff.speed], v * 2);
      corner.set([quad[k * 2], quad[k * 2 + 1]], v * 2);
      uv.set([quad[k * 2] * 0.5 + 0.5, quad[k * 2 + 1] * 0.5 + 0.5], v * 2);
    }
    const o = i * 4;
    indices.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aMotion', new THREE.BufferAttribute(motion, 2));
  geometry.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { map: { value: null }, uTime: { value: 0 }, uColor: { value: new THREE.Color('#d9dce0') } },
    ]),
    vertexShader: SMOKE_VERTEX,
    fragmentShader: SMOKE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    fog: true,
    side: THREE.DoubleSide,
  });
  material.uniforms.map.value = makeSmokeTexture();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  group.add(mesh);
  return { update(time) { material.uniforms.uTime.value = time; } };
}

export function createVillage(terrain, textures, { anisotropy = 4 } = {}) {
  const group = new THREE.Group();
  group.name = 'Snowbound village';
  const materials = createMaterials(textures, anisotropy);
  // Ground materials: snow lit the way the terrain lights its own. The decals do
  // not write depth; they are drawn in a fixed order and sit a few centimetres
  // above the terrain, with a constant depth bias (no slope term, which at
  // grazing angles would lift them metres towards the camera and paint them over
  // whatever stands in front).
  const decal = {
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: -2,
  };
  materials.ground = {
    road: createGroundMaterial(terrain, { strip: textures.roadSurface, relief: 0.35, ...decal }),
    driveway: createGroundMaterial(terrain, { strip: textures.driveway, relief: 0.35, ...decal }),
    path: createGroundMaterial(terrain, { strip: textures.path, relief: 0.5, ...decal }),
    paving: createGroundMaterial(terrain, { strip: { ...textures.paving, absolute: true }, relief: 0, ...decal }),
    plaza: createGroundMaterial(terrain, { tint: [0.9, 0.9, 0.9], patch: [0.3, 0.62, 0.8], ...decal }),
    shade: createGroundMaterial(terrain, { tint: [0.78, 0.85, 0.95], patch: [0.34, 0.56, 1], opacity: 0.6, ...decal }),
    contact: createGroundMaterial(terrain, { tint: [0.45, 0.52, 0.66], opacity: 0.5, ...decal }),
    snow: createGroundMaterial(terrain, {}),
  };
  const roads = makeRoadCurves();
  const placements = makePlacements(terrain, roads);
  const surface = createSurfaceSampler(terrain);
  const driveways = placements
    .filter((p) => p.drive)
    .map((p) => ({ ...p.drive, length: Math.hypot(p.drive.endX - p.drive.startX, p.drive.endZ - p.drive.startZ) }))
    .filter((d) => d.length >= 0.8 && d.length <= 20);
  const index = createRoadIndex(roads, driveways);
  const random = mulberry(4409);
  const heaps = [];

  const archetypes = [];
  for (let i = 0; i < 3; i++) {
    const parts = { stone: [], wood: [], plaster: [], roof: [], trim: [], snow: [], glass: [] };
    if (i === 0) buildChalet(parts);
    else if (i === 1) buildPlasterHouse(parts);
    else buildBarn(parts);
    archetypes.push(parts);
  }
  for (const p of placements) p.lit = Math.random() > 0.89;
  const meshes = buildInstancedArchetypes(group, archetypes, placements, materials) || [];
  addGroundShading(group, surface, materials.ground.shade);
  addContactShade(group, surface, placements, materials.ground.contact);
  addRoads(group, surface, roads, index, materials.ground.road);
  addSnowbanks(group, surface, roads, index, materials.ground.snow);
  addStreetLamps(group, surface, materials, roads);
  addBridges(group, terrain, materials, roads);
  addDriveways(group, surface, placements, materials, heaps, random);
  addSquare(group, surface, materials, index, heaps, random);
  addFootpaths(group, surface, materials.ground.path, heaps, random);
  addHeaps(group, surface, heaps, materials.ground.snow, random);
  addFoundations(group, placements, materials.stone);
  addWoodpiles(group, terrain, placements, materials);
  const church = createChurch(terrain, materials);
  group.add(church);
  const lift = addSkiLift(group, terrain, materials);
  addSkiSlope(group, terrain, materials);
  const funicular = addFunicular(group, terrain, materials);
  const smoke = createSmoke(group, placements);

  return {
    group,
    placements,
    meshes,
    church,
    materials,
    update(time) {
      // The kit buildings switch detail level per spatial cell from the active camera.
      const lod = group.userData.kitLod;
      if (lod?.update) {
        const camera = group.parent?.children.find((child) => child.isCamera);
        if (camera) lod.update(camera);
      }
      lift.update(time);
      funicular.update(time);
      smoke.update(time);
    },
  };
}
