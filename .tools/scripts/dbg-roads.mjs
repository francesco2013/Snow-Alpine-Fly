import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { terrainHeight } = await import(pathToFileURL(path.resolve('src/mountains.js')).href);
const { VILLAGE_ROADS, SQUARE } = await import(pathToFileURL(path.resolve('src/valley-config.js')).href);
// cross-section tilt at a few road points: sample +-3.5 m across the road direction
const stats = [];
for (const road of VILLAGE_ROADS) {
  for (let i = 0; i < road.length - 1; i++) {
    const a = road[i], b = road[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = -(b.z - a.z) / len, nz = (b.x - a.x) / len;
    for (const t of [0.25, 0.5, 0.75]) {
      const cx = a.x + (b.x - a.x) * t, cz = a.z + (b.z - a.z) * t;
      const h1 = terrainHeight(cx + nx * 3.5, cz + nz * 3.5), h2 = terrainHeight(cx - nx * 3.5, cz - nz * 3.5), hc = terrainHeight(cx, cz);
      stats.push(Math.abs(h1 - h2));
    }
  }
}
stats.sort((x, y) => x - y);
console.log('road cross-tilt at +-3.5 m: median', stats[Math.floor(stats.length / 2)].toFixed(2), 'p90', stats[Math.floor(stats.length * 0.9)].toFixed(2), 'max', stats[stats.length - 1].toFixed(2), 'n', stats.length);
// square flatness
let lo = Infinity, hi = -Infinity;
for (let a = 0; a < 16; a++) for (const r of [0, 12, 24, 34]) {
  const x = SQUARE.x + Math.cos(a / 16 * Math.PI * 2) * r, z = SQUARE.z + Math.sin(a / 16 * Math.PI * 2) * r;
  const h = terrainHeight(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h);
}
console.log('square level', lo.toFixed(2), hi.toFixed(2));
const t0 = Date.now();
let s = 0;
for (let i = 0; i < 333000; i++) { const x = -3100 + (i % 577) * 10.76, z = -3300 + Math.floor(i / 577) * 10.76; s += terrainHeight(x, z); }
console.log('333k samples in', Date.now() - t0, 'ms', s.toFixed(0));
