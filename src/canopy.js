import * as THREE from 'three';
import { SUN_DIR } from './mountains.js';

// Bakes the forest into one RGBA texture laid over the whole terrain:
//
//   R  ground light: 1 = open snow, lower where trees and houses cast shadows
//   G  canopy openness: 1 = no trees, lower where the canopy is closed
//   B  unused (1), A  unused (1)
//
// An all-white texture therefore still means "open ground". Everything is
// splatted numerically: each tree's shadow follows the slope it falls on
// (longer on ground tilted away from the sun, none where the sun cannot reach),
// and overlapping shadows darken like real ones instead of clipping.
export function createCanopyShadow(terrain, forest, village, { resolution = 2048 } = {}) {
  const size = terrain.size;
  const minX = -size * 0.5;
  const minZ = terrain.centerZ - size * 0.5;
  const res = resolution;
  const pxPerMetre = res / size;
  const sample = terrain.sampleHeight;

  const shadow = new Float32Array(res * res);
  const canopy = new Float32Array(res * res);

  const sunHoriz = Math.hypot(SUN_DIR.x, SUN_DIR.z) || 1e-6;
  const dirX = -SUN_DIR.x / sunHoriz;
  const dirZ = -SUN_DIR.z / sunHoriz;
  const tanElev = sunHoriz / Math.max(SUN_DIR.y, 0.05);

  const toPx = (x) => (x - minX) * pxPerMetre;
  const toPy = (z) => (z - minZ) * pxPerMetre;

  // Soft-edged disc, used for crown cover and for the shade under a crown.
  const splatDisc = (grid, x, z, radius, strength) => {
    const cx = toPx(x);
    const cy = toPy(z);
    const r = radius * pxPerMetre;
    const x0 = Math.max(0, Math.floor(cx - r - 1));
    const x1 = Math.min(res - 1, Math.ceil(cx + r + 1));
    const y0 = Math.max(0, Math.floor(cy - r - 1));
    const y1 = Math.min(res - 1, Math.ceil(cy + r + 1));
    for (let py = y0; py <= y1; py++) {
      const dz = py + 0.5 - cy;
      for (let px = x0; px <= x1; px++) {
        const dx = px + 0.5 - cx;
        const d = Math.sqrt(dx * dx + dz * dz);
        const w = Math.max(0, Math.min(1, r - d + 0.5));
        if (w > 0) grid[py * res + px] += strength * w;
      }
    }
  };

  // A tree shadow: narrow at the trunk, widening to the crown, fading at the tip.
  const splatShadow = (x, z, length, radius, strength) => {
    const cx = toPx(x);
    const cy = toPy(z);
    const lengthPx = Math.max(length * pxPerMetre, 0.5);
    const radiusPx = radius * pxPerMetre;
    // Walk the strip at half-pixel steps instead of scanning its bounding box.
    const headSpan = radiusPx + 0.12 * lengthPx;
    const tailSpan = radiusPx + 0.15 * lengthPx;
    for (let along = -radiusPx; along <= lengthPx + radiusPx; along += 0.5) {
      const t = along <= 0 ? 0 : along >= lengthPx ? 1 : along / lengthPx;
      const head = Math.min(1, (along + radiusPx) / headSpan);
      const tail = Math.min(1, (lengthPx + radiusPx - along) / tailSpan);
      const weight = strength * head * tail * (0.5 + 0.5 * t) * 0.25;
      if (weight < 0.002) continue;
      const halfWidth = radiusPx * (0.5 + 0.5 * t) + 0.5;
      const bx = cx + dirX * along;
      const by = cy + dirZ * along;
      for (let across = -halfWidth; across < halfWidth; across += 0.5) {
        const px = Math.floor(bx - dirZ * across);
        const py = Math.floor(by + dirX * across);
        if (px < 0 || py < 0 || px >= res || py >= res) continue;
        shadow[py * res + px] += weight;
      }
    }
  };

  // Shadow length on the local ground plane, from the terrain normal.
  const shadowLength = (x, z, height, fallback) => {
    if (!sample) return fallback;
    const d = 6;
    const dhdx = (sample(x + d, z) - sample(x - d, z)) / (2 * d);
    const dhdz = (sample(x, z + d) - sample(x, z - d)) / (2 * d);
    const ny = 1 / Math.hypot(dhdx, 1, dhdz);
    const ndl = (-dhdx * SUN_DIR.x + SUN_DIR.y - dhdz * SUN_DIR.z) * ny;
    if (ndl <= 0.03) return 0;
    return Math.min(48, (height * ny * tanElev) / Math.max(ndl, 0.14));
  };

  // ---- Trees ----
  const points = forest?.counts?.shadePoints || forest?.shadePoints || [];
  for (let i = 0; i < points.length; i++) {
    const t = points[i];
    const height = t.height ?? (t.kind === 'larch' ? 9.5 : 11.5) * t.scale;
    const radius = t.radius ?? (t.kind === 'hero' ? 2.8 : 2.1) * t.scale;
    splatDisc(canopy, t.x, t.z, radius * 1.9, 3);
    splatDisc(shadow, t.x, t.z, radius * 1.3, 0.42);
    const sun = t.sun ?? 1;
    if (sun < 0.06) continue;
    const length = shadowLength(t.x, t.z, height, Math.min(25, height * tanElev * 0.9));
    if (length > 0.5) splatShadow(t.x, t.z, length, radius, 0.62 * sun);
  }

  // ---- Hero pines (their crisp near shadow comes from the real-time pass) ----
  const pines = forest?.group?.userData?.nearPines || [];
  for (let i = 0; i < pines.length; i++) {
    const t = pines[i];
    splatDisc(canopy, t.x, t.z, t.radius * 1.9, 2.4);
    splatDisc(shadow, t.x, t.z, t.radius * 1.3, 0.3);
    const sun = t.sun ?? 1;
    if (sun < 0.06) continue;
    const length = shadowLength(t.x, t.z, t.height, Math.min(25, t.height * tanElev * 0.9));
    if (length > 0.5) splatShadow(t.x, t.z, length, t.radius, 0.34 * sun);
  }

  // ---- Houses: footprint plus the swept shadow of the roof volume ----
  const placements = village?.placements || [];
  const segmentHitsBox = (ax, az, bx, bz, hx, hz) => {
    let t0 = 0;
    let t1 = 1;
    const dx = bx - ax;
    const dz = bz - az;
    if (Math.abs(dx) < 1e-9) {
      if (ax < -hx || ax > hx) return false;
    } else {
      let ta = (-hx - ax) / dx;
      let tb = (hx - ax) / dx;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return false;
    }
    if (Math.abs(dz) < 1e-9) {
      if (az < -hz || az > hz) return false;
    } else {
      let ta = (-hz - az) / dz;
      let tb = (hz - az) / dz;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return false;
    }
    return true;
  };

  for (const p of placements) {
    const hx = (p.width || 8.4) * 0.5 * (p.scale || 1);
    const hz = (p.depth || 6.8) * 0.5 * (p.scale || 1);
    const height = 6.4 * (p.scale || 1);
    const cos = Math.cos(p.rotation || 0);
    const sin = Math.sin(p.rotation || 0);
    const length = shadowLength(p.x, p.z, height, Math.min(34, height * tanElev * 1.25));
    const reach = Math.hypot(hx, hz) + length + 2;
    const x0 = Math.max(0, Math.floor(toPx(p.x - reach)));
    const x1 = Math.min(res - 1, Math.ceil(toPx(p.x + reach)));
    const y0 = Math.max(0, Math.floor(toPy(p.z - reach)));
    const y1 = Math.min(res - 1, Math.ceil(toPy(p.z + reach)));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        let hits = 0;
        let foot = 0;
        for (let sy = 0; sy < 2; sy++) {
          for (let sx = 0; sx < 2; sx++) {
            const wx = minX + (px + 0.25 + sx * 0.5) / pxPerMetre - p.x;
            const wz = minZ + (py + 0.25 + sy * 0.5) / pxPerMetre - p.z;
            const lx = wx * cos - wz * sin;
            const lz = wx * sin + wz * cos;
            if (Math.abs(lx) <= hx && Math.abs(lz) <= hz) foot++;
            if (length > 0.5) {
              const ax = lx - (dirX * cos - dirZ * sin) * length;
              const az = lz - (dirX * sin + dirZ * cos) * length;
              if (segmentHitsBox(ax, az, lx, lz, hx, hz)) hits++;
            }
          }
        }
        if (foot || hits) {
          shadow[py * res + px] += (foot / 4) * 0.9 + (hits / 4) * 0.85;
        }
      }
    }
  }

  // ---- Soften: one separable [1 2 1] pass on each grid ----
  const blur = (grid) => {
    const tmp = new Float32Array(res * res);
    for (let y = 0; y < res; y++) {
      const row = y * res;
      for (let x = 0; x < res; x++) {
        const a = grid[row + (x > 0 ? x - 1 : x)];
        const b = grid[row + x];
        const c = grid[row + (x < res - 1 ? x + 1 : x)];
        tmp[row + x] = (a + 2 * b + c) * 0.25;
      }
    }
    for (let y = 0; y < res; y++) {
      const up = (y > 0 ? y - 1 : y) * res;
      const row = y * res;
      const dn = (y < res - 1 ? y + 1 : y) * res;
      for (let x = 0; x < res; x++) {
        grid[row + x] = (tmp[up + x] + 2 * tmp[row + x] + tmp[dn + x]) * 0.25;
      }
    }
  };
  blur(shadow);
  blur(canopy);
  blur(canopy);

  // ---- Pack ----
  const data = new Uint8Array(res * res * 4);
  const lightLut = new Uint8Array(1025);
  const openLut = new Uint8Array(1025);
  for (let i = 0; i <= 1024; i++) {
    const v = i / 1024;
    // Shadow density 0..3.2 and crown cover 0..1.5 are mapped through a
    // transmittance, so overlapping shadows saturate instead of clipping.
    lightLut[i] = Math.round(255 * Math.max(0.16, Math.exp(-v * 3.2 * 1.4)));
    openLut[i] = Math.round(255 * Math.max(0.18, Math.exp(-v * 4.0 * 0.22)));
  }
  for (let i = 0; i < res * res; i++) {
    const s = Math.min(1, shadow[i] / 3.2);
    const c = Math.min(1, canopy[i] / 4.0);
    data[i * 4] = lightLut[Math.round(s * 1024)];
    data[i * 4 + 1] = openLut[Math.round(c * 1024)];
    data[i * 4 + 2] = 255;
    data[i * 4 + 3] = 255;
  }

  const texture = new THREE.DataTexture(data, res, res, THREE.RGBAFormat);
  texture.flipY = false;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return { texture, minX, minZ, size };
}
