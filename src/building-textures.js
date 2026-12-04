import * as THREE from 'three';

function hash2(x, y, seed = 0) {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function makeTexture(canvas, srgb = false) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return texture;
}

function normalTexture(height, size, strength = 2.0) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  const data = image.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * strength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      data[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = makeTexture(canvas, false);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function grayTexture(values, size, anisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = Math.round(Math.max(0, Math.min(1, values[i] || 0.8)) * 255);
    image.data[i * 4] = v;
    image.data[i * 4 + 1] = v;
    image.data[i * 4 + 2] = v;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const texture = makeTexture(canvas, false);
  texture.anisotropy = anisotropy;
  return texture;
}

export function createBuildingTextures({ anisotropy = 4 } = {}) {
  // ── Timber siding ─────────────────────────────────────────────
  const woodSize = 1024;
  const woodCanvas = document.createElement('canvas');
  woodCanvas.width = woodCanvas.height = woodSize;
  const woodCtx = woodCanvas.getContext('2d');
  const woodImage = woodCtx.createImageData(woodSize, woodSize);
  const woodHeight = new Float32Array(woodSize * woodSize);
  const woodRough = new Float32Array(woodSize * woodSize);
  const plankCount = 10;
  const plankWidth = woodSize / plankCount;

  for (let y = 0; y < woodSize; y++) {
    for (let x = 0; x < woodSize; x++) {
      const plank = Math.floor(x / plankWidth);
      const local = x % plankWidth;
      const edge = Math.min(local, plankWidth - local);
      const seam = edge < 2.4;
      const tone = 0.72 + hash2(plank, 3, 7) * 0.28;
      const grainA = Math.sin(local * 0.17 + y * 0.022 + plank * 4.7) * 0.5 + 0.5;
      const grainB = Math.sin(local * 0.041 - y * 0.009 + plank * 1.9) * 0.5 + 0.5;
      const knot = hash2(plank * 3.1, Math.floor(y / 46), 13) > 0.88
        ? Math.max(0, 1 - Math.hypot((local - plankWidth * 0.55) / 7, (y % 46 - 23) / 9))
        : 0;
      const grain = grainA * 0.055 + grainB * 0.03 + knot * 0.16;
      let r = (92 + grain * 195) * tone;
      let g = (61 + grain * 125) * tone;
      let b = (39 + grain * 78) * tone;
      if (seam) {
        r *= 0.32;
        g *= 0.32;
        b *= 0.32;
      }
      const i = y * woodSize + x;
      woodImage.data[i * 4] = Math.max(0, Math.min(255, r));
      woodImage.data[i * 4 + 1] = Math.max(0, Math.min(255, g));
      woodImage.data[i * 4 + 2] = Math.max(0, Math.min(255, b));
      woodImage.data[i * 4 + 3] = 255;
      woodHeight[i] = seam ? 0.08 : 0.62 + grain * 0.35;
      woodRough[i] = seam ? 0.9 : 0.66 + grain * 0.35;
    }
  }
  woodCtx.putImageData(woodImage, 0, 0);
  const wood = {
    map: makeTexture(woodCanvas, true),
    normalMap: normalTexture(woodHeight, woodSize, 2.4),
    roughnessMap: grayTexture(woodRough, woodSize, anisotropy),
  };
  const repeat = [2.2, 1.35];
  wood.map.repeat.set(...repeat);
  wood.normalMap.repeat.set(...repeat);
  wood.roughnessMap.repeat.set(...repeat);

  // ── Lime plaster ──────────────────────────────────────────────
  const plasterSize = 512;
  const plasterCanvas = document.createElement('canvas');
  plasterCanvas.width = plasterCanvas.height = plasterSize;
  const plasterCtx = plasterCanvas.getContext('2d');
  const plasterImage = plasterCtx.createImageData(plasterSize, plasterSize);
  const plasterHeight = new Float32Array(plasterSize * plasterSize);
  const plasterRough = new Float32Array(plasterSize * plasterSize);
  for (let y = 0; y < plasterSize; y++) {
    for (let x = 0; x < plasterSize; x++) {
      const n = Math.sin(x * 0.051 + Math.sin(y * 0.071) * 2.2) * 0.35
        + Math.sin(y * 0.033 - x * 0.019) * 0.25
        + hash2(x, y, 8) * 0.4;
      const i = y * plasterSize + x;
      const shade = 218 + n * 17;
      plasterImage.data[i * 4] = shade;
      plasterImage.data[i * 4 + 1] = shade * 0.972;
      plasterImage.data[i * 4 + 2] = shade * 0.915;
      plasterImage.data[i * 4 + 3] = 255;
      plasterHeight[i] = n * 0.5 + 0.5;
      plasterRough[i] = 0.82 + n * 0.08;
    }
  }
  plasterCtx.putImageData(plasterImage, 0, 0);
  const plaster = {
    map: makeTexture(plasterCanvas, true),
    normalMap: normalTexture(plasterHeight, plasterSize, 0.8),
    roughnessMap: grayTexture(plasterRough, plasterSize, anisotropy),
  };
  const plasterRepeat = [2.6, 2.2];
  plaster.map.repeat.set(...plasterRepeat);
  plaster.normalMap.repeat.set(...plasterRepeat);
  plaster.roughnessMap.repeat.set(...plasterRepeat);

  // ── Slate / shingle roof ──────────────────────────────────────
  const roofSize = 1024;
  const roofCanvas = document.createElement('canvas');
  roofCanvas.width = roofCanvas.height = roofSize;
  const roofCtx = roofCanvas.getContext('2d');
  const roofImage = roofCtx.createImageData(roofSize, roofSize);
  const roofHeight = new Float32Array(roofSize * roofSize);
  const roofRough = new Float32Array(roofSize * roofSize);
  const rows = 14;
  const rowHeight = roofSize / rows;
  for (let y = 0; y < roofSize; y++) {
    const row = Math.floor(y / rowHeight);
    const offset = (row % 2) * 42;
    for (let x = 0; x < roofSize; x++) {
      const sx = (x + offset) % 102;
      const sy = y % rowHeight;
      const seam = sx < 2.5 || sy < 2.0 ? 0.22 : 1.0;
      const tone = 0.68 + hash2(row, Math.floor((x + offset) / 102), 9) * 0.32;
      const grain = Math.sin(x * 0.09 + y * 0.05 + row) * 0.5 + 0.5;
      const i = y * roofSize + x;
      const shade = 48 + grain * 27;
      roofImage.data[i * 4] = shade * tone * 1.02;
      roofImage.data[i * 4 + 1] = shade * tone;
      roofImage.data[i * 4 + 2] = shade * tone * 0.96;
      roofImage.data[i * 4 + 3] = 255;
      roofHeight[i] = seam * (0.55 + grain * 0.3);
      roofRough[i] = 0.77 + grain * 0.13;
    }
  }
  roofCtx.putImageData(roofImage, 0, 0);
  const roof = {
    map: makeTexture(roofCanvas, true),
    normalMap: normalTexture(roofHeight, roofSize, 2.8),
    roughnessMap: grayTexture(roofRough, roofSize, anisotropy),
  };
  roof.map.repeat.set(2.4, 2.0);
  roof.normalMap.repeat.set(2.4, 2.0);
  roof.roughnessMap.repeat.set(2.4, 2.0);

  // ── Snow for roofs and banks ──────────────────────────────────
  const snowSize = 512;
  const snowCanvas = document.createElement('canvas');
  snowCanvas.width = snowCanvas.height = snowSize;
  const snowCtx = snowCanvas.getContext('2d');
  const snowImage = snowCtx.createImageData(snowSize, snowSize);
  const snowHeight = new Float32Array(snowSize * snowSize);
  for (let y = 0; y < snowSize; y++) {
    for (let x = 0; x < snowSize; x++) {
      const n = Math.sin(x * 0.11 + Math.sin(y * 0.043) * 3.0) * 0.35
        + Math.sin(y * 0.19 - x * 0.031) * 0.2
        + hash2(x, y, 23) * 0.45;
      const i = y * snowSize + x;
      snowImage.data[i * 4] = 235 + n * 18;
      snowImage.data[i * 4 + 1] = 241 + n * 13;
      snowImage.data[i * 4 + 2] = 250;
      snowImage.data[i * 4 + 3] = 255;
      snowHeight[i] = n;
    }
  }
  snowCtx.putImageData(snowImage, 0, 0);
  const snow = {
    map: makeTexture(snowCanvas, true),
    normalMap: normalTexture(snowHeight, snowSize, 2.2),
  };
  snow.map.repeat.set(2.0, 2.0);
  snow.normalMap.repeat.set(2.0, 2.0);

  // ── Stone foundations and church ──────────────────────────────
  const stoneSize = 512;
  const stoneCanvas = document.createElement('canvas');
  stoneCanvas.width = stoneCanvas.height = stoneSize;
  const stoneCtx = stoneCanvas.getContext('2d');
  const stoneImage = stoneCtx.createImageData(stoneSize, stoneSize);
  const stoneHeight = new Float32Array(stoneSize * stoneSize);
  for (let y = 0; y < stoneSize; y++) {
    const row = Math.floor(y / 58);
    const offset = (row % 2) * 34;
    for (let x = 0; x < stoneSize; x++) {
      const bx = Math.floor((x + offset) / 78);
      const sx = (x + offset) % 78;
      const sy = y % 58;
      const seam = sx < 3 || sy < 3;
      const tone = 0.64 + hash2(row, bx, 31) * 0.36;
      const n = hash2(x, y, 17);
      const i = y * stoneSize + x;
      const v = (72 + n * 70) * tone;
      stoneImage.data[i * 4] = v * 1.02;
      stoneImage.data[i * 4 + 1] = v * 0.98;
      stoneImage.data[i * 4 + 2] = v * 0.92;
      stoneImage.data[i * 4 + 3] = 255;
      stoneHeight[i] = seam ? 0.15 : 0.55 + n * 0.35;
    }
  }
  stoneCtx.putImageData(stoneImage, 0, 0);
  const stone = {
    map: makeTexture(stoneCanvas, true),
    normalMap: normalTexture(stoneHeight, stoneSize, 2.0),
  };
  stone.map.repeat.set(1.6, 1.2);
  stone.normalMap.repeat.set(1.6, 1.2);

  // ── Ploughed snow road ────────────────────────────────────────
  const roadSize = 512;
  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = roadCanvas.height = roadSize;
  const roadCtx = roadCanvas.getContext('2d');
  const roadImage = roadCtx.createImageData(roadSize, roadSize);
  const roadHeight = new Float32Array(roadSize * roadSize);
  const roadRough = new Float32Array(roadSize * roadSize);
  for (let y = 0; y < roadSize; y++) {
    for (let x = 0; x < roadSize; x++) {
      const u = x / roadSize;
      const track = Math.exp(-((u - 0.32) ** 2) / 0.0022) + Math.exp(-((u - 0.68) ** 2) / 0.0022);
      const center = Math.exp(-((u - 0.5) ** 2) / 0.01);
      const n = hash2(x, y, 44);
      const edge = Math.min(u, 1 - u);
      const i = y * roadSize + x;
      const base = 215 + n * 22;
      const dark = track * 70 + center * 12;
      roadImage.data[i * 4] = base - dark;
      roadImage.data[i * 4 + 1] = base - dark * 0.95;
      roadImage.data[i * 4 + 2] = base - dark * 0.85;
      roadImage.data[i * 4 + 3] = 255;
      roadHeight[i] = 0.5 + n * 0.12 - track * 0.18;
      roadRough[i] = 0.7 + n * 0.16;
      if (edge < 0.025) {
        roadImage.data[i * 4] = 238;
        roadImage.data[i * 4 + 1] = 243;
        roadImage.data[i * 4 + 2] = 249;
      }
    }
  }
  roadCtx.putImageData(roadImage, 0, 0);
  const road = {
    map: makeTexture(roadCanvas, true),
    normalMap: normalTexture(roadHeight, roadSize, 1.6),
    roughnessMap: grayTexture(roadRough, roadSize, anisotropy),
  };

  return {
    wood,
    plaster,
    roof,
    snow,
    stone,
    road,
    roadSurface: buildTrackSurface({ width: 7.6, length: 13.2, sizeX: 256, sizeY: 1024, tracks: [0.25, 0.458, 0.542, 0.75], sigma: 0.022, depth: 0.08, anisotropy, seed: 3 }),
    driveway: buildTrackSurface({ width: 3.2, length: 8.8, sizeX: 128, sizeY: 512, tracks: [0.27, 0.73], sigma: 0.05, depth: 0.07, anisotropy, seed: 11, packed: 0.74, dirt: 0.6 }),
    path: buildTrackSurface({ width: 1.5, length: 6.6, sizeX: 128, sizeY: 256, tracks: [], depth: 0.05, anisotropy, seed: 19, trampled: true, packed: 0.8, dirt: 0.3 }),
    paving: buildPaving({ anisotropy }),
    corduroy: buildCorduroy({ anisotropy }),
  };
}

// ── Ground surfaces: ploughed road, driveway, footpath, groomed piste ─────────
// Each is a strip texture: u runs across the strip, v tiles along it. The albedo
// carries alpha so the strip dissolves into the snow instead of ending on a
// polygon edge.

function hash3(x, y, seed) {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

// Value noise that repeats every `period` units along y.
function stripNoise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const y0 = ((yi % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const a = hash3(xi, y0, seed);
  const b = hash3(xi + 1, y0, seed);
  const c = hash3(xi, y1, seed);
  const d = hash3(xi + 1, y1, seed);
  return a + (b - a) * sx + (c - a + (a - b - c + d) * sx) * sy;
}

function stripFbm(x, y, period, seed, octaves = 3) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += stripNoise(x * f, y * f, period * f, seed + o * 17) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

function dataTexture(data, sizeX, sizeY, { srgb = false, anisotropy = 4, repeatS = THREE.ClampToEdgeWrapping } = {}) {
  const texture = new THREE.DataTexture(data, sizeX, sizeY, THREE.RGBAFormat);
  texture.wrapS = repeatS;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function stripNormalMap(height, sizeX, sizeY, { heightScale, metresX, metresY, anisotropy, wrapS = THREE.ClampToEdgeWrapping }) {
  const data = new Uint8Array(sizeX * sizeY * 4);
  for (let y = 0; y < sizeY; y++) {
    const ym = (y - 1 + sizeY) % sizeY;
    const yp = (y + 1) % sizeY;
    for (let x = 0; x < sizeX; x++) {
      const xm = wrapS === THREE.RepeatWrapping ? (x - 1 + sizeX) % sizeX : Math.max(0, x - 1);
      const xp = wrapS === THREE.RepeatWrapping ? (x + 1) % sizeX : Math.min(sizeX - 1, x + 1);
      const dx = ((height[y * sizeX + xp] - height[y * sizeX + xm]) * heightScale) / (2 * metresX);
      const dy = ((height[yp * sizeX + x] - height[ym * sizeX + x]) * heightScale) / (2 * metresY);
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * sizeX + x) * 4;
      data[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  return dataTexture(data, sizeX, sizeY, { anisotropy, repeatS: wrapS });
}

// Value noise that repeats every `period` units along both axes.
function tileNoise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash3(x0, y0, seed);
  const b = hash3(x1, y0, seed);
  const c = hash3(x0, y1, seed);
  const d = hash3(x1, y1, seed);
  return a + (b - a) * sx + (c - a + (a - b - c + d) * sx) * sy;
}

function tileFbm(x, y, period, seed, octaves = 3) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += tileNoise(x * f, y * f, period * f, seed + o * 17) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

// Colours are multipliers on fresh snow (1 = the snowfield around it), so the
// strips take on whatever tint the terrain's own snow has, wherever they lie.
function buildTrackSurface({ width, length, sizeX, sizeY, tracks, sigma, depth, anisotropy, seed, trampled = false, packed = 0.66, dirt = 1 }) {
  const color = new Uint8Array(sizeX * sizeY * 4);
  const rough = new Uint8Array(sizeX * sizeY * 4);
  const height = new Float32Array(sizeX * sizeY);
  const treadPeriods = Math.round(length / 0.22);
  const footprints = [];
  if (trampled) {
    for (let i = 0; i < 34; i++) {
      footprints.push({ u: 0.5 + (i % 2 ? 0.11 : -0.11) + (hash3(i, 1, seed) - 0.5) * 0.1, v: hash3(i, 2, seed), yaw: (hash3(i, 3, seed) - 0.5) * 0.5 });
    }
  }
  for (let y = 0; y < sizeY; y++) {
    const v = y / sizeY;
    for (let x = 0; x < sizeX; x++) {
      const u = x / sizeX;
      const edge = Math.min(u, 1 - u);
      const broad = stripFbm(u * 5, v * 10, 10, seed, 3);
      const grain = stripFbm(u * 34, v * 68, 68, seed + 5, 2);
      const edgeNoise = stripFbm(u * 4, v * 8, 8, seed + 9, 3);
      const band = smooth(0.44, 0.16, Math.abs(u - 0.5));

      // Packed snow, greyer where the traffic runs, with a film of road dirt and
      // the plough ridge down the middle.
      let snow = packed + (broad - 0.5) * 0.1 + (grain - 0.5) * 0.06 - band * (trampled ? 0.07 : 0.06);
      const ridge = trampled ? 0 : Math.exp(-(((u - 0.5) / 0.03) ** 2));
      snow += ridge * 0.05;
      const film = dirt * band * (0.35 + 0.65 * stripFbm(u * 7, v * 14, 14, seed + 23, 3));
      let r = snow * (1 - 0.02 * film);
      let g = snow * (1 - 0.045 * film);
      let b = snow * (1 - 0.09 * film);
      let h = 0.6 + (broad - 0.5) * 0.16 + (grain - 0.5) * 0.1 + ridge * 0.3;
      let roughness = 0.9 - band * 0.08;

      // Slush: wet, grey-blue patches in the travelled band.
      const slush = smooth(0.5, 0.74, stripFbm(u * 9, v * 18, 18, seed + 77, 3)) * band * (trampled ? 0.5 : 1);
      r += (0.5 - r) * slush * 0.6;
      g += (0.54 - g) * slush * 0.6;
      b += (0.6 - b) * slush * 0.6;
      roughness += (0.52 - roughness) * slush * 0.7;

      // Wheel paths: wet asphalt and ice showing through, with tread chevrons.
      for (let t = 0; t < tracks.length; t++) {
        const centre = tracks[t] + (stripNoise(t * 1.7, v * 7 + t * 5.3, 7, seed + 40 + t) - 0.5) * 0.016;
        const d = (u - centre) / sigma;
        const presence = 0.62 + 0.38 * stripNoise(t * 2.9, v * 4 + t * 3.1, 4, seed + 60 + t);
        const amount = Math.exp(-d * d) * presence;
        if (amount < 0.004) continue;
        const tread = 0.5 + 0.5 * Math.sin((v * treadPeriods + Math.abs(u - centre) * (width / 0.045)) * Math.PI * 2);
        const ice = smooth(0.42, 0.62, broad + (grain - 0.5) * 0.6);
        const tr = 0.22 + ice * 0.38;
        const tg = 0.235 + ice * 0.42;
        const tb = 0.26 + ice * 0.46;
        const mix = amount * (0.66 + 0.24 * tread);
        r += (tr - r) * mix;
        g += (tg - g) * mix;
        b += (tb - b) * mix;
        h -= amount * (0.34 + 0.1 * tread);
        roughness += (0.3 + 0.18 * tread + ice * 0.2 - roughness) * amount;
      }

      // Footprints: shallow dimples along a trampled path.
      for (const print of footprints) {
        let dv = Math.abs(v - print.v);
        dv = Math.min(dv, 1 - dv) * length;
        const du = (u - print.u) * width;
        const along = dv * Math.cos(print.yaw) + du * Math.sin(print.yaw);
        const across = du * Math.cos(print.yaw) - dv * Math.sin(print.yaw);
        const q = (along / 0.14) ** 2 + (across / 0.055) ** 2;
        if (q > 2.5) continue;
        const dent = Math.exp(-q * 1.4);
        h -= dent * 0.3;
        r -= dent * 0.05;
        g -= dent * 0.045;
        b -= dent * 0.035;
      }

      // Fresh snow creeps in from both edges and the strip dissolves there.
      const fresh = smooth(0.17, 0.03, edge);
      r += (1 - r) * fresh * 0.85;
      g += (1 - g) * fresh * 0.85;
      b += (1 - b) * fresh * 0.85;
      const alpha = smooth(0.0, 0.1, edge + (edgeNoise - 0.5) * 0.1);

      const i = (y * sizeX + x) * 4;
      color[i] = Math.round(Math.max(0, Math.min(1, r)) * 255);
      color[i + 1] = Math.round(Math.max(0, Math.min(1, g)) * 255);
      color[i + 2] = Math.round(Math.max(0, Math.min(1, b)) * 255);
      color[i + 3] = Math.round(alpha * 255);
      rough[i] = 255;
      rough[i + 1] = Math.round(Math.max(0.05, Math.min(1, roughness)) * 255);
      rough[i + 2] = 0;
      rough[i + 3] = 255;
      height[y * sizeX + x] = h;
    }
  }
  return {
    map: dataTexture(color, sizeX, sizeY, { srgb: true, anisotropy }),
    normalMap: stripNormalMap(height, sizeX, sizeY, { heightScale: depth, metresX: width / sizeX, metresY: length / sizeY, anisotropy }),
    roughnessMap: dataTexture(rough, sizeX, sizeY, { anisotropy }),
  };
}

// Wet flagstones for the market square: absolute albedo, alpha = how much stone
// shows through the trodden snow lying across it.
function buildPaving({ anisotropy }) {
  const size = 512;
  const tile = 6.4;
  const rows = 16;
  const rowHeight = size / rows;
  const color = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const layouts = [];
  for (let row = 0; row < rows; row++) {
    const count = 6 + Math.floor(hash3(row, 5, 61) * 4);
    const shift = hash3(row, 9, 61);
    const cuts = [];
    for (let i = 0; i < count; i++) {
      const cut = (i + shift + (hash3(row, i, 67) - 0.5) * 0.35) / count;
      cuts.push(((cut % 1) + 1) % 1);
    }
    cuts.sort((a, b) => a - b);
    layouts.push(cuts);
  }
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const row = Math.floor(y / rowHeight);
    const sy = (y - row * rowHeight) / size * tile;
    const rowMetres = (rowHeight / size) * tile;
    const cuts = layouts[row];
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let k = cuts.length - 1;
      for (let i = 0; i < cuts.length; i++) {
        if (u < cuts[i]) { k = i - 1; break; }
      }
      if (k < 0) k = cuts.length - 1;
      const toLeft = (((u - cuts[k]) % 1) + 1) % 1 * tile;
      const toRight = (((cuts[(k + 1) % cuts.length] - u) % 1) + 1) % 1 * tile;
      const joint = Math.min(toLeft, toRight, sy, rowMetres - sy);
      const stone = row * 31 + k;
      const tone = 0.78 + hash3(stone, 3, 71) * 0.44;
      const warm = (hash3(stone, 7, 73) - 0.5) * 0.05;
      const grain = tileFbm(u * 48, v * 48, 48, 79, 2);
      const broad = tileFbm(u * 5, v * 5, 5, 83, 3);
      const drift = tileFbm(u * 3, v * 3, 3, 89, 3);
      const bevel = smooth(0.02, 0.07, joint);
      const packed = 0.37 + grain * 0.1;
      let r = packed * tone + warm;
      let g = packed * tone;
      let b = packed * tone - warm;
      let roughness = 0.36 + grain * 0.22;
      let h = 0.5 + bevel * 0.32 + (grain - 0.5) * 0.12;
      let alpha = 0.55 + 0.45 * bevel;
      if (joint < 0.022) {
        // Joints are dark and wet, with snow packed into the wider ones.
        const fill = smooth(0.42, 0.6, broad);
        const j = 0.2 + fill * 0.66;
        r = j * 0.97;
        g = j;
        b = j * 1.03;
        roughness = 0.5 + fill * 0.4;
        h = 0.22 + fill * 0.25;
        alpha = 1 - fill * 0.5;
      }
      // Trodden snow lying across the stones.
      const cover = smooth(0.56, 0.7, drift + (grain - 0.5) * 0.14);
      r += (0.93 - r) * cover;
      g += (0.95 - g) * cover;
      b += (0.975 - b) * cover;
      roughness += (0.9 - roughness) * cover;
      h += (0.72 - h) * cover;
      alpha *= 1 - cover;
      const i = (y * size + x) * 4;
      color[i] = Math.round(Math.max(0, Math.min(1, r)) * 255);
      color[i + 1] = Math.round(Math.max(0, Math.min(1, g)) * 255);
      color[i + 2] = Math.round(Math.max(0, Math.min(1, b)) * 255);
      color[i + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
      rough[i] = 255;
      rough[i + 1] = Math.round(Math.max(0.05, Math.min(1, roughness)) * 255);
      rough[i + 2] = 0;
      rough[i + 3] = 255;
      height[y * size + x] = h;
    }
  }
  return {
    map: dataTexture(color, size, size, { srgb: true, anisotropy, repeatS: THREE.RepeatWrapping }),
    normalMap: stripNormalMap(height, size, size, {
      heightScale: 0.03, metresX: tile / size, metresY: tile / size, anisotropy, wrapS: THREE.RepeatWrapping,
    }),
    roughnessMap: dataTexture(rough, size, size, { anisotropy, repeatS: THREE.RepeatWrapping }),
  };
}

function buildCorduroy({ anisotropy }) {
  // Groomed piste: 4.4 m passes with a faint seam between them, 0.22 m ribs inside.
  const sizeX = 512;
  const sizeY = 256;
  const color = new Uint8Array(sizeX * sizeY * 4);
  const rough = new Uint8Array(sizeX * sizeY * 4);
  const height = new Float32Array(sizeX * sizeY);
  const passes = 10;
  const ribs = 200;
  for (let y = 0; y < sizeY; y++) {
    const v = y / sizeY;
    for (let x = 0; x < sizeX; x++) {
      const u = x / sizeX;
      const edge = Math.min(u, 1 - u);
      const pass = Math.floor(u * passes);
      const passLocal = u * passes - pass;
      const seam = Math.min(passLocal, 1 - passLocal) * (sizeX / passes);
      const broad = stripFbm(u * 6, v * 6, 6, 91, 3);
      const grain = stripFbm(u * 60, v * 30, 30, 97, 2);
      const tone = 0.9 + (hash3(pass, 7, 5) - 0.5) * 0.045 + (broad - 0.5) * 0.05 + (grain - 0.5) * 0.03;
      const seamDark = smooth(1.6, 0.3, seam) * 0.05;
      const rib = Math.sin(u * ribs * Math.PI * 2);
      const shade = tone - seamDark + rib * 0.012;
      const i = (y * sizeX + x) * 4;
      color[i] = Math.round(Math.min(1, shade * 0.965) * 255);
      color[i + 1] = Math.round(Math.min(1, shade * 0.985) * 255);
      color[i + 2] = Math.round(Math.min(1, shade) * 255);
      color[i + 3] = Math.round(smooth(0.0, 0.07, edge + (broad - 0.5) * 0.04) * 255);
      rough[i] = 255;
      rough[i + 1] = Math.round((0.8 + (grain - 0.5) * 0.12) * 255);
      rough[i + 2] = 0;
      rough[i + 3] = 255;
      height[y * sizeX + x] = rib * 0.5 - seamDark * 4 + (broad - 0.5) * 0.2;
    }
  }
  return {
    map: dataTexture(color, sizeX, sizeY, { srgb: true, anisotropy }),
    normalMap: stripNormalMap(height, sizeX, sizeY, { heightScale: 0.03, metresX: 44 / sizeX, metresY: 44 / sizeY, anisotropy }),
    roughnessMap: dataTexture(rough, sizeX, sizeY, { anisotropy }),
  };
}

function smooth(a, b, v) {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
