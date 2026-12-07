// Bake the terrain curvature/flow fields at 2048^2 so the snow mask can be
// sampled per fragment instead of interpolated from the 832^2 mesh.
//
//   node tools/terrain/bake_terrain_detail.mjs
//
// Output: assets/textures/terrain/terrain_detail_2k.png
//   R = near convexity   (-1.0 .. 1.0 mapped to 0 .. 1)
//   G = far curvature    (-1.0 .. 1.0 mapped to 0 .. 1)
//   B = drainage flow    (0 .. 1)
//   A = 255
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { terrainHeight } from '../../src/mountains.js';

const ROOT = process.cwd();
const SIZE = Number(process.env.SIZE || 2048);
const TERRAIN_SIZE = 6200;
const CENTER_Z = -200;
const STEP = TERRAIN_SIZE / (SIZE - 1);
const MIN_X = -TERRAIN_SIZE / 2;
const MIN_Z = CENTER_Z - TERRAIN_SIZE / 2;

const N = SIZE;
const count = N * N;
console.log(`baking ${N}x${N} terrain detail (${STEP.toFixed(2)} m/texel)`);

const heights = new Float32Array(count);
const t0 = Date.now();
for (let iz = 0; iz < N; iz++) {
  const z = MIN_Z + iz * STEP;
  const row = iz * N;
  for (let ix = 0; ix < N; ix++) {
    heights[row + ix] = terrainHeight(MIN_X + ix * STEP, z);
  }
  if ((iz & 255) === 255) {
    console.log(`  heights ${((iz / N) * 100).toFixed(0)}% ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
}

function blur(src, radius = 1) {
  let a = src;
  let b = new Float32Array(count);
  for (let pass = 0; pass < radius; pass++) {
    for (let iz = 0; iz < N; iz++) {
      const zm = Math.max(0, iz - 1) * N;
      const z0 = iz * N;
      const zp = Math.min(N - 1, iz + 1) * N;
      for (let ix = 0; ix < N; ix++) {
        const xm = Math.max(0, ix - 1);
        const xp = Math.min(N - 1, ix + 1);
        b[z0 + ix] = (
          a[zm + xm] + a[zm + ix] * 2 + a[zm + xp] +
          a[z0 + xm] * 2 + a[z0 + ix] * 4 + a[z0 + xp] * 2 +
          a[zp + xm] + a[zp + ix] * 2 + a[zp + xp]
        ) / 16;
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

function curvature(offsetCells) {
  const out = new Float32Array(count);
  const distance = offsetCells * STEP;
  const dirs = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [1, -1], [-1, 1], [1, 1],
  ];
  for (let iz = 0; iz < N; iz++) {
    const row = iz * N;
    for (let ix = 0; ix < N; ix++) {
      let sum = 0;
      for (const [dx, dz] of dirs) {
        const x = Math.min(N - 1, Math.max(0, ix + dx * offsetCells));
        const z = Math.min(N - 1, Math.max(0, iz + dz * offsetCells));
        sum += heights[z * N + x];
      }
      out[row + ix] = (heights[row + ix] - sum / dirs.length) / distance;
    }
  }
  return blur(out, 1);
}

console.log('  near curvature');
const convex = curvature(5);   // ~15 m, same physical scale as the old mesh
console.log('  far curvature');
const far = curvature(15);     // ~45 m

// D8 drainage accumulation, same recipe as terrain.js.
console.log('  drainage');
let minH = Infinity;
let maxH = -Infinity;
for (let i = 0; i < count; i++) {
  if (heights[i] < minH) minH = heights[i];
  if (heights[i] > maxH) maxH = heights[i];
}
const buckets = 4096;
const scale = (buckets - 1) / Math.max(maxH - minH, 1);
const bucket = new Uint16Array(count);
const start = new Uint32Array(buckets + 1);
for (let i = 0; i < count; i++) {
  const b = ((maxH - heights[i]) * scale) | 0;
  bucket[i] = b;
  start[b + 1]++;
}
for (let b = 0; b < buckets; b++) start[b + 1] += start[b];
const cursor = start.slice(0, buckets);
const order = new Uint32Array(count);
for (let i = 0; i < count; i++) order[cursor[bucket[i]]++] = i;
const acc = new Float32Array(count).fill(1);
for (let k = 0; k < count; k++) {
  const i = order[k];
  const ix = i % N;
  const iz = (i - ix) / N;
  const h = heights[i];
  let best = -1;
  let bestDrop = 1e-5;
  for (let dz = -1; dz <= 1; dz++) {
    const z = iz + dz;
    if (z < 0 || z >= N) continue;
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dz === 0) continue;
      const x = ix + dx;
      if (x < 0 || x >= N) continue;
      const j = z * N + x;
      const drop = (h - heights[j]) * (dx !== 0 && dz !== 0 ? 0.7071 : 1);
      if (drop > bestDrop) {
        bestDrop = drop;
        best = j;
      }
    }
  }
  if (best >= 0) acc[best] += acc[i];
}
const flow = new Float32Array(count);
for (let i = 0; i < count; i++) flow[i] = Math.min(1, Math.log2(1 + acc[i]) / 12);
const flowSmooth = blur(flow, 1);

const sample = new Float32Array(count);
for (let i = 0; i < count; i++) sample[i] = Math.abs(convex[i]);
sample.sort();
const p50 = sample[Math.floor(count * 0.5)];
const p95 = sample[Math.floor(count * 0.95)];
const p99 = sample[Math.floor(count * 0.99)];
for (let i = 0; i < count; i++) sample[i] = Math.abs(far[i]);
sample.sort();
console.log(`  |convex| p50 ${p50.toFixed(3)} p95 ${p95.toFixed(3)} p99 ${p99.toFixed(3)}`);
console.log(`  |far|    p50 ${sample[Math.floor(count * 0.5)].toFixed(3)} p95 ${sample[Math.floor(count * 0.95)].toFixed(3)} p99 ${sample[Math.floor(count * 0.99)].toFixed(3)}`);

const RANGE = 1.0;
const rgba = Buffer.alloc(count * 4);
for (let i = 0; i < count; i++) {
  const r = Math.max(0, Math.min(1, convex[i] / (2 * RANGE) + 0.5));
  const g = Math.max(0, Math.min(1, far[i] / (2 * RANGE) + 0.5));
  const b = Math.max(0, Math.min(1, flowSmooth[i]));
  rgba[i * 4] = Math.round(r * 255);
  rgba[i * 4 + 1] = Math.round(g * 255);
  rgba[i * 4 + 2] = Math.round(b * 255);
  rgba[i * 4 + 3] = 255;
}

const out = path.join(ROOT, 'assets/textures/terrain/terrain_detail_2k.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
await sharp(rgba, { raw: { width: N, height: N, channels: 4 } }).png({ compressionLevel: 9 }).toFile(out);
console.log(`wrote ${out} ${(fs.statSync(out).size / 1e6).toFixed(2)} MB in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
