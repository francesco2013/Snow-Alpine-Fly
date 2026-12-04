// Deterministic, dependency-free value noise used to sculpt the massif.
// A fast integer hash keeps the terrain identical on every load.

function hash2i(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function clamp(v, a = 0, b = 1) {
  return Math.max(a, Math.min(b, v));
}

export function smoothstep(a, b, v) {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

export function mix(a, b, t) {
  return a + (b - a) * t;
}

export class Noise {
  constructor(seed = 1337) {
    this.seed = seed | 0;
  }

  noise2(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = fade(xf);
    const v = fade(yf);

    const a = hash2i(xi, yi, this.seed);
    const b = hash2i(xi + 1, yi, this.seed);
    const c = hash2i(xi, yi + 1, this.seed);
    const d = hash2i(xi + 1, yi + 1, this.seed);

    return mix(mix(a, b, u), mix(c, d, u), v);
  }

  fbm(x, y, octaves = 5, lacunarity = 2.02, gain = 0.5) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let px = x;
    let py = y;

    for (let i = 0; i < octaves; i++) {
      // Rotate each octave slightly to break up grid-aligned artefacts.
      const nx = px * 1.6 - py * 1.2;
      const ny = px * 1.2 + py * 1.6;
      sum += this.noise2(nx, ny) * amp;
      norm += amp;
      amp *= gain;
      px *= lacunarity;
      py *= lacunarity;
    }

    return sum / norm;
  }

  ridged(x, y, octaves = 5, lacunarity = 2.03, gain = 0.52) {
    let sum = 0;
    let amp = 0.55;
    let norm = 0;
    let px = x;
    let py = y;

    for (let i = 0; i < octaves; i++) {
      const n = this.noise2(px, py);
      const ridge = 1 - Math.abs(n * 2 - 1);
      sum += ridge * ridge * amp;
      norm += amp;
      amp *= gain;
      px *= lacunarity;
      py *= lacunarity;
    }

    return sum / norm;
  }

  billow(x, y, octaves = 4) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let px = x;
    let py = y;

    for (let i = 0; i < octaves; i++) {
      sum += Math.abs(this.noise2(px, py) * 2 - 1) * amp;
      norm += amp;
      amp *= 0.5;
      px *= 2.07;
      py *= 2.07;
    }

    return sum / norm;
  }
}
