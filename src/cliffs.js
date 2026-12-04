import * as THREE from 'three';
import { Noise, clamp, smoothstep } from './noise.js';
import { mulberry } from './rng.js';
import { SUN_DIR } from './mountains.js';
import {
  createExactSampler,
  createSunSampler,
  terrainUniforms,
  SHORE_NOISE_GLSL,
  SHORE_LIGHT_GLSL,
} from './water.js';
import { boulderGeometry } from './lake-shore.js';

// Rock outcrops and cliff bands. The geometry is generated against the live
// height field (face turned downhill, foot and back buried), and the material
// reuses the terrain's rock maps, grey palette and lighting, so the faces read
// as the same stone as the mountain they stand on, with snow on the ledges.
const SITES = [
  { x: 560, z: 170, yaw: -0.9, s: 1.05 },
  { x: 690, z: 0, yaw: -0.8, s: 1.2 },
  { x: 820, z: -210, yaw: -0.7, s: 1.1 },
  { x: 930, z: -440, yaw: -0.6, s: 1.35 },
  { x: 1010, z: -700, yaw: -0.4, s: 1.25 },
  { x: 290, z: -470, yaw: 0.5, s: 1.1 },
  { x: -360, z: 360, yaw: 1.2, s: 1.15 },
  { x: -610, z: 150, yaw: 1.0, s: 1.3 },
  { x: 620, z: 820, yaw: 0.4, s: 1.0 },
  { x: 180, z: 1010, yaw: 0.9, s: 0.95 },
];

const rockVertex = /* glsl */ `
  #include <common>
  #include <shadowmap_pars_vertex>

  #ifdef HAS_OCC
    attribute float aOcc;
  #endif
  #ifdef HAS_BASE
    attribute float aBase;
  #endif
  #ifdef HAS_SUN
    attribute float aSun;
  #endif

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vOcc;
  varying float vBase;
  varying float vSun;

  void main() {
    vec3 objectNormal = normal;
    #ifdef USE_INSTANCING
      mat4 instanceModel = modelMatrix * instanceMatrix;
    #else
      mat4 instanceModel = modelMatrix;
    #endif
    vec4 worldPosition = instanceModel * vec4( position, 1.0 );
    vWorldPos = worldPosition.xyz;
    vNormal = normalize( mat3( instanceModel ) * objectNormal );
    vOcc = 1.0;
    #ifdef HAS_OCC
      vOcc = aOcc;
    #endif
    vBase = -100000.0;
    #ifdef HAS_BASE
      vBase = aBase;
    #endif
    vSun = 1.0;
    #ifdef HAS_SUN
      vSun = aSun;
    #endif
    vec3 transformedNormal = normalMatrix * objectNormal;
    #include <shadowmap_vertex>
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const rockFragment = /* glsl */ `
  precision highp float;
  #include <common>
  #include <packing>
  #include <shadowmap_pars_fragment>
  ${SHORE_NOISE_GLSL}
  ${SHORE_LIGHT_GLSL}

  uniform sampler2D uRockAlbedo;
  uniform sampler2D uRockAlbedo2;
  uniform sampler2D uRockNormal;
  uniform sampler2D uSnowAlbedo;
  uniform vec3 uRockDark;
  uniform vec3 uRockLight;
  uniform float uRockScale;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vOcc;
  varying float vBase;
  varying float vSun;

  void main() {
    vec3 Ng = normalize( vNormal );
    if ( ! gl_FrontFacing ) Ng = - Ng;
    vec3 wp = vWorldPos;
    vec3 L = normalize( uSunDir );
    vec3 V = normalize( cameraPosition - wp );
    vec3 tri = pow( abs( Ng ), vec3( 4.0 ) );
    tri /= max( tri.x + tri.y + tri.z, 0.0001 );

    // Same recipe as the terrain rock: structure from the scans, colour from
    // the grey palette.
    float mid = fbm3( wp.xz * 0.021 + vec2( 7.4, wp.y * 0.007 ) );
    vec3 texA = triSample( uRockAlbedo, wp, tri, uRockScale );
    vec3 texB = triSample( uRockAlbedo2, wp, tri, uRockScale * 0.34 );
    float lumA = dot( texA, vec3( 0.30, 0.55, 0.15 ) );
    float lumB = dot( texB, vec3( 0.30, 0.55, 0.15 ) );
    float ledge = clamp( mix( ( lumA - 0.037 ) * 13.7, ( lumB - 0.03 ) * 4.55, 0.45 ), 0.0, 1.0 );
    vec3 rockColor = mix( uRockDark, uRockLight, ledge ) * ( 0.80 + 0.40 * mid );
    float steep = 1.0 - smoothstep( 0.35, 0.75, Ng.y );
    float streak = vnoise( vec2( ( wp.x + wp.z ) * 0.11, wp.y * 0.012 + 3.7 ) );
    rockColor *= 1.0 - 0.28 * steep * smoothstep( 0.45, 0.85, streak );
    rockColor *= mix( 0.84, 1.05, smoothstep( 120.0, 700.0, wp.y ) );
    // Joints: dark, near-vertical cracks through the face.
    float joint = abs( vnoise( vec2( dot( wp.xz, vec2( 0.37, 0.29 ) ) * 1.1, wp.y * 0.05 ) ) - 0.5 );
    rockColor *= 0.78 + 0.22 * smoothstep( 0.0, 0.07, joint );

    vec2 rockN = triNormal( uRockNormal, wp, tri, uRockScale ) * 0.9;
    vec3 N = normalize( Ng + vec3( rockN.x, 0.0, rockN.y ) * 0.41 );

    // Snow settles on every ledge and drifts against the foot of the face.
    float snowNoise = fbm3( wp.xz * 0.11 + wp.y * 0.05 );
    float snow = smoothstep( 0.56, 0.78, N.y + ( snowNoise - 0.5 ) * 0.20 );
    snow = max( snow, ( 1.0 - smoothstep( 0.0, 1.7, wp.y - vBase ) ) * 0.85 );
    float tone;
    vec3 driftN = shoreDrift( wp.xz, tone );
    vec3 snowAlb = snowAlbedo( uSnowAlbedo, wp, tri, tone );
    vec3 Ns = normalize( Ng + driftN * uDriftStrength );

    float shadow = shoreShadow();
    float ground = shoreGround( wp );
    vec3 rockLit = shoreDiffuse( rockColor, N, L, V, shadow, vSun, ground, 0.0, vOcc );
    vec3 snowLit = shoreDiffuse( snowAlb, Ns, L, V, shadow, vSun, ground, 1.0, vOcc );
    vec3 col = mix( rockLit, snowLit, snow );
    col = shoreFog( col, wp, cameraPosition, L );
    gl_FragColor = vec4( col, 1.0 );
  }
`;

// Grey, snow-ledged rock that matches the terrain. Works for plain meshes,
// merged geometry with aOcc/aBase/aSun, and InstancedMesh (no extra setup).
export function createRockMaterial(terrain, { occ = false, base = false, sun = false } = {}) {
  const shared = terrainUniforms(terrain);
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights, {}]);
  Object.assign(uniforms, {
    uSunDir: { value: new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z) },
    uSunColor: shared.uSunColor,
    uSkyLight: shared.uSkyLight,
    uGroundLight: shared.uGroundLight,
    uSnowValleyColor: shared.uSnowValleyColor,
    uSnowColor: shared.uSnowColor,
    uFogColor: shared.uFogColor,
    uFogSunColor: shared.uFogSunColor,
    uSunIntensity: shared.uSunIntensity,
    uAmbientIntensity: shared.uAmbientIntensity,
    uFogDensity: shared.uFogDensity,
    uRockAlbedo: shared.uRockAlbedo,
    uRockAlbedo2: shared.uRockAlbedo2,
    uRockNormal: shared.uRockNormal,
    uSnowAlbedo: shared.uSnowAlbedo,
    uDriftTex: shared.uDriftTex,
    uDriftStrength: shared.uDriftStrength,
    uCanopyShadow: shared.uCanopyShadow,
    uShadowMin: shared.uShadowMin,
    uShadowSize: shared.uShadowSize,
    uRockDark: shared.uRockDark,
    uRockLight: shared.uRockLight,
    uRockScale: { value: 0.045 },
  });
  const defines = {};
  if (occ) defines.HAS_OCC = 1;
  if (base) defines.HAS_BASE = 1;
  if (sun) defines.HAS_SUN = 1;
  return new THREE.ShaderMaterial({
    uniforms,
    defines,
    vertexShader: rockVertex,
    fragmentShader: rockFragment,
    lights: true,
    side: THREE.DoubleSide,
  });
}

function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function siteSlope(sample, x, z) {
  const d = 14;
  const gx = (sample(x + d, z) - sample(x - d, z)) / (2 * d);
  const gz = (sample(x, z + d) - sample(x, z - d)) / (2 * d);
  return { gx, gz, slope: Math.hypot(gx, gz) };
}

function buildCliff(spec, sample, sunAt, index) {
  const noise = new Noise(1300 + index * 97);
  const { x, z, s } = spec;
  const { gx, gz, slope } = siteSlope(sample, x, z);

  // Face downhill, with the authored yaw as a small twist so no two line up.
  const twist = (spec.yaw || 0) * 0.3;
  let fx = Math.cos(twist);
  let fz = Math.sin(twist);
  if (slope > 0.03) {
    const base = Math.atan2(-gz, -gx) + twist;
    fx = Math.cos(base);
    fz = Math.sin(base);
  }
  const ax = -fz;
  const az = fx;

  const W = 46 * s;
  const D = clamp(5 + 4 * slope, 6, 12) * s;
  const extra = clamp(8 - 16 * slope, 0, 8) * s;
  const nu = 56;
  const nv = 36;
  const cols = nu + 1;
  const rows = nv + 2;
  const count = cols * rows;
  const positions = new Float32Array(count * 3);
  const occ = new Float32Array(count);
  const base = new Float32Array(count);
  const sun = new Float32Array(count);
  const out = new Float32Array(count);
  const seed = index * 31 + 5;

  for (let i = 0; i <= nu; i++) {
    const u = i / nu - 0.5;
    const edge = smoothstep(0.5, 0.34, Math.abs(u));
    const uu = u * W;
    const footX = x + ax * uu + fx * D * 0.5;
    const footZ = z + az * uu + fz * D * 0.5;
    const footBase = sample(footX, footZ);
    const yF = footBase - 1.8;
    const sky = 1 + (noise.fbm(u * 5 + 3.1, 1.7, 3) - 0.5) * 0.7;
    const strataCount = 4.5 + noise.noise2(u * 2.3 + 9.0, 4.2) * 1.5;
    const shelf = 1.15 * s;
    const column = (noise.ridged(u * 9.5 + 7.7, 0.37, 3) - 0.5) * 1.7 * s;
    const bulge = (noise.fbm(u * 2.2 + 5.5, 0.4, 3) - 0.5) * 3.2 * s;

    // Top of the face: terraces step back, so place the lip against the ground
    // that is actually behind it.
    const topOut = -D * 0.5 + (-(strataCount + 1) * shelf + column + bulge) * edge;
    const topX = x + ax * uu + fx * topOut;
    const topZ = z + az * uu + fz * topOut;
    const topGround = sample(topX, topZ);
    const yT = topGround - 0.7 + (1.1 + extra * sky) * edge;
    const H = Math.max(yT - yF, 0.5);

    for (let j = 0; j <= nv; j++) {
      const v = j / nv;
      const t = v * strataCount + noise.fbm(u * 3.1 + 1.3, v * 1.2, 2) * 1.4;
      const k = Math.floor(t);
      const f = t - k;
      const strata = -(k + smoothstep(0.78, 1.0, f)) * shelf + (hash2(k, seed, 11) - 0.5) * 0.8 * s;
      const blocks = (hash2(Math.floor(u * 14), k, seed) - 0.5) * 0.8 * s;
      const fine = (noise.fbm(u * 13.0, v * 9.0 + 2.0, 3) - 0.5) * 0.55 * s;
      const o = (v - 0.5) * -D + (strata + column + blocks + bulge + fine) * edge;
      const idx = j * cols + i;
      const px = x + ax * uu + fx * o;
      const pz = z + az * uu + fz * o;
      positions[idx * 3] = px;
      positions[idx * 3 + 1] = yF + H * v;
      positions[idx * 3 + 2] = pz;
      out[idx] = o;
      base[idx] = footBase;
      sun[idx] = sunAt(px, pz);
    }

    // Cap: the back of the outcrop sinks into the hillside.
    const capIdx = (nv + 1) * cols + i;
    const capOut = topOut - (4 + 1.4 * Math.max(yT - topGround, 0)) * s;
    const capX = x + ax * uu + fx * capOut;
    const capZ = z + az * uu + fz * capOut;
    positions[capIdx * 3] = capX;
    positions[capIdx * 3 + 1] = sample(capX, capZ) - 0.6;
    positions[capIdx * 3 + 2] = capZ;
    out[capIdx] = capOut;
    base[capIdx] = footBase;
    sun[capIdx] = sunAt(capX, capZ);
  }

  // Crevice occlusion from the relief: recess = darker.
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const idx = j * cols + i;
      let sum = 0;
      let n = 0;
      if (i > 0) { sum += out[idx - 1]; n++; }
      if (i < cols - 1) { sum += out[idx + 1]; n++; }
      if (j > 0) { sum += out[idx - cols]; n++; }
      if (j < rows - 1) { sum += out[idx + cols]; n++; }
      const recess = n ? sum / n - out[idx] : 0;
      occ[idx] = clamp(0.86 - recess * 0.24, 0.38, 1.0);
    }
  }

  const indices = [];
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aOcc', new THREE.BufferAttribute(occ, 1));
  geometry.setAttribute('aBase', new THREE.BufferAttribute(base, 1));
  geometry.setAttribute('aSun', new THREE.BufferAttribute(sun, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Flat ground cannot hold a cliff band: leave a scatter of large boulders.
function buildBoulderField(spec, sample, sunAt, index, templates) {
  const random = mulberry(700 + index * 13);
  const parts = [];
  const count = 6 + Math.floor(random() * 4);
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(random()) * 15 * spec.s;
    const x = spec.x + Math.cos(angle) * radius;
    const z = spec.z + Math.sin(angle) * radius;
    const ground = sample(x, z);
    const size = 1.1 + Math.pow(random(), 1.6) * 2.8;
    const geometry = templates[i % templates.length].clone();
    geometry.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(x, ground + size * 0.1, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler((random() - 0.5) * 0.5, random() * Math.PI * 2, (random() - 0.5) * 0.5)),
      new THREE.Vector3(size * (0.9 + random() * 0.5), size * (0.8 + random() * 0.5), size * (0.9 + random() * 0.5))
    ));
    const vertices = geometry.attributes.position.count;
    geometry.setAttribute('aOcc', new THREE.BufferAttribute(new Float32Array(vertices).fill(1), 1));
    geometry.setAttribute('aBase', new THREE.BufferAttribute(new Float32Array(vertices).fill(ground + size * 0.45 - 1.0), 1));
    geometry.setAttribute('aSun', new THREE.BufferAttribute(new Float32Array(vertices).fill(sunAt(x, z)), 1));
    parts.push(geometry);
  }
  return parts;
}

function mergeRocks(geometries) {
  const names = ['position', 'normal', 'aOcc', 'aBase', 'aSun'];
  let vertexCount = 0;
  let indexCount = 0;
  for (const g of geometries) {
    vertexCount += g.attributes.position.count;
    indexCount += g.index.count;
  }
  const arrays = Object.fromEntries(names.map((name) => [name, new Float32Array(vertexCount * (name === 'position' || name === 'normal' ? 3 : 1))]));
  const index = new Uint32Array(indexCount);
  let vOffset = 0;
  let iOffset = 0;
  for (const g of geometries) {
    for (const name of names) arrays[name].set(g.attributes[name].array, vOffset * (name === 'position' || name === 'normal' ? 3 : 1));
    const src = g.index.array;
    for (let k = 0; k < src.length; k++) index[iOffset + k] = src[k] + vOffset;
    vOffset += g.attributes.position.count;
    iOffset += src.length;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  for (const name of names) {
    merged.setAttribute(name, new THREE.BufferAttribute(arrays[name], name === 'position' || name === 'normal' ? 3 : 1));
  }
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

export async function addCliffs({ group, terrain }) {
  const sample = createExactSampler(terrain);
  const sunAt = createSunSampler(terrain);
  const templates = [boulderGeometry(71), boulderGeometry(83), boulderGeometry(97)];
  const geometries = [];
  for (let i = 0; i < SITES.length; i++) {
    const spec = SITES[i];
    if (siteSlope(sample, spec.x, spec.z).slope < 0.2) {
      geometries.push(...buildBoulderField(spec, sample, sunAt, i, templates));
    } else {
      geometries.push(buildCliff(spec, sample, sunAt, i));
    }
  }
  for (const template of templates) template.dispose();
  const geometry = mergeRocks(geometries);
  const material = createRockMaterial(terrain, { occ: true, base: true, sun: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Cliff bands';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return { mesh, material };
}
