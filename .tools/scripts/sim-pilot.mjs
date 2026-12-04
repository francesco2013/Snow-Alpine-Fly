// Flight-dynamics harness: flies the pilot model over the real heightfield in
// Node (no GPU) and measures altitude tracking and camera/drone vibration.
//   node .tools/scripts/sim-pilot.mjs [baseline|current] [scenario ...]
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
globalThis.document = {
  createElement() {
    return {
      width: 0,
      height: 0,
      getContext() {
        return {
          createRadialGradient() { return { addColorStop() {} }; },
          fillRect() {},
        };
      },
    };
  },
};

const THREE = await import('three');
const which = process.argv[2] || 'current';
const pilotPath = which === 'baseline'
  ? path.join(root, '.tools/baseline/src/pilot.js')
  : path.join(root, 'src/pilot.js');
const terrainPath = which === 'baseline'
  ? path.join(root, '.tools/baseline/src/mountains.js')
  : path.join(root, 'src/mountains.js');
const pilotMod = await import(pathToFileURL(pilotPath).href);
const { terrainHeight, createHeightFieldSampler } = await import(pathToFileURL(terrainPath).href);

// Heightfield (cached).
const N = 577;
const SIZE = 6200;
const CENTER_Z = -200;
const cacheDir = path.join(root, '.tools/cache');
fs.mkdirSync(cacheDir, { recursive: true });
const cacheFile = path.join(cacheDir, `heights-${which}-${N}.f32`);
let heights;
if (fs.existsSync(cacheFile)) {
  heights = new Float32Array(fs.readFileSync(cacheFile).buffer.slice(0));
} else {
  const t0 = Date.now();
  heights = new Float32Array(N * N);
  for (let iz = 0; iz < N; iz++) {
    const z = CENTER_Z - SIZE / 2 + (iz * SIZE) / (N - 1);
    for (let ix = 0; ix < N; ix++) {
      const x = -SIZE / 2 + (ix * SIZE) / (N - 1);
      heights[iz * N + ix] = terrainHeight(x, z);
    }
  }
  fs.writeFileSync(cacheFile, Buffer.from(heights.buffer));
  console.log(`heightfield built in ${Date.now() - t0} ms`);
}
const sampleHeight = createHeightFieldSampler(heights, N, SIZE, CENTER_Z);

const deg = (d) => (d * Math.PI) / 180;
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const q = new THREE.Quaternion();

function stats(values) {
  if (!values.length) return { rms: 0, max: 0, p99: 0 };
  let sum = 0;
  let max = 0;
  for (const v of values) { sum += v * v; if (v > max) max = v; }
  const sorted = [...values].sort((a, b) => a - b);
  return {
    rms: +Math.sqrt(sum / values.length).toFixed(4),
    max: +max.toFixed(4),
    p99: +sorted[Math.floor(sorted.length * 0.99)].toFixed(4),
  };
}

// Each scenario: { start: {x, z, agl, yaw, pitch}, duration, setup(pilot), script(pilot, t) }
const SCENARIOS = {
  'terrain-cruise': {
    desc: 'AGL 30 m, sport, straight north up the valley into the mountains',
    start: { x: 190, z: 430, agl: 30, yaw: 0 },
    duration: 45,
    script: (p) => p.setInput({ forward: 1 }),
  },
  'terrain-low': {
    desc: 'AGL 8 m, sport, straight north',
    start: { x: 190, z: 430, agl: 8, yaw: 0 },
    duration: 45,
    script: (p) => p.setInput({ forward: 1 }),
  },
  'ridge-cross': {
    desc: 'AGL 30 m, sport, east into the valley wall',
    start: { x: 250, z: -300, agl: 30, yaw: -90 },
    duration: 30,
    script: (p) => p.setInput({ forward: 1 }),
  },
  'terrain-turbo': {
    desc: 'AGL 25 m, turbo, east into the valley wall',
    start: { x: 250, z: -300, agl: 25, yaw: -90 },
    duration: 20,
    setup: (p) => p.setFlightMode('turbo'),
    script: (p) => p.setInput({ forward: 1 }),
  },
  'alt-hold': {
    desc: 'ALT HOLD at 120 m, sport, east into the valley wall',
    start: { x: 250, z: -300, agl: 120, yaw: -90 },
    duration: 30,
    setup: (p) => p.toggleAltitudeMode(),
    script: (p) => p.setInput({ forward: 1 }),
  },
  'steps': {
    desc: 'hover AGL 30 -> 80 -> 10 (slider jumps)',
    start: { x: 190, z: 430, agl: 30, yaw: 0 },
    duration: 18,
    script: (p, t) => {
      if (Math.abs(t - 1) < 0.009) p.setAltitudeAgl(80);
      if (Math.abs(t - 9) < 0.009) p.setAltitudeAgl(10);
    },
  },
  'wheel': {
    desc: 'six +5 m wheel notches 0.2 s apart, then four -5 m',
    start: { x: 190, z: 430, agl: 30, yaw: 0 },
    duration: 8,
    script: (p, t) => {
      for (let i = 0; i < 6; i++) if (Math.abs(t - (1 + i * 0.2)) < 0.009) p.adjustAltitude(5);
      for (let i = 0; i < 4; i++) if (Math.abs(t - (4 + i * 0.2)) < 0.009) p.adjustAltitude(-5);
    },
  },
  'land': {
    desc: 'hover AGL 60, auto-land at t=1, take off again 4 s after touchdown',
    start: { x: 190, z: 430, agl: 60, yaw: 0 },
    duration: 26,
    script: (p, t) => {
      if (Math.abs(t - 1) < 0.009) p.land();
      if (p.landing?.phase === 'landed' && !p._tookOff && p._landedAt !== undefined && t > p._landedAt + 4) {
        p._tookOff = true;
        p.land();
      }
      if (p.landing?.phase === 'landed' && p._landedAt === undefined) p._landedAt = t;
    },
  },
  'land-moving': {
    desc: 'sport forward at AGL 40, auto-land at t=2 while holding forward',
    start: { x: 190, z: 430, agl: 40, yaw: 180 },
    duration: 22,
    script: (p, t) => {
      p.setInput({ forward: 1 });
      if (Math.abs(t - 2) < 0.009) p.land();
    },
  },
  'turn': {
    desc: 'hover with alternating yaw and strafe, then forward',
    start: { x: 190, z: 430, agl: 40, yaw: 0 },
    duration: 16,
    script: (p, t) => {
      const phase = Math.floor(t / 2) % 4;
      p.setInput({
        yaw: phase === 0 ? 1 : phase === 2 ? -1 : 0,
        strafe: phase === 1 ? 1 : phase === 3 ? -1 : 0,
        forward: t > 8 ? 1 : 0,
      });
    },
  },
  'rth': {
    desc: 'fly 12 s away from home at AGL 40, then return to home',
    start: { x: 190, z: 430, agl: 40, yaw: 180 },
    duration: 60,
    script: (p, t) => {
      p.setInput({ forward: t < 12 ? 1 : 0 });
      if (Math.abs(t - 12) < 0.009) p.toggleReturnHome();
    },
  },
  'look': {
    desc: 'hover, mouse look flicks of +-40 px every 0.5 s',
    start: { x: 190, z: 430, agl: 40, yaw: 0 },
    duration: 10,
    script: (p, t) => {
      const k = Math.floor(t / 0.5);
      if (k !== p._k) { p._k = k; p.addLook(k % 2 ? 40 : -40, k % 3 ? 12 : -12); }
    },
  },
};

function run(name, scenario, { view = 'fpv', jitter = false, seed = 1 } = {}) {
  const camera = new THREE.PerspectiveCamera(55, 16 / 10, 0.5, 15000);
  const drone = { group: new THREE.Group(), update() {} };
  const pilot = new pilotMod.Pilot({ camera, terrain: { sampleHeight }, drone });
  const s = scenario.start;
  const ground = sampleHeight(s.x, s.z);
  camera.position.set(s.x, ground + s.agl, s.z);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(deg(s.pitch || -4), deg(s.yaw || 0), 0);
  camera.updateMatrixWorld(true);
  pilot.startFromCamera(camera);
  if (view === 'chase') pilot.setView('chase');
  scenario.setup?.(pilot);

  let state = seed;
  const rand = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
  let t = 0;
  let nextScript = 0;
  const rec = [];
  const touched = new Set();
  const script = scenario.script || (() => {});
  while (t < scenario.duration) {
    const dt = jitter ? 0.008 + rand() * 0.025 : 1 / 60;
    // Run scripted events that are due, in order.
    while (nextScript <= t + dt * 0.5) {
      script(pilot, nextScript);
      nextScript += 1 / 120;
    }
    t += dt;
    pilot.update(dt, t);
    euler.setFromQuaternion(camera.quaternion, 'YXZ');
    const prev = rec[rec.length - 1];
    const unwrap = (v, p) => (p === undefined ? v : p + Math.atan2(Math.sin(v - p), Math.cos(v - p)));
    rec.push({
      t,
      dt,
      x: camera.position.x, y: camera.position.y, z: camera.position.z,
      yaw: unwrap(euler.y, prev?.yaw), pitch: unwrap(euler.x, prev?.pitch), roll: unwrap(euler.z, prev?.roll),
      agl: pilot.agl,
      vy: pilot.velocity.y,
      vh: Math.hypot(pilot.velocity.x, pilot.velocity.z),
      target: pilot.targetAgl,
      state: pilot.verticalState || '',
      tr: pilot._trace ? { ...pilot._trace } : null,
      landing: pilot.landing ? pilot.landing.phase : null,
    });
    touched.add(pilot.verticalState || '');
  }

  if (process.env.TRACE === name) {
    const from = Number(process.env.TRACE_FROM || 0);
    const to = Number(process.env.TRACE_TO || scenario.duration);
    for (const r of rec) if (r.t >= from && r.t <= to && Number(process.env.TRACE_STEP || 1) > 0 && Math.round(r.t * 60) % Number(process.env.TRACE_STEP) === 0) {
      console.log(`  t=${r.t.toFixed(2)} y=${r.y.toFixed(2)} agl=${r.agl.toFixed(2)} tgt=${r.target.toFixed(1)} vy=${r.vy.toFixed(2)} vh=${r.vh.toFixed(1)} ${r.state}${r.landing ? ' ' + r.landing : ''}`);
    }
  }
  const after = rec.slice(Math.min(rec.length, 90)); // skip the first 1.5 s transient
  const acc = { lin: [], ang: [], yAcc: [], aglRate: [], vyStep: [], angStep: [], jerk: [] };
  for (let i = 2; i < after.length; i++) {
    const a = after[i - 2], b = after[i - 1], c = after[i];
    // Divided differences: exact for constant acceleration at uneven frame times.
    const d1 = b.t - a.t, d2 = c.t - b.t;
    const k = 2 / (d1 + d2);
    const dt = (d1 + d2) / 2;
    const ax = k * ((c.x - b.x) / d2 - (b.x - a.x) / d1);
    const ay = k * ((c.y - b.y) / d2 - (b.y - a.y) / d1);
    const az = k * ((c.z - b.z) / d2 - (b.z - a.z) / d1);
    acc.lin.push(Math.hypot(ax, ay, az));
    acc.yAcc.push(Math.abs(ay));
    acc.vyStep.push(Math.abs(c.vy - b.vy));
    const dy = k * ((c.yaw - b.yaw) / d2 - (b.yaw - a.yaw) / d1);
    const dp = k * ((c.pitch - b.pitch) / d2 - (b.pitch - a.pitch) / d1);
    const dr = k * ((c.roll - b.roll) / d2 - (b.roll - a.roll) / d1);
    acc.ang.push(Math.hypot(dy, dp, dr));
    acc.angStep.push(Math.hypot(c.yaw - b.yaw, c.pitch - b.pitch, c.roll - b.roll));
    acc.aglRate.push(Math.abs(c.agl - b.agl) / d2);
    if (i >= 3 && d1 > 0.015 && d2 > 0.015) {
      // Jerk from the vertical velocity (the camera is rigidly mounted in FPV).
      const d = after[i - 3];
      const ja = (c.vy - b.vy) / d2;
      const jb = (b.vy - a.vy) / d1;
      acc.jerk.push(Math.abs(ja - jb) / dt);
    }
  }
  if (process.env.SPIKES === name) {
    const scored = [];
    for (let i = 2; i < after.length; i++) {
      const a = after[i - 2], b = after[i - 1], c = after[i];
      const d1 = b.t - a.t, d2 = c.t - b.t;
      const k = 2 / (d1 + d2);
      const ay = Math.abs(k * ((c.y - b.y) / d2 - (b.y - a.y) / d1));
      const aa = Math.hypot(
        k * ((c.yaw - b.yaw) / d2 - (b.yaw - a.yaw) / d1),
        k * ((c.pitch - b.pitch) / d2 - (b.pitch - a.pitch) / d1),
        k * ((c.roll - b.roll) / d2 - (b.roll - a.roll) / d1));
      scored.push({ i, ay: process.env.SPIKE_ANG ? aa : ay });
    }
    scored.sort((x, y) => y.ay - x.ay);
    const shown = new Set();
    for (const sc of scored.slice(0, 4)) {
      if ([...shown].some((k) => Math.abs(k - sc.i) < 20)) continue;
      shown.add(sc.i);
      console.log('  spike a=' + sc.ay.toFixed(1));
      for (let k = Math.max(0, sc.i - 4); k <= Math.min(after.length - 1, sc.i + 3); k++) {
        const r = after[k];
        console.log(`    t=${r.t.toFixed(3)} y=${r.y.toFixed(2)} agl=${r.agl.toFixed(2)} tgt=${r.target.toFixed(1)} vy=${r.vy.toFixed(2)} vh=${r.vh.toFixed(1)} ${r.state}${r.landing ? ' ' + r.landing : ''}`);
      }
    }
  }
  const aglErr = after.filter((r) => r.landing === null).map((r) => Math.abs(r.agl - r.target));
  const landed = rec.find((r) => r.landing === 'landed');
  const touchdown = landed ? rec[rec.indexOf(landed) - 1] : null;
  const out = {
    scenario: name,
    view,
    dt: jitter ? '8-33 ms' : '16.7 ms',
    frames: rec.length,
    camAccel: stats(acc.lin),
    camVertAccel: stats(acc.yAcc),
    camAngAccel: stats(acc.ang),
    camJerk: stats(acc.jerk),
    vyStepPerFrame: stats(acc.vyStep),
    angStepPerFrame: stats(acc.angStep),
    aglRateMax: stats(acc.aglRate).max,
  };
  out.rthActiveAtEnd = !!pilot.rthActive;
  out.homeDistance = +pilot.rthDistance.toFixed(1);
  if (aglErr.length) out.aglErr = stats(aglErr);
  if (landed) {
    out.landedAt = +landed.t.toFixed(2);
    out.touchdownVy = +touchdown.vy.toFixed(2);
    out.touchdownVh = +touchdown.vh.toFixed(2);
    out.landedAgl = +landed.agl.toFixed(2);
  }
  return out;
}

const wanted = process.argv.slice(3);
const names = wanted.length ? wanted : Object.keys(SCENARIOS);
const rows = [];
for (const name of names) {
  const sc = SCENARIOS[name];
  if (!sc) { console.error('unknown scenario', name); continue; }
  rows.push(run(name, sc));
  if (name === 'turn' || name === 'terrain-cruise' || name === 'look') rows.push(run(name, sc, { view: 'chase' }));
  if (name === 'terrain-cruise' || name === 'steps') rows.push(run(name, sc, { jitter: true }));
}
console.log(`== ${which} (${path.relative(root, pilotPath)}) ==`);
for (const r of rows) console.log(JSON.stringify(r));
