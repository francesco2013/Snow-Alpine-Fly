import * as THREE from 'three';
import { Noise, clamp, smoothstep } from './noise.js';
import { terrainHeight } from './mountains.js';
import { SKY_HAZE_LINEAR, SKY_HAZE_SUN_LINEAR } from './sky.js';

const CENTER_Z = -200;
const HALF = 3100;
const OUTER = 9800;
const COLUMNS = 640;
const ROWS = 40;

const noise = new Noise(4101);

function mulberry32(seed) {
  let a = seed | 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A ring of far massifs: broad ridged ranges with pyramidal summits, each a
// few faces meeting on arêtes, so the skyline has horns and shoulders instead
// of an even saw-tooth.
const FAR_PEAKS = [];
{
  const random = mulberry32(90210);
  const count = 20;
  for (let i = 0; i < count; i++) {
    const angle = ((i + (random() - 0.5) * 0.7) / count) * Math.PI * 2;
    const distance = 5200 + random() * 3300;
    const radius = 1250 + random() * 950;
    const faces = 3 + (random() < 0.5 ? 1 : 0);
    const phase = random() * Math.PI * 2;
    const fx = [];
    const fz = [];
    for (let f = 0; f < faces; f++) {
      const a = phase + ((f + (random() - 0.5) * 0.4) / faces) * Math.PI * 2;
      fx.push(Math.cos(a));
      fz.push(Math.sin(a));
    }
    FAR_PEAKS.push({
      x: Math.cos(angle) * distance,
      z: CENTER_Z + Math.sin(angle) * distance,
      r: radius,
      h: 420 + random() * 700,
      fx,
      fz,
    });
  }
}

function farHeight(x, z) {
  const r = Math.hypot(x, z - CENTER_Z);
  const rise = smoothstep(4200, 7600, r);
  const range = noise.ridged(x * 0.00021 + 3.1, z * 0.00021 - 1.7, 4);
  const swell = noise.fbm(x * 0.0008 - 4.2, z * 0.0008 + 9.6, 2);
  let h = 90 + (range * 950 + (swell - 0.5) * 260) * rise;
  for (let i = 0; i < FAR_PEAKS.length; i++) {
    const p = FAR_PEAKS[i];
    const dx = x - p.x;
    const dz = z - p.z;
    const d2 = (dx * dx + dz * dz) / (p.r * p.r);
    if (d2 >= 1) continue;
    const d = Math.sqrt(d2);
    const c = dx / (d * p.r);
    const s = dz / (d * p.r);
    let star = 0;
    for (let f = 0; f < p.fx.length; f++) {
      const t = c * p.fx[f] + s * p.fz[f];
      if (t > star) star = t;
    }
    const shaped = d * (1 + 0.55 * (star - 0.7));
    if (shaped < 1) h += p.h * Math.pow(1 - shaped, 1.3);
  }
  return h;
}

const vertexShader = /* glsl */ `
  attribute float aSun;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vSun;

  void main() {
    vSun = aSun;
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    vNormal = normal;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  uniform vec3 uSunDir;
  uniform vec3 uRockColor;
  uniform vec3 uSnowColor;
  uniform vec3 uSunColor;
  uniform vec3 uSkyLight;
  uniform vec3 uGroundLight;
  uniform vec3 uHazeColor;
  uniform vec3 uHazeSunColor;
  uniform float uHazeDensity;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vSun;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec3 N = normalize(vNormal);
    vec3 L = normalize(uSunDir);
    vec3 toFrag = vWorldPos - cameraPosition;
    float dist = length(toFrag);
    vec3 fogDir = toFrag / dist;

    // Snow on everything but the steepest faces; rock bands follow the
    // bedding, which is tilted so the faces are not striped level.
    float n = vnoise(vWorldPos.xz * 0.0016 + vWorldPos.y * 0.0021) * 0.5
      + vnoise(vWorldPos.xz * 0.0071 + vec2(vWorldPos.y * 0.011, 3.0)) * 0.3
      + vnoise(vWorldPos.xz * 0.023 + vec2(7.0, vWorldPos.y * 0.031)) * 0.2;
    float snow = smoothstep(0.56, 0.72, N.y + (n - 0.5) * 0.34 + smoothstep(300.0, 1500.0, vWorldPos.y) * 0.05);
    vec3 rock = uRockColor * (0.65 + 0.7 * n);
    vec3 albedo = mix(rock, uSnowColor, snow);

    float ndl = max(dot(N, L), 0.0);
    vec3 ambient = mix(uGroundLight, uSkyLight, 0.5 + 0.5 * N.y);
    vec3 color = albedo * (ambient * 0.62 + uSunColor * (2.3 * ndl * vSun));

    // Aerial perspective: the same fog as the valley, thickening with range,
    // with the haze pooling in the low ground between the massifs.
    float density = uHazeDensity * (1.0 + 1.3 * smoothstep(3500.0, 8500.0, dist));
    float fog = 1.0 - exp(-dist * density);
    float heightHaze = exp(-max(vWorldPos.y, 0.0) / 900.0);
    fog = clamp(fog * (0.8 + 0.3 * heightHaze), 0.0, 0.95);
    vec3 haze = mix(uHazeColor, uHazeSunColor, pow(max(dot(fogDir, L), 0.0), 5.0) * 0.45);
    color = mix(color, haze, fog);

    gl_FragColor = vec4(color, 1.0);
  }
`;

export function createDistantRanges(sunDir) {
  const group = new THREE.Group();
  group.name = 'Distant ranges';

  // Row 0 is tucked just inside the terrain square; the rest fan out to the
  // horizon with growing spacing.
  const columns = COLUMNS + 1;
  const count = columns * ROWS;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const sun = new Float32Array(count);
  const heights = new Float32Array(count);
  const inner = new Float32Array(columns);
  const radial = new Float32Array(columns * ROWS);

  for (let c = 0; c < columns; c++) {
    const angle = (c / COLUMNS) * Math.PI * 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    inner[c] = Math.min(HALF / Math.max(Math.abs(cos), 1e-6), HALF / Math.max(Math.abs(sin), 1e-6));
    for (let r = 0; r < ROWS; r++) {
      const t = r === 0 ? 0 : 45 + (OUTER - inner[c] - 45) * Math.pow((r - 1) / (ROWS - 2), 1.5);
      const radius = r === 0 ? inner[c] - 18 : inner[c] + t;
      const x = cos * radius;
      const z = CENTER_Z + sin * radius;
      const outside = radius - inner[c];
      const blend = smoothstep(0, 1100, outside);
      let h = farHeight(x, z);
      if (blend < 1) h += (terrainHeight(x, z) - h) * (1 - blend);
      if (r === 0) h -= 7;
      const i = r * columns + c;
      heights[i] = h;
      radial[i] = radius;
      positions[i * 3] = x;
      positions[i * 3 + 1] = h;
      positions[i * 3 + 2] = z;
    }
  }

  const at = (r, c) => heights[r * columns + ((c + COLUMNS) % COLUMNS)];
  for (let r = 0; r < ROWS; r++) {
    const rm = Math.max(0, r - 1);
    const rp = Math.min(ROWS - 1, r + 1);
    for (let c = 0; c < COLUMNS; c++) {
      const i = r * columns + c;
      // Polar finite differences: across the row and along the radius.
      const angle = (c / COLUMNS) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const along = radial[rp * columns + c] - radial[rm * columns + c];
      const across = (at(r, c + 1) - at(r, c - 1)) / 2;
      const dhAcross = across / (Math.max(radial[i], 1) * (Math.PI * 2 / COLUMNS));
      const dhAlong = (at(rp, c) - at(rm, c)) / Math.max(along, 1);
      // Gradient in world space: radial * dhAlong + tangential * dhAcross.
      const gx = cos * dhAlong - sin * dhAcross;
      const gz = sin * dhAlong + cos * dhAcross;
      const inv = 1 / Math.hypot(gx, 1, gz);
      normals[i * 3] = -gx * inv;
      normals[i * 3 + 1] = inv;
      normals[i * 3 + 2] = -gz * inv;
    }
  }

  // Soft self-shadowing: march each vertex toward the sun across the grid.
  const sunHorizon = Math.hypot(sunDir.x, sunDir.z) || 1e-6;
  const sunX = sunDir.x / sunHorizon;
  const sunZ = sunDir.z / sunHorizon;
  const tanAltitude = sunDir.y / sunHorizon;
  const steps = [80, 200, 380, 620, 950, 1400, 2000, 2800];
  const sampleFar = (x, z) => {
    const angle = Math.atan2(z - CENTER_Z, x);
    const c = ((angle / (Math.PI * 2)) * COLUMNS + COLUMNS) % COLUMNS;
    const c0 = Math.floor(c);
    const tc = c - c0;
    const radius = Math.hypot(x, z - CENTER_Z);
    const t = clamp((radius - inner[c0] - 45) / (OUTER - inner[c0] - 45), 0, 1);
    const row = t * (ROWS - 2) + 1;
    const r0 = Math.floor(row);
    const tr = row - r0;
    const r1 = Math.min(ROWS - 1, r0 + 1);
    const a = at(r0, c0) * (1 - tc) + at(r0, c0 + 1) * tc;
    const b = at(r1, c0) * (1 - tc) + at(r1, c0 + 1) * tc;
    return a * (1 - tr) + b * tr;
  };
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    let blocked = 0;
    for (let s = 0; s < steps.length; s++) {
      const d = steps[s];
      const h = sampleFar(x + sunX * d, z + sunZ * d);
      const ray = y + tanAltitude * d;
      blocked = Math.max(blocked, smoothstep(ray - 30, ray + 90, h));
      if (blocked > 0.995) break;
    }
    sun[i] = 1 - blocked * 0.9;
  }

  const indices = new Uint32Array(COLUMNS * (ROWS - 1) * 6);
  let p = 0;
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLUMNS; c++) {
      const a = r * columns + c;
      const b = a + 1;
      const d = a + columns;
      const e = d + 1;
      indices[p++] = a;
      indices[p++] = d;
      indices[p++] = b;
      indices[p++] = b;
      indices[p++] = d;
      indices[p++] = e;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('aSun', new THREE.BufferAttribute(sun, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3().copy(sunDir) },
      uRockColor: { value: new THREE.Color('#3d464e') },
      uSnowColor: { value: new THREE.Color('#dfe8f1') },
      uSunColor: { value: new THREE.Color('#fff0d7') },
      uSkyLight: { value: new THREE.Color('#8cb7e0') },
      uGroundLight: { value: new THREE.Color('#73808a') },
      uHazeColor: { value: new THREE.Color().setRGB(...SKY_HAZE_LINEAR) },
      uHazeSunColor: { value: new THREE.Color().setRGB(...SKY_HAZE_SUN_LINEAR) },
      uHazeDensity: { value: 0.000105 },
    },
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Far massifs';
  mesh.frustumCulled = false;
  group.add(mesh);

  return {
    group,
    update() {},
  };
}
