import * as THREE from 'three';
import { SUN_DIR } from './mountains.js';

// The visible sky is an analytic clear-sky model (Rayleigh + aerosol single
// scattering with a multiple-scattering fill) fitted to photographic targets
// through the ACES + grade pipeline, plus a thin cirrus layer and the sun.
// Constants come from .tools/agents/sky/fit.mjs; keep the two in sync.

// Horizon haze. These are linear-light values chosen so the horizon displays as
// a pale blue-white; the terrain fog should use the same pair so far ridges
// dissolve into the sky without a seam. The blue exceeds 1.0, so they are
// linear RGB triplets (THREE.Color.setRGB), not sRGB hex.
export const SKY_HAZE_LINEAR = [0.4333, 0.7162, 1.3214];
export const SKY_HAZE_SUN_LINEAR = [1.0097, 1.0283, 0.9038];

const vertexShader = /* glsl */ `
  varying vec3 direction;

  void main() {
    direction = position;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_Position.z = gl_Position.w;
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uHazeColor;
  uniform vec3 uHazeSunColor;
  uniform vec3 uCloudColor;
  uniform float uHazeScale;
  uniform float uCloudOpacity;
  uniform float uTime;
  uniform sampler2D uNoise;
  uniform sampler2D uClouds;

  varying vec3 direction;

  // Zenith optical depths and fitted constants.
  const vec3 BETA_R = vec3(0.08334, 0.19398, 0.47597);
  const vec3 BETA_M = vec3(0.0068, 0.0072, 0.00775);
  const vec3 TAU = BETA_R + BETA_M;
  const vec3 SCAT_R = BETA_R / TAU;
  const vec3 SCAT_M = BETA_M / TAU;
  const vec3 MS_FILL = vec3(0.85, 0.62, 1.0) * 0.0237;
  const vec3 SUN_T = vec3(0.9861, 0.9693, 0.9278);
  const vec3 TINT = vec3(1.18, 0.97, 1.0);
  const float M_POW = 0.5241;
  const float MIE_G = 0.55;
  const float SUN_E = 13.712;
  const float SATURATION = 1.2689;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  // Kasten & Young relative optical airmass (1 at the zenith, ~38 at the horizon).
  float airmass(float cosZ) {
    float z = degrees(acos(cosZ));
    return 1.0 / (cosZ + 0.50572 * pow(96.07995 - z, -1.6364));
  }

  void main() {
    vec3 dir = normalize(direction);
    vec3 sunDir = normalize(uSunDir);
    float cosZ = max(dir.y, 0.0);
    float mu = dot(dir, sunDir);
    float mu01 = max(mu, 0.0);

    // Clear sky: Rayleigh and aerosol single scattering along the view ray.
    float m = pow(airmass(cosZ), M_POW);
    vec3 trans = exp(-TAU * m);
    float muM = min(mu, 0.9965);
    float phaseR = 0.0596831 * (1.0 + mu * mu);
    float phaseM = (1.0 - MIE_G * MIE_G) / (12.566371 * pow(1.0 + MIE_G * MIE_G - 2.0 * MIE_G * muM, 1.5));
    vec3 sky = (SCAT_R * phaseR + SCAT_M * phaseM) * (1.0 - trans)
      + MS_FILL * (1.0 - exp(-TAU * m * 0.4));
    sky *= SUN_T * SUN_E;
    float skyLuma = dot(sky, vec3(0.2126, 0.7152, 0.0722));
    sky = max(vec3(0.0), skyLuma + (sky - skyLuma) * SATURATION) * TINT;

    // Winter cloud deck. A Blender-authored 4K tileable field is projected on
    // a plane above the camera: R = altocumulus, G = cirrus, B = cloud banks.
    // The plane projection compresses the cells toward the horizon naturally.
    vec2 plane = dir.xz / (dir.y + 0.115);
    plane = mat2(0.82, 0.57, -0.57, 0.82) * plane;
    vec2 q = plane * 0.22 + vec2(uTime * 0.00055, uTime * 0.00019);
    vec3 cloud = texture2D(uClouds, q).rgb;
    vec3 cloudFar = texture2D(uClouds, q * 2.7 + vec2(0.31, 0.17)).rgb;
    float cumulus = smoothstep(0.08, 0.64, cloud.r) * smoothstep(0.02, 0.16, cloudFar.r);
    float cirrus = smoothstep(0.38, 0.78, cloud.g);
    float cover = clamp(cumulus * 0.95 + cirrus * 0.28, 0.0, 0.95);
    cover *= smoothstep(0.015, 0.16, dir.y);
    // Lit tops pick up the sun, bases stay cool. The higher-frequency sample is
    // a cheap stand-in for cloud self-shadowing.
    float lit = smoothstep(0.25, 0.85, cloudFar.r);
    vec3 cloudLight = mix(uCloudColor * vec3(0.62, 0.66, 0.73), uCloudColor * 1.12, lit);
    cloudLight += uSunColor * pow(mu01, 5.0) * (0.20 + 0.45 * lit);
    sky = mix(sky, cloudLight, cover * uCloudOpacity);

    // Sun: a broad aureole, a tight glow and the disc itself.
    sky += uSunColor * (pow(mu01, 14.0) * 0.05 + pow(mu01, 160.0) * 0.28 + pow(mu01, 2200.0) * 1.4);
    sky += uSunColor * smoothstep(0.999972, 0.999990, mu) * 26.0;

    // Horizon haze, using the same formula as the terrain fog so the two meet.
    float elevation = degrees(asin(clamp(dir.y, -1.0, 1.0)));
    vec3 haze = mix(uHazeColor, uHazeSunColor, pow(mu01, 5.0) * 0.45);
    sky = mix(sky, haze, exp(-max(elevation, 0.0) / uHazeScale));

    // Below the horizon the haze deepens into cool ground shadow.
    sky *= 1.0 - 0.38 * smoothstep(0.0, 0.4, -dir.y);

    // Very slight dithering keeps the huge gradient free of banding.
    float dither = (hash21(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.0025;
    gl_FragColor = vec4(max(sky + dither, 0.0), 1.0);
  }
`;

function latticeHash(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function periodicNoise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = latticeHash(x0, y0, seed);
  const b = latticeHash(x1, y0, seed);
  const c = latticeHash(x0, y1, seed);
  const d = latticeHash(x1, y1, seed);
  return a + (b - a) * u + (c - a + (a - b + d - c) * u) * v;
}

function periodicFbm(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += periodicNoise(u * period, v * period, period, seed + o * 17) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

// Tileable cloud noise: R = cloud body, G = fine fibre, B = large-scale cover.
function makeCloudNoise(size = 256) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = (y * size + x) * 4;
      data[i] = Math.round(periodicFbm(u, v, 4, 6, 11) * 255);
      data[i + 1] = Math.round(periodicFbm(u, v, 8, 5, 23) * 255);
      data[i + 2] = Math.round(periodicFbm(u, v, 2, 5, 37) * 255);
      data[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createSky({ clouds = null } = {}) {
  const geometry = new THREE.SphereGeometry(7200, 32, 16);
  const uniforms = {
    uSunDir: { value: new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z) },
    uSunColor: { value: new THREE.Color('#fff1dc') },
    uHazeColor: { value: new THREE.Color().setRGB(...SKY_HAZE_LINEAR) },
    uHazeSunColor: { value: new THREE.Color().setRGB(...SKY_HAZE_SUN_LINEAR) },
    uCloudColor: { value: new THREE.Color(0.80, 0.82, 0.86) },
    uHazeScale: { value: 3.6 },
    uCloudOpacity: { value: 0.92 },
    uTime: { value: 0 },
    uNoise: { value: makeCloudNoise() },
    uClouds: { value: null },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });

  if (clouds) uniforms.uClouds.value = clouds;

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Dawn sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;

  return {
    mesh,
    uniforms,
    update(camera, time) {
      mesh.position.copy(camera.position);
      uniforms.uTime.value = time;
    },
  };
}
