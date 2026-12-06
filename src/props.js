import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mulberry } from './rng.js';
import { VILLAGE_ROADS, VILLAGE, LAKE, riverDistance, roadDistance } from './valley-config.js';

async function loadTemplate(loader, root, file) {
  const gltf = await loader.loadAsync(`${root}models/props/${file}`);
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const bbox = new THREE.Box3().setFromObject(scene);
  const center = bbox.getCenter(new THREE.Vector3());
  const normalize = new THREE.Matrix4().makeTranslation(-center.x, -bbox.min.y, -center.z);
  const parts = [];
  scene.traverse((child) => {
    if (!child.isMesh) return;
    const geometry = child.geometry.clone();
    child.updateWorldMatrix(true, false);
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(normalize, child.matrixWorld));
    geometry.computeBoundingSphere();
    parts.push({ geometry, material: child.material });
  });
  return { parts, bbox, name: file };
}

// The authored drift is a 56x36 height field with a solidified underside (12k triangles
// each, 545 of them). This is the same mound at the resolution it is actually seen at.
function makeDriftGeometry(segX = 26, segZ = 20) {
  const sx = 5.0;
  const sz = 3.2;
  const positions = [];
  const uvs = [];
  const indices = [];
  const wobble = (x, y) => Math.sin(x * 1.7 + y * 2.3) * 0.5 + Math.sin(x * 3.1 - y * 1.3 + 1.7) * 0.3 + Math.sin(y * 4.7 + x * 0.9) * 0.2;
  for (let j = 0; j <= segZ; j++) {
    const y = -sz / 2 + (sz * j) / segZ;
    for (let i = 0; i <= segX; i++) {
      const x = -sx / 2 + (sx * i) / segX;
      const ex = 1 - Math.min(1, Math.abs(x) / (sx * 0.5));
      const ey = 1 - Math.min(1, Math.abs(y) / (sz * 0.5));
      const fall = Math.max(0, ex) * Math.max(0, ey);
      const base = 0.65 * Math.exp(-((x / 2.0) ** 2 + (y / 1.15) ** 2)) * fall;
      const h = Math.max(0.02, base + wobble(x * 0.7 + 4, y * 0.7 - 2) * 0.12 * fall);
      positions.push(x, h, -y);
      uvs.push(x * 0.55 + 0.5, 1 - (y * 0.55 + 0.5));
    }
  }
  for (let j = 0; j < segZ; j++) {
    for (let i = 0; i < segX; i++) {
      const a = j * (segX + 1) + i;
      const b = a + 1;
      const c = a + segX + 1;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export async function loadProps({ base, onProgress, maps }) {
  const loader = new GLTFLoader();
  const files = [
    ['drift', 'snow_drift.glb'],
    ['rock1', 'rock_1.glb'],
    ['rock2', 'rock_2.glb'],
    ['rock3', 'rock_3.glb'],
  ];
  const result = {};
  let rockMaterial = null;
  let done = 0;
  for (const [id, file] of files) {
    const template = await loadTemplate(loader, base, file);
    if (id === 'drift') {
      // The authored drift mesh is 12k triangles per mound and there are 545
      // of them, so the runtime uses a denser procedural mound and the 4K snow
      // set for the detail instead.
      const material = new THREE.MeshStandardMaterial({
        map: maps?.snow?.primary?.diffuse || template.parts[0].material?.map || null,
        normalMap: maps?.snow?.primary?.normal || template.parts[0].material?.normalMap || null,
        roughnessMap: maps?.snow?.primary?.roughness || template.parts[0].material?.roughnessMap || null,
        roughness: 1,
        metalness: 0,
        color: 0xf6f9ff,
      });
      material.normalScale.set(0.7, 0.7);
      template.parts = [{ geometry: makeDriftGeometry(26, 20), material }];
    }
    if (id.startsWith('rock')) {
      // Only the first rock carries the texture set; the others are geometry alone.
      rockMaterial ||= createRockMaterial(template.parts[0].material);
      template.parts = [{ geometry: template.parts[0].geometry, material: rockMaterial }];
    }
    result[id] = template;
    done++;
    onProgress?.(done / files.length, id);
  }
  return result;
}

// Grey alpine rock with snow settled on the upward faces. The authored albedo is a
// near-black, brown stone, so its luminance is remapped onto a gneiss grey and the
// snow cover is a soft, noisy function of the world-space normal instead of a
// per-polygon material swap. The same recipe works on any rock mesh with normals.
function createRockMaterial(source) {
  const material = source.clone();
  material.name = 'AlpineRock';
  material.color.setRGB(1, 1, 1);
  material.roughness = 1;
  material.metalness = 0;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRockDark = { value: new THREE.Color().setRGB(0.17, 0.18, 0.2) };
    shader.uniforms.uRockLight = { value: new THREE.Color().setRGB(0.5, 0.5, 0.48) };
    shader.uniforms.uSnowColor = { value: new THREE.Color().setRGB(0.82, 0.88, 0.94) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vRockUp;\nvarying vec3 vRockWorld;')
      .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvRockUp = inverseTransformDirection( transformedNormal, viewMatrix ).y;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 rockWorld = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          rockWorld = instanceMatrix * rockWorld;
        #endif
        vRockWorld = ( modelMatrix * rockWorld ).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vRockUp;
        varying vec3 vRockWorld;
        uniform vec3 uRockDark;
        uniform vec3 uRockLight;
        uniform vec3 uSnowColor;
        float rockHash( vec3 p ) {
          p = fract( p * 0.3183099 + 0.1 );
          p *= 17.0;
          return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
        }
        float rockNoise( vec3 x ) {
          vec3 i = floor( x );
          vec3 f = fract( x );
          f = f * f * ( 3.0 - 2.0 * f );
          return mix(
            mix( mix( rockHash( i ), rockHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( rockHash( i + vec3( 0, 1, 0 ) ), rockHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
            mix( mix( rockHash( i + vec3( 0, 0, 1 ) ), rockHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( rockHash( i + vec3( 0, 1, 1 ) ), rockHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ),
            f.z );
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float rockLum = dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
        vec3 rockAlbedo = mix( uRockDark, uRockLight, clamp( rockLum * 8.0, 0.0, 1.0 ) );
        rockAlbedo *= 0.82 + 0.36 * rockNoise( vRockWorld * 0.45 );
        float rockN = rockNoise( vRockWorld * 0.9 ) * 0.6 + rockNoise( vRockWorld * 2.7 ) * 0.4;
        float rockSnow = smoothstep( 0.36, 0.7, vRockUp + ( rockN - 0.5 ) * 0.5 );
        diffuseColor.rgb = mix( rockAlbedo, uSnowColor, rockSnow );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix( roughnessFactor, 0.86, rockSnow );`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize( mix( normal, nonPerturbedNormal, rockSnow * 0.85 ) );`);
  };
  material.customProgramCacheKey = () => 'alpine-rock-snow';
  return material;
}

// Instances are bucketed into square cells so each bucket carries its own bounding
// sphere and both the main and the shadow camera can cull it.
function addInstances(group, template, positions, cell = 160, terrain = null) {
  if (!positions.length) return;
  const buckets = new Map();
  for (const p of positions) {
    const key = `${Math.floor(p.x / cell)}:${Math.floor(p.z / cell)}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(p);
  }
  const meshes = [];
  for (const list of buckets.values()) {
    const matrices = list.map((p) => {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.rotation, 0));
      if (terrain) {
        // Lay the mound on the slope it stands on.
        const e = 1.6;
        const gx = (terrain.sampleHeight(p.x + e, p.z) - terrain.sampleHeight(p.x - e, p.z)) / (2 * e);
        const gz = (terrain.sampleHeight(p.x, p.z + e) - terrain.sampleHeight(p.x, p.z - e)) / (2 * e);
        const n = new THREE.Vector3(-gx, 1, -gz).normalize();
        q.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n));
      }
      return new THREE.Matrix4().compose(
        new THREE.Vector3(p.x, p.y, p.z),
        q,
        new THREE.Vector3(p.sx, p.sy, p.sz)
      );
    });
    for (const part of template.parts) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      for (let i = 0; i < list.length; i++) mesh.setMatrixAt(i, matrices[i]);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
      meshes.push(mesh);
    }
  }
  return meshes;
}

function lakeDistance(x, z) {
  const cos = Math.cos(LAKE.rot);
  const sin = Math.sin(LAKE.rot);
  const dx = (x - LAKE.x) * cos - (z - LAKE.z) * sin;
  const dz = (x - LAKE.x) * sin + (z - LAKE.z) * cos;
  return Math.sqrt((dx / LAKE.rx) ** 2 + (dz / LAKE.rz) ** 2);
}

export function addProps(group, props, terrain, village) {
  if (!props) return;
  const random = mulberry(90210);
  const houses = village?.placements || [];
  const nearHouse = (x, z, dist = 6) => {
    for (const h of houses) if ((h.x - x) ** 2 + (h.z - z) ** 2 < dist * dist) return true;
    return false;
  };

  const driftPositions = [];
  for (const road of VILLAGE_ROADS) {
    const curve = new THREE.CatmullRomCurve3(road.map((p) => new THREE.Vector3(p.x, 0, p.z)), false, 'catmullrom', 0.4);
    const count = Math.max(2, Math.floor(curve.getLength() / 18));
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const p = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t).normalize();
      const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);
      const side = random() < 0.5 ? -1 : 1;
      const x = p.x + normal.x * side * (4.4 + random() * 1.8);
      const z = p.z + normal.z * side * (4.4 + random() * 1.8);
      const h = terrain.sampleHeight(x, z);
      if (h < 25) continue;
      const drift = {
        x, z, y: h - 0.12,
        rotation: random() * Math.PI * 2,
        sx: 0.55 + random() * 0.7,
        sy: 0.55 + random() * 0.6,
        sz: 0.7 + random() * 1.0,
      };
      // The road's own snow banks cover this strip.
      if (roadDistance(x, z) >= 9) driftPositions.push(drift);
    }
  }
  for (let i = 0; i < 45; i++) {
    const angle = random() * Math.PI * 2;
    const radius = 45 + Math.sqrt(random()) * 300;
    const x = VILLAGE.x + Math.cos(angle) * radius;
    const z = VILLAGE.z + Math.sin(angle) * radius;
    if (nearHouse(x, z, 4.5)) continue;
    if (lakeDistance(x, z) < 1.05) continue;
    if (riverDistance(x, z) < 25) continue;
    const h = terrain.sampleHeight(x, z);
    if (h < 28) continue;
    driftPositions.push({
      x, z, y: h - 0.1,
      rotation: random() * Math.PI * 2,
      sx: 0.8 + random() * 1.3,
      sy: 0.7 + random() * 1.1,
      sz: 0.8 + random() * 1.5,
    });
  }
  // wind-blown snow piled against the backs and gables of buildings
  for (const h of houses) {
    if (random() < 0.42) continue;
    for (const side of [-1, 1]) {
      if (random() < 0.35) continue;
      const local = 3.8 + random() * 3.0;
      const off = side * (3.0 + random() * 2.0);
      const x = h.x - Math.sin(h.rotation) * local + Math.cos(h.rotation) * off;
      const z = h.z - Math.cos(h.rotation) * local - Math.sin(h.rotation) * off;
      if (lakeDistance(x, z) < 1.02) continue;
      if (riverDistance(x, z) < 24) continue;
      const y = terrain.sampleHeight(x, z);
      driftPositions.push({
        x, z, y: y - 0.12,
        rotation: h.rotation + (random() - 0.5) * 0.8,
        sx: 0.55 + random() * 0.8,
        sy: 0.5 + random() * 0.55,
        sz: 0.6 + random() * 0.9,
      });
    }
  }

  addInstances(group, props.drift, driftPositions, 160, terrain);

  const rocks = [[], [], []];
  for (let i = 0; i < 95; i++) {
    const x = -900 + random() * 1800;
    const z = -700 + random() * 1900;
    const h = terrain.sampleHeight(x, z);
    if (h < 24 || h > 330) continue;
    if (lakeDistance(x, z) < 1.05) continue;
    if (riverDistance(x, z) < 18) continue;
    if (roadDistance(x, z) < 5) continue;
    if (nearHouse(x, z, 9)) continue;
    const index = Math.floor(random() * 3);
    const s = 0.8 + random() * 2.0;
    rocks[index].push({
      x, z, y: h - 0.18,
      rotation: random() * Math.PI * 2,
      sx: s, sy: s * (0.7 + random() * 0.3), sz: s * (0.8 + random() * 0.4),
    });
  }
  const outcrops = [
    [590, 50], [690, -120], [780, -300], [860, -470], [520, -650],
    [250, -700], [-420, 380], [-540, 80], [250, 930], [700, 760],
    [980, -640], [340, -420], [-700, 250], [450, 1060],
  ];
  const cliffPositions = [[], [], []];
  for (let i = 0; i < outcrops.length; i++) {
    const [x, z] = outcrops[i];
    const h = terrain.sampleHeight(x, z);
    if (h < 25) continue;
    if (nearHouse(x, z, 16)) continue;
    const s = 3.2 + random() * 3.8;
    cliffPositions[i % 3].push({
      x, z, y: h - s * 0.22,
      rotation: random() * Math.PI * 2,
      sx: s * (0.9 + random() * 0.6),
      sy: s * (0.65 + random() * 0.5),
      sz: s * (0.8 + random() * 0.5),
    });
  }
  addInstances(group, props.rock1, cliffPositions[0], 320);
  addInstances(group, props.rock2, cliffPositions[1], 320);
  addInstances(group, props.rock3, cliffPositions[2], 320);
  addInstances(group, props.rock1, rocks[0], 320);
  addInstances(group, props.rock2, rocks[1], 320);
  addInstances(group, props.rock3, rocks[2], 320);
}
