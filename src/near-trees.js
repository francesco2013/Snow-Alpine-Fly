import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry } from './rng.js';
import { VILLAGE, LAKE, SQUARE, riverDistance, roadDistance, pisteDistance } from './valley-config.js';
import { TREE_CELLS, makeBillboardMaterial, makeSunSampler } from './forest.js';

// The hero conifer is a 110k-triangle Blender asset. It is kept for the trees the
// camera flies past, but three things make it affordable:
//   * the solid parts (bark, trunk, dead branches, snow clumps) are merged into
//     one vertex-coloured mesh with a Lambert material;
//   * trees are grouped into regional chunks that the camera and the shadow
//     camera cull, and each chunk swaps to a billboard impostor when it is far;
//   * the real-time shadow is cast by a three-plane alpha-tested proxy instead
//     of the full mesh.

const pixelCache = new Map();
function texturePixels(texture) {
  let entry = pixelCache.get(texture);
  if (entry) return entry;
  const image = texture?.image;
  if (!image || !image.width) return null;
  const size = Math.min(256, image.width);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, size, size);
  entry = { data: ctx.getImageData(0, 0, size, size).data, size };
  pixelCache.set(texture, entry);
  return entry;
}

// The GLB stores its vertices interleaved; plain attributes are needed to merge.
function deinterleave(geometry) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const attr = geometry.attributes[name];
    if (!attr) continue;
    const count = attr.count;
    const size = attr.itemSize;
    const array = new Float32Array(count * size);
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < size; c++) array[i * size + c] = attr.getComponent(i, c);
    }
    out.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  if (geometry.index) {
    out.setIndex(new THREE.BufferAttribute(Uint32Array.from(geometry.index.array), 1));
  }
  return out;
}

function bakeVertexColors(geometry, material) {
  const count = geometry.attributes.position.count;
  const uv = geometry.attributes.uv;
  const colors = new Float32Array(count * 3);
  const map = material?.map;
  const pixels = map ? texturePixels(map) : null;
  const repeat = map?.repeat || { x: 1, y: 1 };
  const offset = map?.offset || { x: 0, y: 0 };
  const base = material?.color || new THREE.Color(1, 1, 1);
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    let r = 1;
    let g = 1;
    let b = 1;
    if (pixels && uv) {
      let u = uv.getX(i) * repeat.x + offset.x;
      let v = uv.getY(i) * repeat.y + offset.y;
      u -= Math.floor(u);
      v -= Math.floor(v);
      const px = Math.min(pixels.size - 1, Math.floor(u * pixels.size));
      const py = Math.min(pixels.size - 1, Math.floor(v * pixels.size));
      const k = (py * pixels.size + px) * 4;
      color.setRGB(pixels.data[k] / 255, pixels.data[k + 1] / 255, pixels.data[k + 2] / 255, THREE.SRGBColorSpace);
      r = color.r;
      g = color.g;
      b = color.b;
    }
    colors[i * 3] = r * base.r;
    colors[i * 3 + 1] = g * base.g;
    colors[i * 3 + 2] = b * base.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

// The 800 snow clumps are 20-triangle icospheres, four triangles per vertex.
// Each one becomes a six-vertex octahedron: a third of the triangles, and
// indistinguishable at the distance these trees are seen from.
function simplifySnow(geometry) {
  const pos = geometry.attributes.position;
  const index = geometry.index;
  if (!index || pos.count % 60 !== 0 || index.count % 60 !== 0) return geometry;
  const clumps = pos.count / 60;
  if (clumps < 8) return geometry;
  const positions = new Float32Array(clumps * 18);
  const indices = new Uint32Array(clumps * 24);
  let maxExtent = 0;
  for (let c = 0; c < clumps; c++) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let k = 0; k < 60; k++) {
      const i = c * 60 + k;
      cx += pos.getX(i);
      cy += pos.getY(i);
      cz += pos.getZ(i);
    }
    cx /= 60;
    cy /= 60;
    cz /= 60;
    let ex = 0;
    let ey = 0;
    let ez = 0;
    for (let k = 0; k < 60; k++) {
      const i = c * 60 + k;
      ex = Math.max(ex, Math.abs(pos.getX(i) - cx));
      ey = Math.max(ey, Math.abs(pos.getY(i) - cy));
      ez = Math.max(ez, Math.abs(pos.getZ(i) - cz));
    }
    maxExtent = Math.max(maxExtent, ex, ey, ez);
    positions.set([
      cx + ex, cy, cz, cx - ex, cy, cz,
      cx, cy + ey, cz, cx, cy - ey, cz,
      cx, cy, cz + ez, cx, cy, cz - ez,
    ], c * 18);
    const b = c * 6;
    indices.set([
      b, b + 2, b + 4, b, b + 4, b + 3, b, b + 3, b + 5, b, b + 5, b + 2,
      b + 1, b + 4, b + 2, b + 1, b + 3, b + 4, b + 1, b + 5, b + 3, b + 1, b + 2, b + 5,
    ], c * 24);
  }
  if (maxExtent > 0.6) return geometry;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  out.computeVertexNormals();
  return out;
}

export async function loadNearPine({ renderer, base }) {
  const root = base || new URL('assets/', document.baseURI).href;
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(`${root}models/trees/conifer_hero_hi.glb`);
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const bbox = new THREE.Box3().setFromObject(scene);
  const center = bbox.getCenter(new THREE.Vector3());
  const normalize = new THREE.Matrix4().makeTranslation(-center.x, -bbox.min.y, -center.z);

  const solids = [];
  let needles = null;
  scene.traverse((child) => {
    if (!child.isMesh) return;
    const geometry = deinterleave(child.geometry);
    child.updateWorldMatrix(true, false);
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(normalize, child.matrixWorld));
    const name = child.name || '';
    const material = child.material;
    const materialName = material?.name || '';
    if (/twig/i.test(materialName)) {
      needles = { geometry, map: material.map };
      return;
    }
    const isSnow = /snow/i.test(name) || /snow/i.test(materialName);
    if (isSnow) {
      const simplified = simplifySnow(geometry);
      simplified.deleteAttribute('uv');
      simplified.deleteAttribute('normal');
      simplified.computeVertexNormals();
      bakeVertexColors(simplified, material);
      solids.push(simplified);
    } else {
      bakeVertexColors(geometry, material);
      geometry.deleteAttribute('uv');
      solids.push(geometry);
    }
  });
  if (!needles || !solids.length) return null;

  const solid = BufferGeometryUtils.mergeGeometries(solids, false);
  solid.computeBoundingSphere();
  needles.geometry.computeBoundingSphere();
  const height = bbox.max.y - bbox.min.y;
  const width = Math.max(bbox.max.x - bbox.min.x, bbox.max.z - bbox.min.z);
  return { solid, needles, height, width, bbox };
}

function makeProxyGeometry(width, height, cell) {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let p = 0; p < 3; p++) {
    const angle = (p / 3) * Math.PI;
    const dx = Math.cos(angle) * width * 0.5;
    const dz = Math.sin(angle) * width * 0.5;
    const o = p * 4;
    positions.push(-dx, 0, -dz, dx, 0, dz, -dx, height, -dz, dx, height, dz);
    uvs.push(
      cell.u0, cell.vTop + cell.vh,
      cell.u0 + cell.uw, cell.vTop + cell.vh,
      cell.u0, cell.vTop,
      cell.u0 + cell.uw, cell.vTop
    );
    indices.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

const CHUNK = 120;
const LOD_MARGIN = 1;

export function addNearPines(group, pine, terrain, village) {
  if (!pine?.solid || !pine?.needles) return;
  const random = mulberry(55117);
  const houses = village?.placements || [];
  const sunAt = makeSunSampler(terrain);
  const positions = [];
  for (let attempt = 0; attempt < 5000 && positions.length < 38; attempt++) {
    const aroundLake = random() < 0.2;
    const angle = random() * Math.PI * 2;
    const radius = aroundLake ? 240 + random() * 120 : 70 + Math.sqrt(random()) * 240;
    const x = (aroundLake ? LAKE.x : VILLAGE.x) + Math.cos(angle) * radius;
    const z = (aroundLake ? LAKE.z : VILLAGE.z) + Math.sin(angle) * radius;
    const h = terrain.sampleHeight(x, z);
    if (h < 28 || h > 170) continue;
    if (riverDistance(x, z) < 22) continue;
    if (roadDistance(x, z) < 10) continue;
    if (pisteDistance(x, z) < 46) continue;
    if (Math.hypot(x - SQUARE.x, z - SQUARE.z) < 45) continue;
    if (Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < 85) continue;
    if (Math.hypot(x - 24, z - 948) < 48) continue;
    if (Math.hypot(x - 190, z - 570) < 70 || Math.hypot(x - 215, z - 500) < 60 || Math.hypot(x - 170, z - 640) < 55) continue;
    if (x > -80 && x < 500 && z > 430 && z < 760) continue;
    if (Math.hypot(x - 420, z - 340) < 27 || Math.hypot(x - 250, z - 850) < 29) continue;
    const ny = 1 / Math.hypot(
      (terrain.sampleHeight(x + 8, z) - terrain.sampleHeight(x - 8, z)) / 16,
      1,
      (terrain.sampleHeight(x, z + 8) - terrain.sampleHeight(x, z - 8)) / 16
    );
    if (ny < 0.86) continue;
    let blocked = false;
    for (const house of houses) {
      if ((house.x - x) ** 2 + (house.z - z) ** 2 < 8.5 * 8.5) { blocked = true; break; }
    }
    if (blocked) continue;
    if (positions.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 25 * 25)) continue;
    positions.push({
      x, z, y: h - 0.25,
      scale: 0.5 + random() * 0.32,
      rotation: random() * Math.PI * 2,
      warm: random() < 0.4,
      sun: sunAt(x, z),
    });
  }
  if (!positions.length) return;

  const billboard = group.userData.billboard;
  const lodDistance = billboard?.material?.uniforms?.uLodDistance?.value ?? 70;
  const aspect = pine.width / pine.height;
  const cellIndex = TREE_CELLS.pine_a;

  // Standard (not Physical, no normal or roughness maps): the scene's image
  // based ambient keeps these trees as bright in shade as the buildings.
  const solidMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  const needleMaterial = new THREE.MeshStandardMaterial({
    map: pine.needles.map,
    side: THREE.DoubleSide,
    roughness: 0.85,
    metalness: 0,
  });

  // Shadow proxy: invisible in the colour pass, alpha-tested in the shadow pass.
  const proxyMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const proxyDepth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    side: THREE.DoubleSide,
  });
  const atlasCell = billboard?.atlas?.cells?.[cellIndex];
  if (atlasCell) {
    proxyDepth.map = billboard.atlas.texture;
    proxyDepth.alphaTest = 0.35;
  }
  const proxyGeometry = makeProxyGeometry(pine.width, pine.height, atlasCell || { u0: 0, uw: 1, vTop: 0, vh: 1 });

  const chunks = new Map();
  for (const p of positions) {
    const key = Math.floor(p.x / CHUNK) + ',' + Math.floor(p.z / CHUNK);
    let list = chunks.get(key);
    if (!list) chunks.set(key, (list = []));
    list.push(p);
  }

  const warmTint = new THREE.Color(1.25, 1.02, 0.63);
  const shadeTint = new THREE.Color(0.46, 0.54, 0.68);
  const litTint = new THREE.Color(1, 1, 1);
  const color = new THREE.Color();
  const matrixFor = (p) => new THREE.Matrix4().compose(
    new THREE.Vector3(p.x, p.y, p.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.rotation, 0)),
    new THREE.Vector3(p.scale, p.scale, p.scale)
  );
  const instanceColor = (p) => {
    color.copy(shadeTint).lerp(litTint, Math.min(1, Math.max(0, p.sun)));
    if (p.warm) color.multiply(warmTint);
    return color;
  };

  const chunkList = [];
  for (const list of chunks.values()) {
    const n = list.length;
    const solid = new THREE.InstancedMesh(pine.solid, solidMaterial, n);
    const needles = new THREE.InstancedMesh(pine.needles.geometry, needleMaterial, n);
    const proxy = new THREE.InstancedMesh(proxyGeometry, proxyMaterial, n);
    for (let i = 0; i < n; i++) {
      const m = matrixFor(list[i]);
      solid.setMatrixAt(i, m);
      needles.setMatrixAt(i, m);
      proxy.setMatrixAt(i, m);
      const c = instanceColor(list[i]);
      solid.setColorAt(i, c);
      needles.setColorAt(i, c);
    }
    for (const mesh of [solid, needles, proxy]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.frustumCulled = true;
      mesh.receiveShadow = false;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    solid.name = 'Hero pine';
    needles.name = 'Hero pine needles';
    proxy.name = 'Hero pine shadow';
    solid.castShadow = false;
    needles.castShadow = false;
    proxy.castShadow = false;
    proxy.customDepthMaterial = proxyDepth;

    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < n; i++) {
      const p = list[i];
      const height = pine.height * p.scale;
      cx += p.x;
      cy += p.y + height * 0.5;
      cz += p.z;
    }
    cx /= n;
    cy /= n;
    cz /= n;
    let radius = 0;
    for (let i = 0; i < n; i++) {
      radius = Math.max(radius, Math.hypot(list[i].x - cx, list[i].y - cy, list[i].z - cz));
    }
    chunkList.push({
      solid,
      needles,
      proxy,
      center: new THREE.Vector3(cx, cy, cz),
      radius: radius + pine.height * 0.6,
    });
  }

  if (billboard) {
    // One impostor mesh for every pine, drawn with the forest's lit billboard
    // shader. The shader collapses the trees that are close enough to be drawn
    // in 3D, and this mesh's render hook flips the 3D chunks for the next frame.
    const total = positions.length;
    const base = new Float32Array(total * 3);
    const dims = new Float32Array(total * 4);
    const shade = new Float32Array(total * 4);
    const center = new THREE.Vector3();
    for (let i = 0; i < total; i++) {
      const p = positions[i];
      const height = pine.height * p.scale;
      base[i * 3] = p.x;
      base[i * 3 + 1] = p.y - 0.3;
      base[i * 3 + 2] = p.z;
      dims[i * 4] = height * aspect;
      dims[i * 4 + 1] = height;
      dims[i * 4 + 2] = cellIndex;
      dims[i * 4 + 3] = 0;
      shade[i * 4] = p.sun;
      shade[i * 4 + 1] = 1;
      shade[i * 4 + 2] = p.warm ? 0.35 : 0;
      shade[i * 4 + 3] = 1;
      center.x += p.x;
      center.y += p.y + height * 0.5;
      center.z += p.z;
    }
    center.multiplyScalar(1 / total);
    let radius = 0;
    for (let i = 0; i < total; i++) {
      radius = Math.max(radius, Math.hypot(positions[i].x - center.x, positions[i].y - center.y, positions[i].z - center.z));
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(billboard.cross.index);
    geometry.setAttribute('position', billboard.cross.position);
    geometry.setAttribute('aPlane', billboard.cross.aPlane);
    geometry.setAttribute('aBase', new THREE.InstancedBufferAttribute(base, 3));
    geometry.setAttribute('aSize', new THREE.InstancedBufferAttribute(dims, 4));
    geometry.setAttribute('aShade', new THREE.InstancedBufferAttribute(shade, 4));
    geometry.instanceCount = total;
    geometry.boundingSphere = new THREE.Sphere(center, radius + pine.height);

    const material = makeBillboardMaterial(billboard.terrain, billboard.atlas, {
      uNearCull: { value: lodDistance },
    });
    const impostor = new THREE.Mesh(geometry, material);
    impostor.name = 'Hero pine impostor';
    impostor.frustumCulled = true;
    impostor.matrixAutoUpdate = false;
    impostor.onBeforeRender = (renderer, scene, camera) => {
      for (let i = 0; i < chunkList.length; i++) {
        const chunk = chunkList[i];
        const distance = Math.max(0, camera.position.distanceTo(chunk.center) - chunk.radius);
        const near = distance < lodDistance;
        chunk.solid.visible = near;
        chunk.needles.visible = near;
        chunk.proxy.visible = near;
      }
    };
    group.add(impostor);
  }

  group.userData.nearPines = positions.map((p) => ({
    x: p.x,
    z: p.z,
    y: p.y,
    height: pine.height * p.scale,
    radius: pine.width * p.scale * 0.3,
    sun: p.sun,
  }));
}
