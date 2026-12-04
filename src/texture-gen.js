import * as THREE from 'three';
import { clamp, smoothstep } from './noise.js';

// Seamless, tileable value noise. Integer periods keep every octave continuous
// across the texture edges, which matters for the large world-space triplanar
// projections used by the mountain shader.

function hash2i(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function tileNoise(u, v, frequency, seed) {
  const fx = u * frequency;
  const fy = v * frequency;
  const xi = Math.floor(fx);
  const yi = Math.floor(fy);
  const xf = fx - xi;
  const yf = fy - yi;

  const period = frequency;
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;

  const a = hash2i(x0, y0, seed);
  const b = hash2i(x1, y0, seed);
  const c = hash2i(x0, y1, seed);
  const d = hash2i(x1, y1, seed);

  const sx = fade(xf);
  const sy = fade(yf);
  const top = a + (b - a) * sx;
  const bottom = c + (d - c) * sx;
  return top + (bottom - top) * sy;
}

function tileFbm(u, v, baseFrequency, octaves, seed, gain = 0.5) {
  let sum = 0;
  let norm = 0;
  let amp = 0.5;
  let frequency = baseFrequency;

  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, frequency, seed + i * 131) * amp;
    norm += amp;
    amp *= gain;
    frequency = Math.min(512, frequency * 2);
  }

  return sum / norm;
}

function makeCanvasTexture(data, size, anisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  image.data.set(data);
  ctx.putImageData(image, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

async function buildDetailMap({ size, type, anisotropy, onProgress, yieldFrame }) {
  const data = new Uint8ClampedArray(size * size * 4);
  const heights = new Float32Array(size * size);
  const isSnow = type === 'snow';

  for (let y = 0; y < size; y++) {
    const v = y / size;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      let h;
      let albedo;
      let aux;

      if (isSnow) {
        // Wind-carved sastrugi over a granular, crystalline base.
        const broad = tileFbm(u, v, 8, 5, 211);
        const fine = tileFbm(u, v, 32, 4, 907);
        const grain = tileNoise(u, v, 192, 71);
        const ripplePhase = (u * 9 + v * 4) * Math.PI * 2 + broad * 15.0 + fine * 5.0;
        const ripple = Math.sin(ripplePhase) * 0.5 + 0.5;
        const ripple2 = Math.sin((u * 4 - v * 11) * Math.PI * 2 - broad * 21.0) * 0.5 + 0.5;

        h = broad * 0.52 + fine * 0.25 + ripple * 0.13 + ripple2 * 0.05 + grain * 0.05;
        albedo = 0.82 + grain * 0.16 + (ripple - 0.5) * 0.06;
        aux = smoothstep(0.84, 0.985, grain) * smoothstep(0.3, 0.8, fine);
      } else {
        // Layered slate, fracture networks, and frost-shattered grain.
        const broad = tileFbm(u, v, 6, 6, 307);
        const medium = tileFbm(u, v, 19, 4, 811);
        const grain = tileNoise(u, v, 160, 97);
        const strata = 0.5 + 0.5 * Math.sin((v * 8.0 + broad * 4.2 + medium * 1.7) * Math.PI * 2);
        const veinA = 1 - Math.abs(tileFbm(u, v, 5, 5, 419) * 2 - 1);
        const veinB = 1 - Math.abs(tileFbm(u, v, 12, 3, 733) * 2 - 1);
        const crack = Math.max(smoothstep(0.90, 0.995, veinA), smoothstep(0.94, 1.0, veinB) * 0.7);

        h = broad * 0.36 + medium * 0.24 + strata * 0.22 + grain * 0.18 - crack * 0.2;
        albedo = 0.42 + grain * 0.30 + strata * 0.23 - crack * 0.25;
        aux = clamp(0.35 + crack * 0.65 + (1 - strata) * 0.1);
      }

      heights[y * size + x] = h;
      const i = (y * size + x) * 4;
      // Temporary store; normals are written in a second pass.
      data[i + 2] = Math.round(clamp(albedo, 0, 1) * 255);
      data[i + 3] = Math.round(clamp(aux, 0, 1) * 255);
    }

    if (y % 16 === 15) {
      onProgress((y + 1) / size);
      await yieldFrame();
    }
  }

  // Normal from the height field, with wrapped central differences.
  const strength = isSnow ? 2.7 : 4.6;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dhdx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dhdz = (heights[yp * size + x] - heights[ym * size + x]) * strength;
      const inv = 1 / Math.hypot(dhdx, dhdz, 1);

      const i = (y * size + x) * 4;
      data[i] = Math.round(((-dhdx * inv) * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round(((-dhdz * inv) * 0.5 + 0.5) * 255);
    }
  }

  return makeCanvasTexture(data, size, anisotropy);
}

export async function createTerrainDetailMaps({ onProgress = () => {}, anisotropy = 4 } = {}) {
  const size = 512;
  const yieldFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

  onProgress(0.02, 'Weaving wind texture');
  await yieldFrame();

  const snowMap = await buildDetailMap({
    size,
    type: 'snow',
    anisotropy,
    onProgress: (p) => onProgress(0.02 + p * 0.44, 'Weaving wind texture'),
    yieldFrame,
  });

  onProgress(0.52, 'Splitting the bedrock');
  await yieldFrame();

  const rockMap = await buildDetailMap({
    size,
    type: 'rock',
    anisotropy,
    onProgress: (p) => onProgress(0.52 + p * 0.44, 'Splitting the bedrock'),
    yieldFrame,
  });

  onProgress(1, 'Textures ready');
  await yieldFrame();

  return { snowMap, rockMap };
}

export async function createCloudTexture(size = 1024) {
  const width = size;
  const height = Math.floor(size * 0.5);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width, height);
  const data = image.data;

  for (let y = 0; y < height; y++) {
    const v = (y / height) * 2 - 1;
    for (let x = 0; x < width; x++) {
      const u = (x / width) * 2 - 1;
      const i = (y * width + x) * 4;
      const ellipse = 1 - Math.sqrt((u * 0.94) ** 2 + (v * 1.32) ** 2);
      if (ellipse <= 0) {
        data[i + 3] = 0;
        continue;
      }

      const px = u * 3.2 + 7.3;
      const py = v * 4.4 - 2.7;
      const billow = tileFbm((px * 0.23) % 1, (py * 0.23) % 1, 8, 4, 501);
      const wisps = tileFbm((px * 0.75) % 1, (py * 0.24) % 1, 16, 3, 509);
      let alpha = ellipse * 0.9 + (billow - 0.5) * 0.95 + (wisps - 0.5) * 0.35 - 0.2;
      alpha = smoothstep(0.06, 0.66, alpha);

      const edge = smoothstep(0, 0.06, 1 - Math.abs(u)) * smoothstep(0, 0.08, 1 - Math.abs(v));
      alpha *= edge;

      const shade = 0.84 + 0.16 * billow;
      data[i] = 255 * shade;
      data[i + 1] = 255 * shade;
      data[i + 2] = 255 * shade;
      data[i + 3] = Math.round(clamp(alpha, 0, 1) * 255);
    }
  }

  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}
