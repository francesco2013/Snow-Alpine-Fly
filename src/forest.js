import * as THREE from 'three';
import { Noise, clamp, smoothstep } from './noise.js';
import { SUN_DIR } from './mountains.js';
import { SKY_HAZE_LINEAR, SKY_HAZE_SUN_LINEAR } from './sky.js';
import {
  VILLAGE, LAKE, VALLEY, riverDistance, roadDistance, pisteDistance,
} from './valley-config.js';

const noise = new Noise(31337);
const noiseB = new Noise(77123);

function mulberry32(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Sprite atlas. The four Blender-rendered trees are packed into one texture so
// the whole forest is a single material: every regional chunk is one draw call.
// The tall bare trunks of the fir renders are given a skirt of drooping lower
// branches, which is what removes the picket-fence look at forest edges.
// ---------------------------------------------------------------------------
export const ATLAS_SIZE = 2048;
const ATLAS_COLUMNS = 4;
const CELL_WIDTH = ATLAS_SIZE / ATLAS_COLUMNS;
const CELL_PAD = 14;
export const TREE_CELLS = { fir_a: 0, fir_b: 1, fir_c: 2, pine_a: 3 };
const TREE_NAMES = ['fir_a', 'fir_b', 'fir_c', 'pine_a'];
const TREE_ASPECT_FALLBACK = [0.346, 0.399, 0.434, 0.55];

function analyseSprite(image) {
  const width = image.width;
  const height = image.height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(0, 0, width, height).data;
  const extent = new Int32Array(height * 2);
  const columnMass = new Int32Array(width);
  let maxWidth = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = 0; y < height; y++) {
    let x0 = -1;
    let x1 = -1;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] > 100) {
        if (x0 < 0) x0 = x;
        x1 = x;
        columnMass[x]++;
        if (data[i + 3] > 200) {
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          n++;
        }
      }
    }
    extent[y * 2] = x0;
    extent[y * 2 + 1] = x1;
    if (x1 >= 0) maxWidth = Math.max(maxWidth, x1 - x0 + 1);
  }
  // The bare trunk is the run of narrow rows at the bottom of the render.
  let bareStart = height;
  for (let y = height - 1; y >= 0; y--) {
    const x0 = extent[y * 2];
    const x1 = extent[y * 2 + 1];
    const rowWidth = x0 < 0 ? 0 : x1 - x0 + 1;
    if (rowWidth < maxWidth * 0.22) bareStart = y;
    else if (y < height * 0.8) break;
  }
  const ty = Math.min(height - 1, Math.floor(height * 0.93));
  const tx0 = extent[ty * 2];
  const tx1 = extent[ty * 2 + 1];
  // Some renders caught a sliver of a neighbouring tree at the frame edge.
  // Keep only the main run of columns.
  let cropX0 = 0;
  let cropX1 = width - 1;
  {
    let bestMass = 0;
    let start = -1;
    let gap = 0;
    const flush = (end) => {
      if (start < 0) return;
      let mass = 0;
      for (let x = start; x <= end; x++) mass += columnMass[x];
      if (mass > bestMass) {
        bestMass = mass;
        cropX0 = start;
        cropX1 = end;
      }
      start = -1;
      gap = 0;
    };
    for (let x = 0; x < width; x++) {
      if (columnMass[x] > 0) {
        if (start < 0) start = x;
        gap = 0;
      } else if (start >= 0) {
        gap++;
        if (gap >= 6) flush(x - gap);
      }
    }
    if (start >= 0) flush(width - 1 - gap);
  }
  const trunkX = (tx0 >= 0 ? (tx0 + tx1 + 1) / 2 : width / 2) - cropX0;
  return {
    image,
    width: cropX1 - cropX0 + 1,
    height,
    cropX0,
    cropBottom: 0,
    bareStart,
    trunkX,
    maxWidth,
    avg: n ? [r / n / 255, g / n / 255, b / n / 255] : [0.2, 0.25, 0.2],
  };
}

function drawSkirt(ctx, sprite) {
  const { width: W, height: H, bareStart, trunkX } = sprite;
  const bareLength = H - bareStart;
  if (bareLength < H * 0.1) return;
  const bandHeight = Math.min(H * 0.24, bareStart - H * 0.32);
  if (bandHeight < 40) return;
  // The lowest foliage tier, without the twiggy fringe and without the trunk
  // (a mirrored copy of the trunk would show up as a second stem).
  const band = document.createElement('canvas');
  band.width = W;
  band.height = Math.ceil(bandHeight * 0.72);
  const bctx = band.getContext('2d');
  bctx.drawImage(sprite.image, sprite.cropX0, bareStart - bandHeight, W, band.height, 0, 0, W, band.height);
  bctx.clearRect(trunkX - 46, 0, 92, band.height);

  // Repeat that tier down to the ground, heavily overlapped, so the bare
  // trunk disappears behind a skirt of drooping branches. A spruce is widest
  // low down, so the skirt keeps most of the crown's width.
  const step = bandHeight * 0.27;
  const tiers = Math.ceil(bareLength / step) + 1;
  for (let i = 0; i < tiers; i++) {
    const progress = i / Math.max(1, tiers - 1);
    const top = bareStart - bandHeight * 0.45 + i * step;
    // The band is only about two thirds of the crown's width, so it is scaled
    // up: the skirt is nearly as wide as the crown and the tree reads as a
    // cone that reaches the snow.
    const scale = 1.34 - 0.2 * progress;
    const dw = W * scale;
    ctx.save();
    if (i % 2 === 1) {
      ctx.translate(trunkX, 0);
      ctx.scale(-1, 1);
      ctx.translate(-trunkX, 0);
    }
    ctx.drawImage(band, trunkX - dw / 2, top, dw, band.height);
    ctx.restore();
  }
  // The lowest tiers sit in the tree's own shade.
  const shadeTop = bareStart - bandHeight * 0.45;
  const gradient = ctx.createLinearGradient(0, shadeTop, 0, H);
  gradient.addColorStop(0, 'rgba(8,14,12,0)');
  gradient.addColorStop(1, 'rgba(8,14,12,0.16)');
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = gradient;
  ctx.fillRect(0, shadeTop, W, H - shadeTop);
  ctx.globalCompositeOperation = 'source-over';
}

function buildAtlas(treeAssets) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const cells = [];
  TREE_NAMES.forEach((name, index) => {
    const image = treeAssets?.[name]?.image;
    if (!image || !image.width) {
      cells.push(null);
      return;
    }
    const sprite = analyseSprite(image);
    // The pine's long bare stem is shortened so it does not read as a lollipop
    // between the spruces; the crown is scaled back up by the same factor.
    if (name === 'pine_a') sprite.cropBottom = Math.round(sprite.height * 0.12);
    const spriteHeight = sprite.height - sprite.cropBottom;
    const scale = Math.min(
      (CELL_WIDTH - 2 * CELL_PAD) / sprite.width,
      (ATLAS_SIZE - 2 * CELL_PAD) / spriteHeight
    );
    const dw = Math.round(sprite.width * scale);
    const dh = Math.round(spriteHeight * scale);
    const dx = index * CELL_WIDTH + Math.round((CELL_WIDTH - dw) / 2);
    const dy = ATLAS_SIZE - CELL_PAD - dh;

    const work = document.createElement('canvas');
    work.width = sprite.width;
    work.height = spriteHeight;
    const wctx = work.getContext('2d');
    wctx.drawImage(image, sprite.cropX0, 0, sprite.width, spriteHeight, 0, 0, sprite.width, spriteHeight);
    // Firs carry branches to the snow; the pine keeps its bare stem.
    if (name !== 'pine_a') drawSkirt(wctx, sprite);
    ctx.drawImage(work, dx, dy, dw, dh);
    cells.push({
      u0: dx / ATLAS_SIZE,
      uw: dw / ATLAS_SIZE,
      vTop: dy / ATLAS_SIZE,
      vh: dh / ATLAS_SIZE,
      avg: sprite.avg,
      aspect: sprite.width / spriteHeight,
    });
  });

  // Bleed foliage colour into the transparent texels so mip-mapping never
  // drags black into the silhouette.
  const image = ctx.getImageData(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  const d = image.data;
  const W = ATLAS_SIZE;
  for (let y = 0; y < ATLAS_SIZE; y++) {
    const row = y * W * 4;
    let lr = -1;
    let lg = 0;
    let lb = 0;
    for (let x = 0; x < W; x++) {
      const i = row + x * 4;
      if (d[i + 3] > 8) {
        lr = d[i];
        lg = d[i + 1];
        lb = d[i + 2];
      } else if (lr >= 0) {
        d[i] = lr;
        d[i + 1] = lg;
        d[i + 2] = lb;
      }
    }
    lr = -1;
    for (let x = W - 1; x >= 0; x--) {
      const i = row + x * 4;
      if (d[i + 3] > 8) {
        lr = d[i];
        lg = d[i + 1];
        lb = d[i + 2];
      } else if (lr >= 0 && d[i] === 0 && d[i + 1] === 0 && d[i + 2] === 0) {
        d[i] = lr;
        d[i + 1] = lg;
        d[i + 2] = lb;
      }
    }
  }

  const texture = new THREE.DataTexture(new Uint8Array(d.buffer), W, ATLAS_SIZE, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.flipY = false;
  texture.needsUpdate = true;
  return { texture, cells };
}

// ---------------------------------------------------------------------------
// Lit billboard shader. Plane 0 always faces the camera; the two side planes
// give the tree volume up close and collapse into it beyond uLodDistance, so a
// distant tree costs one quad. Shading uses a cone-shaped pseudo-normal, so
// every tree has a sunlit and a shaded side, a darker core and a darker base.
// ---------------------------------------------------------------------------
const billboardVertex = /* glsl */ `
  attribute vec3 aBase;
  attribute vec4 aSize;   // width, height, atlas cell, mirrored
  attribute vec4 aShade;  // terrain sun visibility, brightness, larch, snow
  attribute float aPlane;

  uniform vec4 uCell[4];
  uniform float uLodDistance;
  uniform float uHide;
  uniform float uNearCull;

  varying vec2 vUv;
  varying vec2 vLocal;
  varying vec3 vWorldPos;
  varying vec3 vRight;
  varying vec3 vFront;
  varying vec4 vShade;
  varying vec3 vTint;
  varying float vCell;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    float cell = floor(aSize.z + 0.5);
    vec4 c = uCell[int(cell)];
    float u = aSize.w > 0.5 ? 0.5 - position.x : position.x + 0.5;
    vUv = vec2(c.x + u * c.y, c.z + (1.0 - position.y) * c.w);
    vLocal = vec2(u, position.y);
    vCell = cell;

    vec3 toCam = cameraPosition - aBase;
    toCam.y = 0.0;
    float dist = length(toCam);
    toCam /= max(dist, 0.001);
    vec3 right0 = vec3(toCam.z, 0.0, -toCam.x);

    float a = aPlane * 1.0471976;
    float ca = cos(a);
    float sa = sin(a);
    vec3 dir = right0 * ca + toCam * sa;
    vec3 nrm = toCam * ca - right0 * sa;
    if (dot(nrm, toCam) < 0.0) nrm = -nrm;
    float keep = aPlane < 0.5 ? 1.0 : 1.0 - step(uLodDistance, dist);
    dir = mix(right0, dir, keep);
    nrm = mix(toCam, nrm, keep);

    vec3 wp = aBase + dir * (position.x * aSize.x) + vec3(0.0, position.y * aSize.y, 0.0);
    if (uHide > 0.5 || dist < uNearCull) wp = aBase;

    vWorldPos = wp;
    vRight = dir;
    vFront = nrm;
    vShade = aShade;

    float r1 = hash12(aBase.xz * 0.37);
    float r2 = hash12(aBase.zx * 0.91 + 7.3);
    vec3 tint = vec3(0.94 + r1 * 0.14, 0.96 + r2 * 0.1, 0.92 + r1 * 0.12);
    tint = mix(tint, vec3(1.2, 1.03, 0.76), aShade.z);
    vTint = tint * aShade.y;

    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }
`;

const billboardFragment = /* glsl */ `
  precision highp float;

  uniform sampler2D uAtlas;
  uniform vec4 uCell[4];
  uniform vec3 uCellAvg[4];
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyLight;
  uniform vec3 uGroundLight;
  uniform vec3 uFogColor;
  uniform vec3 uFogSunColor;
  uniform float uSunIntensity;
  uniform float uAmbientIntensity;
  uniform float uFogDensity;
  uniform vec3 uCanopyAlbedo;
  uniform vec2 uFarFade;
  uniform float uCutoff;

  varying vec2 vUv;
  varying vec2 vLocal;
  varying vec3 vWorldPos;
  varying vec3 vRight;
  varying vec3 vFront;
  varying vec4 vShade;
  varying vec3 vTint;
  varying float vCell;

  void main() {
    float cell = floor(vCell + 0.5);
    vec4 c = uCell[int(cell)];

    // Keep the filtered footprint inside this tree's atlas cell.
    vec2 margin = min(fwidth(vUv), vec2(4.0 / 2048.0)) + 0.5 / 2048.0;
    vec2 uv = clamp(vUv, vec2(c.x, c.z) + margin, vec2(c.x + c.y, c.z + c.w) - margin);
    vec4 tex = texture2D(uAtlas, uv);

    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    vec3 V = toCam / max(dist, 0.001);
    vec3 L = normalize(uSunDir);

    // Coverage-preserving cutout: mip-mapped alpha thins out with distance, so
    // the threshold is relaxed until far trees are solid, stable silhouettes.
    float cover = 1.0 + smoothstep(30.0, 520.0, dist) * 3.2;
    float alpha = tex.a * cover;
    alpha *= 1.0 - smoothstep(uFarFade.y * 0.8, uFarFade.y, dist);
    if (alpha < uCutoff) discard;

    vec3 albedo = tex.rgb;
    float lum = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
    vec3 avg = uCellAvg[int(cell)];
    float flatten = smoothstep(160.0, 1000.0, dist) * 0.5;
    albedo = mix(albedo, avg, flatten);
    lum = mix(lum, dot(avg, vec3(0.2126, 0.7152, 0.0722)), flatten);
    float snow = smoothstep(0.16, 0.5, lum) * vShade.w;

    float u = vLocal.x * 2.0 - 1.0;
    float v = vLocal.y;
    float bulge = sqrt(max(1.0 - u * u, 0.0));
    vec3 n = normalize(
      vRight * (u * 0.95) + vec3(0.0, 1.0, 0.0) * (0.38 + 0.34 * v) + vFront * (0.6 * bulge)
    );

    float ndl = dot(n, L);
    float wrap = clamp(ndl * 0.6 + 0.4, 0.0, 1.0);
    float sun = wrap * wrap * 1.1;
    // Light bleeding through the thin outer twigs when looking toward the sun.
    sun += pow(max(dot(-V, L), 0.0), 3.0) * (1.0 - bulge) * 0.55;

    // The core and the foot of the tree are shadowed by the tree itself.
    float occ = mix(0.6, 1.0, smoothstep(0.0, 0.6, abs(u))) * mix(0.62, 1.0, smoothstep(0.0, 0.42, v));
    float sunVis = vShade.x;

    vec3 ambient = mix(uGroundLight, uSkyLight, 0.5 + 0.5 * n.y) * (0.42 + 0.58 * occ) * (uAmbientIntensity * 0.86);
    // The sprite render already carries some baked light, so the scene's sun
    // is applied at reduced strength: snow on a tree stays below open snow.
    vec3 color = albedo * vTint * (ambient * 0.8 + uSunColor * (uSunIntensity * 0.55 * sun * occ * sunVis));
    // Snow on the upper side of the branches picks up a little extra sky.
    color += uSkyLight * snow * (0.05 * uAmbientIntensity) * (0.4 + 0.6 * n.y);

    // Very distant trees dissolve into the canopy colour painted on the terrain.
    float far = smoothstep(uFarFade.x, uFarFade.y * 0.8, dist);
    vec3 canopyLight = mix(uGroundLight, uSkyLight, 0.7) * (uAmbientIntensity * 0.86)
      + uSunColor * (uSunIntensity * 0.28 * sunVis);
    color = mix(color, uCanopyAlbedo * canopyLight, far * 0.75);

    float fog = 1.0 - exp(-dist * uFogDensity);
    float heightHaze = exp(-max(vWorldPos.y, 0.0) / 460.0);
    fog = clamp(fog * (0.78 + heightHaze * 0.26), 0.0, 0.92);
    vec3 fogColor = mix(uFogColor, uFogSunColor, pow(max(dot(-V, L), 0.0), 5.0) * 0.45);
    color = mix(color, fogColor, fog);

    gl_FragColor = vec4(color, 1.0);
  }
`;

function makeBillboardUniforms(terrain, atlas) {
  const tu = terrain.material?.uniforms || {};
  const share = (name, fallback) => (tu[name] ? tu[name] : { value: fallback });
  const cellVectors = [];
  const cellAverages = [];
  for (let i = 0; i < 4; i++) {
    const cell = atlas.cells[i];
    if (cell) {
      cellVectors.push(new THREE.Vector4(cell.u0, cell.uw, cell.vTop, cell.vh));
      cellAverages.push(new THREE.Color().setRGB(cell.avg[0], cell.avg[1], cell.avg[2], THREE.SRGBColorSpace));
    } else {
      cellVectors.push(new THREE.Vector4(0, 0.25, 0, 0.8));
      cellAverages.push(new THREE.Color(0.05, 0.06, 0.05));
    }
  }
  return {
    uAtlas: { value: atlas.texture },
    uCell: { value: cellVectors },
    uCellAvg: { value: cellAverages },
    uSunDir: share('uSunDir', new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z)),
    uSunColor: share('uSunColor', new THREE.Color('#fff0d7')),
    uSkyLight: share('uSkyLight', new THREE.Color('#8cb7e0')),
    uGroundLight: share('uGroundLight', new THREE.Color('#73808a')),
    uFogColor: share('uFogColor', new THREE.Color().setRGB(...SKY_HAZE_LINEAR)),
    uFogSunColor: share('uFogSunColor', new THREE.Color().setRGB(...SKY_HAZE_SUN_LINEAR)),
    uSunIntensity: share('uSunIntensity', 2.3),
    uAmbientIntensity: share('uAmbientIntensity', 0.72),
    uFogDensity: share('uFogDensity', 0.000072),
    uCanopyAlbedo: { value: new THREE.Vector3(0.085, 0.1, 0.088) },
    uFarFade: { value: new THREE.Vector2(1500, 3300) },
    uCutoff: { value: 0.3 },
    uLodDistance: { value: 210 },
    uHide: { value: 0 },
    uNearCull: { value: 0 },
  };
}

export function makeBillboardMaterial(terrain, atlas, overrides = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...makeBillboardUniforms(terrain, atlas), ...overrides },
    vertexShader: billboardVertex,
    fragmentShader: billboardFragment,
    side: THREE.DoubleSide,
    transparent: false,
    depthWrite: true,
    fog: false,
    lights: false,
  });
}

// Shared quad geometry: three crossed planes, twelve vertices.
export function makeCrossGeometry() {
  const corners = [
    [-0.5, 0],
    [0.5, 0],
    [-0.5, 1],
    [0.5, 1],
  ];
  const positions = new Float32Array(12 * 3);
  const planes = new Float32Array(12);
  const index = [];
  for (let p = 0; p < 3; p++) {
    for (let v = 0; v < 4; v++) {
      positions[(p * 4 + v) * 3] = corners[v][0];
      positions[(p * 4 + v) * 3 + 1] = corners[v][1];
      planes[p * 4 + v] = p;
    }
    const o = p * 4;
    index.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
  }
  return {
    position: new THREE.BufferAttribute(positions, 3),
    aPlane: new THREE.BufferAttribute(planes, 1),
    index: new THREE.BufferAttribute(new Uint16Array(index), 1),
  };
}

function villageMetric(x, z) {
  const cos = Math.cos(VILLAGE.rot);
  const sin = Math.sin(VILLAGE.rot);
  const dx = (x - VILLAGE.x) * cos - (z - VILLAGE.z) * sin;
  const dz = (x - VILLAGE.x) * sin + (z - VILLAGE.z) * cos;
  return Math.sqrt((dx / VILLAGE.rx) ** 2 + (dz / VILLAGE.rz) ** 2);
}

function lakeMetric(x, z) {
  const cos = Math.cos(LAKE.rot);
  const sin = Math.sin(LAKE.rot);
  const dx = (x - LAKE.x) * cos - (z - LAKE.z) * sin;
  const dz = (x - LAKE.x) * sin + (z - LAKE.z) * cos;
  return Math.sqrt((dx / LAKE.rx) ** 2 + (dz / LAKE.rz) ** 2);
}

const CHUTE_RING = 34;
const CHUTE_DIRS = [];
for (let i = 0; i < 6; i++) {
  const angle = (i / 6) * Math.PI * 2 + 0.4;
  CHUTE_DIRS.push([Math.cos(angle) * CHUTE_RING, Math.sin(angle) * CHUTE_RING]);
}

const TARGET_TREES = 190000;
const COARSE = 26;
const CHUNK = 840;

// Terrain shadow at a point, so trees standing in mountain shade stay dark.
export function makeSunSampler(terrain) {
  const sunArray = terrain.sunVisibility;
  const n = sunArray && sunArray.length ? Math.round(Math.sqrt(sunArray.length)) : 0;
  const size = terrain.size || 6200;
  const centerZ = terrain.centerZ ?? -200;
  const minX = -size * 0.5;
  const minZ = centerZ - size * 0.5;
  const step = n ? size / (n - 1) : 1;
  return (x, z) => {
    if (!n) return 1;
    const ix = clamp(Math.round((x - minX) / step), 0, n - 1);
    const iz = clamp(Math.round((z - minZ) / step), 0, n - 1);
    return sunArray[iz * n + ix];
  };
}

export function createForest(terrain, { quality = 1, village = null, treeAssets = null } = {}) {
  const group = new THREE.Group();
  group.name = 'Valley forest';
  const sample = terrain.sampleHeight;
  const random = mulberry32(982451);
  const mobileScale = window.innerWidth < 760 ? 0.42 : 1;
  const countScale = clamp(quality, 0.35, 1.2) * mobileScale;
  const size = terrain.size || 6200;
  const centerZ = terrain.centerZ ?? -200;
  const minX = -size * 0.5;
  const minZ = centerZ - size * 0.5;
  const treeLine = VALLEY.treeLine;

  const atlas = buildAtlas(treeAssets || {});
  const hasAtlas = atlas.cells.some(Boolean);
  const aspectFor = (cell) => atlas.cells[cell]?.aspect || TREE_ASPECT_FALLBACK[cell];

  const sunAt = makeSunSampler(terrain);

  const counts = {
    spruce: 0,
    larch: 0,
    hero: 0,
    krummholz: 0,
    ornamental: 0,
    fringe: 0,
    villageTrees: 0,
    valleyWoodland: 0,
    total: 0,
    shadePoints: [],
  };

  // Per-tree records, written straight into the instance buffers later.
  const T = {
    x: [], y: [], z: [], w: [], h: [], cell: [], flip: [], sun: [], bright: [], larch: [], snow: [],
  };
  const cellSize = 3.6;
  const occupied = new Set();
  const occupy = (x, z) => {
    const key = (Math.floor(x / cellSize) + 4096) * 8192 + Math.floor(z / cellSize) + 4096;
    if (occupied.has(key)) return false;
    occupied.add(key);
    return true;
  };

  const siteInfo = { d: 0, h: 0, ny: 1, conc: 0, edge: treeLine };

  // Everything a tree needs to know about a spot. d is the stand density in
  // [0, 1]; the hard rules (settlement, water, roads, piste, steep rock) return 0.
  const site = (x, z, skipRoads, skipPiste, single) => {
    siteInfo.d = 0;
    siteInfo.conc = 0;
    siteInfo.edge = treeLine;
    const h = sample(x, z);
    siteInfo.h = h;
    if (h < 40) return siteInfo;
    const vm = villageMetric(x, z);
    if (vm < 0.9) return siteInfo;
    if (x > 30 && x < 470 && z > 420 && z < 770) return siteInfo;
    if (lakeMetric(x, z) < 1.08) return siteInfo;
    if (riverDistance(x, z) < 34) return siteInfo;
    if (!skipRoads && roadDistance(x, z) < 10) return siteInfo;
    if (!skipPiste && pisteDistance(x, z) < 44) return siteInfo;
    if (Math.hypot(x - 420, z - 340) < 32 || Math.hypot(x - 250, z - 850) < 34) return siteInfo;

    // No trees on rock faces: nothing steeper than about 42 degrees.
    const dhdx = (sample(x + 9, z) - sample(x - 9, z)) / 18;
    const dhdz = (sample(x, z + 9) - sample(x, z - 9)) / 18;
    const ny = 1 / Math.hypot(dhdx, 1, dhdz);
    siteInfo.ny = ny;
    if (ny < 0.7) return siteInfo;

    // A ragged tree line, with stunted krummholz in patches above it.
    const edge = treeLine + (noiseB.fbm(x * 0.0061 + 2.3, z * 0.0061 - 5.1, 3) - 0.5) * 120;
    if (h > edge + 150) return siteInfo;
    siteInfo.edge = edge;
    if (single) {
      siteInfo.d = h <= edge ? 1 : 0;
      return siteInfo;
    }

    let d;
    if (h <= edge) {
      d = 1 - 0.86 * smoothstep(edge - 110, edge, h);
    } else {
      const patch = noiseB.fbm(x * 0.013 + 9.1, z * 0.013 + 3.7, 2);
      d = smoothstep(0.55, 0.68, patch) * 0.4 * (1 - smoothstep(edge + 50, edge + 150, h));
    }
    // Stands and clearings.
    const stand = noise.fbm(x * 0.0038 + 3.1, z * 0.0038 - 1.7, 3);
    d *= smoothstep(0.2, 0.33, stand);
    // The valley floor stays open meadow, but the forest edge wanders in and
    // out instead of following one contour.
    const edgeWander = (noise.fbm(x * 0.011 + 13.7, z * 0.011 + 2.9, 3) - 0.5) * 90;
    d *= smoothstep(52, 82, h + edgeWander);
    // A soft fringe around the village.
    d *= smoothstep(0.9, 1.22, vm);
    // Trees grow in clumps, which breaks up the even spacing of the grid.
    d = Math.min(1, d * (0.55 + 0.95 * noiseB.fbm(x * 0.031 + 1.7, z * 0.031 - 6.3, 2)));
    // Steep ground carries fewer trees.
    d *= smoothstep(0.7, 0.8, ny);
    // Gullies and avalanche chutes: hollows are bare.
    let ring = 0;
    for (let k = 0; k < 6; k++) ring += sample(x + CHUTE_DIRS[k][0], z + CHUTE_DIRS[k][1]);
    const conc = (ring / 6 - h) / CHUTE_RING;
    siteInfo.conc = conc;
    d *= 1 - smoothstep(0.07, 0.14, conc);
    siteInfo.d = d;
    return siteInfo;
  };

  const addTree = (kind, x, z, s, scaleFactor = 1) => {
    let scale = (1.0 + random() * 0.85) * scaleFactor;
    const above = s.h > s.edge;
    if (above) scale *= 0.34 + random() * 0.2;
    else scale *= 1 - 0.38 * smoothstep(s.edge - 110, s.edge, s.h);
    const baseHeight = kind === 'hero' ? 19.9 : kind === 'larch' ? 14.5 : 15.5;
    const height = scale * baseHeight;

    let cell;
    let larch = 0;
    let snow = 1;
    if (kind === 'hero') {
      cell = TREE_CELLS.pine_a;
    } else if (kind === 'krummholz') {
      cell = TREE_CELLS.fir_c;
    } else if (kind === 'larch') {
      cell = TREE_CELLS.fir_b;
      larch = 1;
      snow = 0.55;
    } else {
      const nearLine = smoothstep(s.edge - 170, s.edge, s.h);
      const roll = random();
      cell = roll < 0.44 - 0.2 * nearLine ? TREE_CELLS.fir_a
        : roll < 0.84 - 0.42 * nearLine ? TREE_CELLS.fir_b
          : TREE_CELLS.fir_c;
    }
    const width = height * aspectFor(cell) * (0.9 + random() * 0.28);
    const slope = Math.sqrt(Math.max(0, 1 - s.ny * s.ny)) / Math.max(s.ny, 0.2);
    const sink = Math.min(3.2, 0.35 + 0.42 * (width * 0.5) * slope);
    const y = s.h - sink;

    T.x.push(x);
    T.y.push(y);
    T.z.push(z);
    T.w.push(width);
    T.h.push(height);
    T.cell.push(cell);
    T.flip.push(random() < 0.5 ? 1 : 0);
    T.sun.push(sunAt(x, z));
    T.bright.push(0.84 + random() * 0.3);
    T.larch.push(larch);
    T.snow.push(snow);

    const radius = width * 0.36;
    counts.shadePoints.push({ x, z, y: s.h, scale, kind, height, radius, sun: T.sun[T.sun.length - 1] });
    if (kind === 'hero') counts.hero++;
    else if (kind === 'larch') counts.larch++;
    else if (kind === 'krummholz') counts.krummholz++;
    else counts.spruce++;
    counts.total++;
  };

  // ---- Stands: a jittered grid whose spacing is solved for the tree budget ----
  const nx = Math.ceil(size / COARSE);
  const nz = Math.ceil(size / COARSE);
  const coarseDensity = new Float32Array(nx * nz);
  const coarseFlags = new Uint8Array(nx * nz);
  let densitySum = 0;
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const cx = minX + (ix + 0.5) * COARSE;
      const cz = minZ + (iz + 0.5) * COARSE;
      const h = sample(cx, cz);
      if (h < 40 || h > treeLine + 160) continue;
      const s = site(cx, cz, true, true, false);
      if (s.d <= 0.01) continue;
      const i = iz * nx + ix;
      coarseDensity[i] = s.d;
      densitySum += s.d;
      let flags = 0;
      if (roadDistance(cx, cz) < COARSE * 0.71 + 11) flags |= 1;
      if (pisteDistance(cx, cz) < COARSE * 0.71 + 45) flags |= 2;
      coarseFlags[i] = flags;
    }
  }
  const target = Math.round(TARGET_TREES * countScale);
  const fine = clamp(Math.round(Math.sqrt(target / Math.max(densitySum, 1))), 1, 12);
  const step = COARSE / fine;

  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const i = iz * nx + ix;
      if (coarseDensity[i] <= 0) continue;
      const flags = coarseFlags[i];
      for (let fz = 0; fz < fine; fz++) {
        for (let fx = 0; fx < fine; fx++) {
          const x = minX + ix * COARSE + (fx + random()) * step;
          const z = minZ + iz * COARSE + (fz + random()) * step;
          const s = site(x, z, !(flags & 1), !(flags & 2), false);
          if (s.d <= 0) continue;
          if (random() > s.d) {
            // The thin edge of a stand is filled with young growth, which is
            // what hides the trunks of the trees behind it.
            if (s.d > 0.03 && random() < 0.55 && occupy(x, z)) {
              addTree('spruce', x, z, s, 0.34 + random() * 0.26);
            }
            continue;
          }
          if (!occupy(x, z)) continue;
          const roll = random();
          if (s.h > s.edge) {
            addTree('krummholz', x, z, s);
            continue;
          }
          const nearLine = smoothstep(s.edge - 170, s.edge, s.h);
          const larchP = 0.09 + 0.24 * nearLine;
          const heroP = 0.012 + 0.03 * smoothstep(-0.01, -0.06, s.conc);
          if (roll < larchP) addTree('larch', x, z, s);
          else if (roll < larchP + heroP) addTree('hero', x, z, s);
          else addTree('spruce', x, z, s);
        }
      }
    }
  }

  // ---- Individual trees: lake shore, village outskirts, gardens, meadows ----
  let ornamental = 0;
  for (let attempt = 0; attempt < 16000 && ornamental < 760; attempt++) {
    const angle = random() * Math.PI * 2;
    const aroundVillage = random() < 0.5;
    const cx = aroundVillage ? VILLAGE.x : LAKE.x;
    const cz = aroundVillage ? VILLAGE.z : LAKE.z;
    const radius = aroundVillage ? 320 + random() * 150 : 300 + random() * 120;
    const x = cx + Math.cos(angle) * radius;
    const z = cz + Math.sin(angle) * radius;
    const s = site(x, z, false, false, true);
    if (s.d <= 0 || !occupy(x, z)) continue;
    addTree(random() < 0.3 ? 'larch' : random() < 0.82 ? 'spruce' : 'hero', x, z, s);
    ornamental++;
  }
  counts.ornamental = ornamental;

  let fringe = 0;
  for (let attempt = 0; attempt < 18000 && fringe < 900; attempt++) {
    const angle = random() * Math.PI * 2;
    const scaleR = 0.94 + Math.sqrt(random()) * 0.55;
    const x = VILLAGE.x + Math.cos(angle) * VILLAGE.rx * scaleR;
    const z = VILLAGE.z + Math.sin(angle) * VILLAGE.rz * scaleR;
    if (villageMetric(x, z) < 0.92) continue;
    const s = site(x, z, false, false, true);
    if (s.d <= 0 || !occupy(x, z)) continue;
    const roll = random();
    addTree(roll < 0.22 ? 'larch' : roll < 0.32 ? 'hero' : 'spruce', x, z, s);
    fringe++;
  }
  counts.fringe = fringe;

  let villageTrees = 0;
  if (village && village.placements) {
    const houses = village.placements;
    const clearOfHouses = (x, z, min) => {
      for (const h of houses) {
        if ((h.x - x) ** 2 + (h.z - z) ** 2 < min * min) return false;
      }
      return true;
    };
    for (const house of houses) {
      if (random() > 0.3) continue;
      for (let attempt = 0; attempt < 8; attempt++) {
        const angle = random() * Math.PI * 2;
        const radius = 12 + random() * 8;
        const x = house.x + Math.cos(angle) * radius;
        const z = house.z + Math.sin(angle) * radius;
        const h = sample(x, z);
        if (h < 41 || h > 150) continue;
        if (roadDistance(x, z) < 10.5) continue;
        if (riverDistance(x, z) < 25) continue;
        if (lakeMetric(x, z) < 1.06) continue;
        if (!clearOfHouses(x, z, 7.6)) continue;
        if (!occupy(x, z)) continue;
        const np = { h, ny: 1 / Math.hypot(
          (sample(x + 9, z) - sample(x - 9, z)) / 18, 1, (sample(x, z + 9) - sample(x, z - 9)) / 18
        ), conc: 0, edge: treeLine };
        if (np.ny < 0.86) continue;
        addTree(random() < 0.45 ? 'larch' : random() < 0.75 ? 'spruce' : 'hero', x, z, np, 0.62);
        villageTrees++;
        break;
      }
    }
  }
  counts.villageTrees = villageTrees;

  // Meadow woodland: tight clusters rather than an even scatter.
  let valleyWoodland = 0;
  for (let attempt = 0; attempt < 40000 && valleyWoodland < 1500; attempt++) {
    const x = -430 + random() * 1040;
    const z = 250 + random() * 1100;
    const h = sample(x, z);
    if (h < 31 || h > 180) continue;
    if (villageMetric(x, z) < 1.02) continue;
    if (lakeMetric(x, z) < 1.08) continue;
    if (riverDistance(x, z) < 30) continue;
    if (roadDistance(x, z) < 14) continue;
    if (pisteDistance(x, z) < 42) continue;
    const ny = 1 / Math.hypot(
      (sample(x + 9, z) - sample(x - 9, z)) / 18, 1, (sample(x, z + 9) - sample(x, z - 9)) / 18
    );
    if (ny < 0.8) continue;
    const cluster = noise.fbm(x * 0.011 + 4.0, z * 0.011 - 2.0, 3);
    if (cluster < 0.5) continue;
    if (!occupy(x, z)) continue;
    const s = { h, ny, conc: 0, edge: treeLine };
    addTree(random() < 0.5 ? 'larch' : random() < 0.8 ? 'spruce' : 'hero', x, z, s, 0.88);
    valleyWoodland++;
  }
  counts.valleyWoodland = valleyWoodland;

  // ---- Chunked instanced meshes, so the camera culls whole regions ----
  const meshes = [];
  const material = hasAtlas ? makeBillboardMaterial(terrain, atlas) : null;
  if (!material) {
    return { group, meshes, counts, billboard: null, material: null, atlas };
  }
  const cross = makeCrossGeometry();
  const chunkMap = new Map();
  for (let i = 0; i < T.x.length; i++) {
    const key = Math.floor((T.x[i] - minX) / CHUNK) + ',' + Math.floor((T.z[i] - minZ) / CHUNK);
    let list = chunkMap.get(key);
    if (!list) chunkMap.set(key, (list = []));
    list.push(i);
  }
  let maxWidth = 0;
  for (let i = 0; i < T.w.length; i++) maxWidth = Math.max(maxWidth, T.w[i]);

  for (const list of chunkMap.values()) {
    const n = list.length;
    const base = new Float32Array(n * 3);
    const dims = new Float32Array(n * 4);
    const shade = new Float32Array(n * 4);
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let k = 0; k < n; k++) {
      const i = list[k];
      base[k * 3] = T.x[i];
      base[k * 3 + 1] = T.y[i];
      base[k * 3 + 2] = T.z[i];
      dims[k * 4] = T.w[i];
      dims[k * 4 + 1] = T.h[i];
      dims[k * 4 + 2] = T.cell[i];
      dims[k * 4 + 3] = T.flip[i];
      shade[k * 4] = T.sun[i];
      shade[k * 4 + 1] = T.bright[i];
      shade[k * 4 + 2] = T.larch[i];
      shade[k * 4 + 3] = T.snow[i];
      cx += T.x[i];
      cy += T.y[i] + T.h[i] * 0.5;
      cz += T.z[i];
    }
    cx /= n;
    cy /= n;
    cz /= n;
    let radius = 0;
    for (let k = 0; k < n; k++) {
      const i = list[k];
      radius = Math.max(
        radius,
        Math.hypot(T.x[i] - cx, T.y[i] - cy, T.z[i] - cz),
        Math.hypot(T.x[i] - cx, T.y[i] + T.h[i] - cy, T.z[i] - cz)
      );
    }

    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(cross.index);
    geometry.setAttribute('position', cross.position);
    geometry.setAttribute('aPlane', cross.aPlane);
    geometry.setAttribute('aBase', new THREE.InstancedBufferAttribute(base, 3));
    geometry.setAttribute('aSize', new THREE.InstancedBufferAttribute(dims, 4));
    geometry.setAttribute('aShade', new THREE.InstancedBufferAttribute(shade, 4));
    geometry.instanceCount = n;
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), radius + maxWidth);

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'Forest stand';
    mesh.frustumCulled = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    // Beyond the LOD distance the two side planes are dropped from the draw
    // range, so a distant stand is one camera-facing quad per tree.
    const sphere = geometry.boundingSphere;
    const lodDistance = material.uniforms.uLodDistance.value;
    const treeXZ = new Float32Array(n * 2);
    for (let k = 0; k < n; k++) {
      treeXZ[k * 2] = T.x[list[k]];
      treeXZ[k * 2 + 1] = T.z[list[k]];
    }
    mesh.onBeforeRender = (renderer, scene, camera) => {
      const distance = Math.max(0, camera.position.distanceTo(sphere.center) - sphere.radius);
      if (distance > lodDistance) {
        geometry.setDrawRange(0, 6);
        return;
      }
      let nearest = Infinity;
      for (let k = 0; k < n; k++) {
        const dx = treeXZ[k * 2] - camera.position.x;
        const dz = treeXZ[k * 2 + 1] - camera.position.z;
        const d = dx * dx + dz * dz;
        if (d < nearest) nearest = d;
      }
      geometry.setDrawRange(0, nearest > lodDistance * lodDistance ? 6 : 18);
    };
    group.add(mesh);
    meshes.push(mesh);
  }

  const billboard = hasAtlas ? { material, atlas, cross, terrain } : null;
  group.userData.billboard = billboard;

  return { group, meshes, counts, billboard, material, atlas };
}
