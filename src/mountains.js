import { Noise, clamp, smoothstep } from './noise.js';
import { VILLAGE, LAKE, SQUARE, VILLAGE_ROADS, riverDistance, riverWaterY, pisteDistance } from './valley-config.js';

const noise = new Noise(1967);

// Clear winter daylight, high enough for crisp village shadows but still low
// enough to rake across the forested ridges.
const rawSun = { x: 0.42, y: 0.50, z: 0.64 };
const sunLength = Math.hypot(rawSun.x, rawSun.y, rawSun.z);
export const SUN_DIR = Object.freeze({
  x: rawSun.x / sunLength,
  y: rawSun.y / sunLength,
  z: rawSun.z / sunLength,
});

const PEAKS = [
  // West wall and its long, forested shoulders.
  { x: -1040, z: 240, h: 760, rx: 650, rz: 1520, rot: 0.12 },
  { x: -1360, z: -980, h: 840, rx: 630, rz: 1050, rot: -0.08 },
  { x: -720, z: 1040, h: 490, rx: 360, rz: 650, rot: 0.28 },
  { x: -1550, z: 900, h: 610, rx: 500, rz: 800, rot: 0.15 },

  // East wall and the resort ridge.
  { x: 1080, z: -110, h: 780, rx: 660, rz: 1520, rot: -0.11 },
  { x: 1380, z: -1240, h: 860, rx: 640, rz: 1050, rot: 0.08 },
  { x: 760, z: 1030, h: 520, rx: 380, rz: 680, rot: -0.24 },
  { x: 1580, z: 830, h: 640, rx: 520, rz: 820, rot: -0.12 },

  // High snowy wall closing the head of the valley. Broad bases: a 1,100 m
  // horn needs a kilometre of run to stand at a believable 40 to 45 degrees.
  { x: -260, z: -2800, h: 1190, rx: 1150, rz: 1300, rot: 0.12 },
  { x: 640, z: -2840, h: 1010, rx: 950, rz: 1080, rot: -0.18 },
  { x: -1280, z: -2700, h: 940, rx: 900, rz: 1020, rot: 0.2 },
  { x: 1680, z: -2520, h: 860, rx: 820, rz: 900, rot: -0.05 },

  // Distant outer ranges.
  { x: -2200, z: -200, h: 760, rx: 650, rz: 1300 },
  { x: 2250, z: -500, h: 780, rx: 680, rz: 1350 },
  { x: -1900, z: 1800, h: 620, rx: 600, rz: 900 },
  { x: 1950, z: 1850, h: 650, rx: 620, rz: 940 },
];

const PEAK_COUNT = PEAKS.length;
const PEAK_COS = new Float64Array(PEAK_COUNT);
const PEAK_SIN = new Float64Array(PEAK_COUNT);
for (let i = 0; i < PEAK_COUNT; i++) {
  PEAK_COS[i] = Math.cos(PEAKS[i].rot || 0);
  PEAK_SIN[i] = Math.sin(PEAKS[i].rot || 0);
}

// ---------------------------------------------------------------------------
// Peak anatomy
//
// Each massif is a pyramid, not a cone: a handful of faces meet along sharp
// arêtes that run from the summit to the foot. Faces are stored as unit
// directions in the peak's normalised (ellipse -> circle) frame together with
// a width; the widest "face distance" wins, which gives straight crest lines
// and planar faces between them. A second, cheaper harmonic series around the
// summit carves the ribs and couloirs that run down the fall line.
// ---------------------------------------------------------------------------
const HARMONICS = 13;
const RIB_C = new Float64Array(2);
const RIB_S = new Float64Array(2);
const RIB_D = new Float64Array(2);

function mulberry32(seed) {
  let a = seed | 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FACE_DIRS = [];
const FACE_INV_WIDTH = [];
const HARM_COS = [];
const HARM_SIN = [];

for (let i = 0; i < PEAK_COUNT; i++) {
  const p = PEAKS[i];
  const random = mulberry32(7919 * (i + 1) + 13);
  const major = p.h >= 700;
  const faces = major ? 4 + (random() < 0.45 ? 1 : 0) : 3;
  const phase = random() * Math.PI * 2;
  const dirs = new Float64Array(faces * 2);
  const invWidth = new Float64Array(faces);
  const evenWidth = Math.cos(Math.PI / faces);
  for (let f = 0; f < faces; f++) {
    const angle = phase + ((f + (random() - 0.5) * 0.42) / faces) * Math.PI * 2;
    dirs[f * 2] = Math.cos(angle);
    dirs[f * 2 + 1] = Math.sin(angle);
    // Wider faces reach further from the summit: irregular pyramids.
    invWidth[f] = 1 / (evenWidth * (0.9 + random() * 0.34));
  }
  // The pyramid must never stand outside the cone it replaces, or its
  // footprint would end in a step. Scale the faces so the narrowest
  // direction is exactly the cone's radius.
  let narrowest = Infinity;
  for (let a = 0; a < 720; a++) {
    const c = Math.cos(a / 720 * Math.PI * 2);
    const sn = Math.sin(a / 720 * Math.PI * 2);
    let widest = 0;
    for (let f = 0; f < faces; f++) {
      const t = (c * dirs[f * 2] + sn * dirs[f * 2 + 1]) * invWidth[f];
      if (t > widest) widest = t;
    }
    if (widest < narrowest) narrowest = widest;
  }
  for (let f = 0; f < faces; f++) invWidth[f] /= narrowest;
  FACE_DIRS.push(dirs);
  FACE_INV_WIDTH.push(invWidth);

  // cos(k*theta + phi) = T_k(c) * cos(phi) - s * U_{k-1}(c) * sin(phi)
  const hc = new Float64Array(HARMONICS);
  const hs = new Float64Array(HARMONICS);
  let norm = 0;
  for (let k = 1; k < HARMONICS; k++) {
    const amp = (0.45 + random() * 0.55) / Math.pow(k, 0.62);
    const phi = random() * Math.PI * 2;
    hc[k] = amp * Math.cos(phi);
    hs[k] = -amp * Math.sin(phi);
    norm += amp * amp;
  }
  const scale = 1 / Math.sqrt(norm * 0.5);
  for (let k = 1; k < HARMONICS; k++) {
    hc[k] *= scale;
    hs[k] *= scale;
  }
  HARM_COS.push(hc);
  HARM_SIN.push(hs);
}

const VILLAGE_COS = Math.cos(VILLAGE.rot);
const VILLAGE_SIN = Math.sin(VILLAGE.rot);
const LAKE_COS = Math.cos(LAKE.rot);
const LAKE_SIN = Math.sin(LAKE.rot);

function villageDistance(x, z) {
  const dx = (x - VILLAGE.x) * VILLAGE_COS - (z - VILLAGE.z) * VILLAGE_SIN;
  const dz = (x - VILLAGE.x) * VILLAGE_SIN + (z - VILLAGE.z) * VILLAGE_COS;
  return Math.sqrt((dx / VILLAGE.rx) ** 2 + (dz / VILLAGE.rz) ** 2);
}

function lakeDistance(x, z) {
  const dx = (x - LAKE.x) * LAKE_COS - (z - LAKE.z) * LAKE_SIN;
  const dz = (x - LAKE.x) * LAKE_SIN + (z - LAKE.z) * LAKE_COS;
  return Math.sqrt((dx / LAKE.rx) ** 2 + (dz / LAKE.rz) ** 2);
}

// Ridged multifractal with weight feedback: later octaves only roughen the
// crests, so bowls and valley sides stay smooth like glacially scoured rock.
// Every octave doubles in frequency and turns 37 degrees; the caller picks a
// base wavelength that keeps the last octave well above the grid spacing.
function ridgedMultifractal(x, y, octaves) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let weight = 1;
  for (let i = 0; i < octaves; i++) {
    let signal = 1 - Math.abs(noise.noise2(x, y) * 2 - 1);
    signal *= signal * weight;
    weight = signal * 2.1;
    if (weight > 1) weight = 1;
    sum += signal * amp;
    norm += amp;
    amp *= 0.5;
    const nx = x * 1.6 - y * 1.2;
    const ny = x * 1.2 + y * 1.6;
    x = nx + 17.3;
    y = ny - 9.1;
  }
  return sum / norm;
}

// The original massif detail, kept verbatim. Roads, the village terrace, the
// lake basin, the river and the ski piste are authored against these heights.
function legacyDetail(x, z, wx, wz, h) {
  const alt = smoothstep(60, 260, h);
  const meso = noise.ridged(x * 0.0022 + 5.0, z * 0.0022 - 3.0, 3);
  h += (meso - 0.48) * 82 * alt;
  const high = smoothstep(350, 760, h);
  const ridge = noise.ridged(x * 0.0055 + 1.6, z * 0.0055 - 7.2, 4);
  h += (ridge - 0.44) * (118 * alt + 45 * high);
  const gully = noise.ridged(x * 0.012 + 2.7, z * 0.0042 - 9.3, 3);
  h -= Math.pow(gully, 1.6) * 28 * alt;
  const fine = noise.fbm(x * 0.022 - 2.9, z * 0.022 + 6.4, 3);
  h += (fine - 0.5) * (9 + alt * 24);

  // High-alpine geology: broken arêtes, vertical rock ribs and couloirs.
  const alpine = smoothstep(250, 720, h);
  if (alpine > 0.001) {
    const crag = noise.ridged(wx * 0.0085 + 2.6, wz * 0.0085 - 5.8, 4);
    h += (crag - 0.47) * 165 * alpine;
    const ribs = noise.ridged(wx * 0.022 + 9.4, wz * 0.021 - 3.2, 4);
    h += (ribs - 0.5) * 68 * alpine;
    const couloir = noise.ridged(wx * 0.0062 - 3.1, wz * 0.0036 + 8.4, 3);
    h -= Math.pow(couloir, 2.1) * 96 * alpine;
    const shelf = Math.sin(h * 0.085 + noise.fbm(wx * 0.009, wz * 0.009, 2) * 5.0);
    h += shelf * 4.2 * alpine;
    const talus = noise.fbm(wx * 0.035 + 8.7, wz * 0.03 - 1.4, 3);
    h += (talus - 0.5) * 8 * (1 - alpine) * smoothstep(75, 250, h);
  }
  return h;
}

// Smooth sawtooth: a short steep riser followed by a long gentle tread.
// Added as a function of height it turns a uniform face into cliff bands and
// snow-holding ledges, the way bedding planes do on a real wall.
function terrace(t) {
  const f = t - Math.floor(t);
  return f < 0.3 ? smoothstep(0, 1, f / 0.3) - 0.5 : 0.5 - (f - 0.3) / 0.7;
}

// New massif detail: pyramidal peaks carry arêtes and radial ribs; a ridged
// multifractal carves the cirques between them. Nothing here is finer than
// about four grid cells, so the mesh never aliases into needles.
function massifDetail(x, z, wx, wz, h, ribs) {
  const alt = smoothstep(70, 300, h);

  // Arêtes, spurs and cirque bowls (625 m -> 78 m wavelengths).
  const arete = ridgedMultifractal(wx * 0.0016 + 2.3, wz * 0.0016 - 6.1, 4);
  h += (arete - 0.4) * 170 * alt;

  // Ribs and couloirs that run down the fall line of each peak.
  h += ribs * (0.35 + 0.65 * alt);

  // Fine relief: wind-packed snow and broken rock at 83 m and 42 m.
  const f1 = noise.noise2(x * 0.012 + 4.1, z * 0.012 - 2.7);
  const f2 = noise.noise2(x * 0.024 - 8.3, z * 0.024 + 1.9);
  h += ((f1 - 0.5) * 0.68 + (f2 - 0.5) * 0.32) * (2 + 8 * alt);

  // Tilted bedding planes leave cliff bands and ledges across the high faces.
  const alpine = smoothstep(170, 520, h);
  if (alpine > 0.001) {
    // The beds dip about 17 degrees and fold gently; some faces are clean
    // walls, others are staircases of cliff bands.
    const fold = noise.noise2(wx * 0.006, wz * 0.006);
    const banded = smoothstep(0.28, 0.72, noise.noise2(wx * 0.0037 + 9.1, wz * 0.0037 - 3.3));
    const bed = h + x * 0.3 + z * 0.16 + fold * 60;
    // Ribs and couloirs cut through the bands, so no ledge runs unbroken.
    const broken = 1 - 0.45 * Math.min(1, Math.abs(ribs) * 1.3);
    h += (terrace(bed / 85) * 18 + terrace(bed / 31 + 0.37) * 6) * alpine * (0.3 + 0.7 * banded) * broken;
  }
  return h;
}

// The village's roads follow Catmull-Rom curves through their control points
// (tension 0.4, as in village.js). They are sampled here every few metres so
// the ground can be levelled across each carriageway.
const ROAD_POINTS = [];
for (const road of VILLAGE_ROADS) {
  const n = road.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = road[Math.max(0, i - 1)];
    const p1 = road[i];
    const p2 = road[i + 1];
    const p3 = road[Math.min(n - 1, i + 2)];
    const steps = Math.max(1, Math.ceil(Math.hypot(p2.x - p1.x, p2.z - p1.z) / 3));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      const mx1 = (p2.x - p0.x) * 0.4;
      const mz1 = (p2.z - p0.z) * 0.4;
      const mx2 = (p3.x - p1.x) * 0.4;
      const mz2 = (p3.z - p1.z) * 0.4;
      ROAD_POINTS.push(
        h00 * p1.x + h10 * mx1 + h01 * p2.x + h11 * mx2,
        h00 * p1.z + h10 * mz1 + h01 * p2.z + h11 * mz2
      );
    }
  }
  const last = road[n - 1];
  ROAD_POINTS.push(last.x, last.z);
}
const nearestRoad = { d: Infinity, x: 0, z: 0 };
function findRoad(x, z) {
  let best = Infinity;
  const pts = ROAD_POINTS;
  for (let i = 0; i < pts.length - 2; i += 2) {
    const ax = pts[i];
    const az = pts[i + 1];
    const abx = pts[i + 2] - ax;
    const abz = pts[i + 3] - az;
    let t = ((x - ax) * abx + (z - az) * abz) / (abx * abx + abz * abz);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = x - (ax + abx * t);
    const dz = z - (az + abz * t);
    const d2 = dx * dx + dz * dz;
    if (d2 < best) {
      best = d2;
      nearestRoad.x = ax + abx * t;
      nearestRoad.z = az + abz * t;
    }
  }
  nearestRoad.d = Math.sqrt(best);
  return nearestRoad;
}
let squareLevel = null;

function terrainHeightCore(x, z, withVillageWorks) {
  const warpX = (noise.fbm(x * 0.00125 + 3.1, z * 0.00125 - 1.4, 3) - 0.5) * 145;
  const warpZ = (noise.fbm(x * 0.00125 - 7.2, z * 0.00125 + 4.8, 3) - 0.5) * 145;
  const wx = x + warpX;
  const wz = z + warpZ;

  // The valley floor descends gently from the northern cirque toward the lake.
  const valleySlope = 1 - smoothstep(-900, 860, z);
  const base = 32 + valleySlope * 22 + (noise.fbm(x * 0.0018 + 11.0, z * 0.0018 - 4.0, 3) - 0.5) * 18;

  let legacy = base;
  let pyramid = base;
  let ribA = -1;
  let ribB = -1;
  let ribWeightA = 0;
  let ribWeightB = 0;

  for (let i = 0; i < PEAK_COUNT; i++) {
    const p = PEAKS[i];
    const dx = wx - p.x;
    const dz = wz - p.z;
    const ux = dx * PEAK_COS[i] - dz * PEAK_SIN[i];
    const uz = dx * PEAK_SIN[i] + dz * PEAK_COS[i];
    const nx = ux / p.rx;
    const nz = uz / p.rz;
    const d2 = nx * nx + nz * nz;
    if (d2 >= 1) continue;
    const d = Math.sqrt(d2);
    const e = 1 - d;
    const cone = p.h * Math.pow(e, 1.34) * (0.96 + 0.08 * d);
    legacy += cone;

    // Pyramid: the face whose direction is closest wins the distance.
    const c = nx / d;
    const s = nz / d;
    const dirs = FACE_DIRS[i];
    const invWidth = FACE_INV_WIDTH[i];
    let star = 1;
    for (let f = 0; f < invWidth.length; f++) {
      const t = (c * dirs[f * 2] + s * dirs[f * 2 + 1]) * invWidth[f];
      if (t > star) star = t;
    }
    // star is 1 where the pyramid touches the cone and grows toward the
    // arêtes, so every face is at least as steep as the cone and the
    // footprint is continuous.
    const shaped = d * (1 + PYRAMID_DEPTH * (star - 1));
    if (shaped < 1) {
      const ep = 1 - shaped;
      // A rounded cap replaces the last few percent of the cone, so summits
      // are domes rather than needles.
      const cap = 1 - 13.2 * shaped * shaped;
      const profile = cap > ep ? cap : Math.pow(ep, 1.34);
      pyramid += p.h * PYRAMID_APEX * profile * (0.96 + 0.08 * shaped);
    }

    // Remember the two dominant peaks; only they contribute ribs.
    const weight = cone + 8;
    if (weight > ribWeightA) {
      ribB = ribA;
      ribWeightB = ribWeightA;
      ribA = i;
      ribWeightA = weight;
      RIB_C[0] = c;
      RIB_S[0] = s;
      RIB_D[0] = d;
    } else if (weight > ribWeightB) {
      ribB = i;
      ribWeightB = weight;
      RIB_C[1] = c;
      RIB_S[1] = s;
      RIB_D[1] = d;
    }
  }

  let ribSum = 0;
  let ribWeight = 0;
  for (let n = 0; n < 2; n++) {
    const i = n === 0 ? ribA : ribB;
    if (i < 0) break;
    const d = RIB_D[n];
    const c = RIB_C[n];
    const s = RIB_S[n];
    const hc = HARM_COS[i];
    const hs = HARM_SIN[i];
    let t0 = 1;
    let t1 = c;
    let u0 = 1;
    let u1 = 2 * c;
    let rib = 0;
    for (let k = 1; k < HARMONICS; k++) {
      rib += t1 * hc[k] + s * u1 * hs[k];
      const t2 = 2 * c * t1 - t0;
      t0 = t1;
      t1 = t2;
      const u2 = 2 * c * u1 - u0;
      u0 = u1;
      u1 = u2;
    }
    // Strongest mid-face, fading out at the summit and at the foot.
    const envelope = smoothstep(0.03, 0.26, d) * (1 - smoothstep(0.7, 0.98, d));
    const weight = n === 0 ? ribWeightA : ribWeightB;
    ribSum += rib * envelope * weight * PEAKS[i].h;
    ribWeight += weight;
  }

  // Everything that is authored against the old heights stays on them.
  const vd = villageDistance(x, z);
  const ld = lakeDistance(x, z);
  let protect = Math.max(1 - smoothstep(1.03, 1.24, vd), 1 - smoothstep(1.08, 1.3, ld));
  if (z > -1010 && z < 1170) protect = Math.max(protect, 1 - smoothstep(58, 128, riverDistance(x, z)));
  if (x > 330 && x < 1060 && z > -700 && z < 520) {
    protect = Math.max(protect, 1 - smoothstep(30, 82, pisteDistance(x, z)));
  }
  protect = Math.max(protect, 1 - smoothstep(54, 80, legacy));

  let h;
  if (protect >= 0.999) {
    h = legacyDetail(x, z, wx, wz, legacy);
  } else {
    const ribs = ribWeight > 0 ? (ribSum / ribWeight) * RIB_DEPTH : 0;
    h = massifDetail(x, z, wx, wz, pyramid, ribs);
    if (protect > 0.001) h += (legacyDetail(x, z, wx, wz, legacy) - h) * protect;
  }

  // Village terrace: a broad, almost level shelf for roads and houses.
  const villageMask = 1 - smoothstep(0.58, 1.03, vd);
  const villageLevel = VILLAGE.baseHeight + noise.fbm(x * 0.006 + 5.1, z * 0.006 - 2.2, 2) * 2.2;
  h = h * (1 - villageMask * 0.92) + villageLevel * (villageMask * 0.92);

  if (withVillageWorks && x > -270 && x < 530 && z > 80 && z < 970) {
    // Carriageways are level across their width: the ground within 4.5 m of
    // the centreline takes the height of the centreline, easing back into the
    // natural slope by 9 m.
    const road = findRoad(x, z);
    if (road.d < 9) {
      const k = 1 - smoothstep(4.5, 9, road.d);
      const centre = terrainHeightCore(road.x, road.z, false);
      h = h * (1 - k) + centre * k;
    }
    // The market square is a level plaza.
    const ds = Math.hypot(x - SQUARE.x, z - SQUARE.z);
    if (ds < SQUARE.r + 18) {
      if (squareLevel === null) squareLevel = terrainHeightCore(SQUARE.x, SQUARE.z, false);
      const k = 1 - smoothstep(SQUARE.r + 2, SQUARE.r + 18, ds);
      h = h * (1 - k) + squareLevel * k;
    }
  }

  // River channel. The water ribbon sits a little above this carved bed.
  if (z > -960 && z < 1120) {
    const d = riverDistance(x, z);
    const channel = 1 - smoothstep(7, 27, d);
    const bank = 1 - smoothstep(25, 58, d);
    const bed = riverWaterY(z) - 3.2;
    h = h * (1 - channel * 0.94) + bed * (channel * 0.94);
    h -= bank * 1.8;
  }

  // Lake basin.
  if (ld < 1.08) {
    const basin = 1 - smoothstep(0.42, 1.02, ld);
    const lakeBed = 12 + noise.fbm(x * 0.008 + 8.0, z * 0.008, 2) * 3.5;
    h = h * (1 - basin * 0.97) + lakeBed * (basin * 0.97);
  }

  // Keep the valley floor and lake bed intact.
  const floor = 18 + valleySlope * 12;
  if (h < floor && ld > 0.95) h = floor;
  return h;
}

export function terrainHeight(x, z) {
  return terrainHeightCore(x, z, true);
}

const PYRAMID_APEX = 1.0;
const PYRAMID_DEPTH = 0.62;
const RIB_DEPTH = 0.03;

export function createHeightFieldSampler(heights, n, size, centerZ) {
  const minX = -size * 0.5;
  const minZ = centerZ - size * 0.5;
  const step = size / (n - 1);
  const clampIndex = (v, max) => (v < 0 ? 0 : v > max ? max : v);

  return function sampleHeight(x, z) {
    const fx = clamp((x - minX) / step, 0, n - 1.000001);
    const fz = clamp((z - minZ) / step, 0, n - 1.000001);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const ix1 = clampIndex(ix + 1, n - 1);
    const iz1 = clampIndex(iz + 1, n - 1);
    const i00 = iz * n + ix;
    const i10 = iz * n + ix1;
    const i01 = iz1 * n + ix;
    const i11 = iz1 * n + ix1;
    const a = heights[i00] * (1 - tx) + heights[i10] * tx;
    const b = heights[i01] * (1 - tx) + heights[i11] * tx;
    return a * (1 - tz) + b * tz;
  };
}

export { PEAKS };
