// Headless capture helper: node .tools/scripts/capture.mjs <outDir> [shot ...]
// Shots: "name:film:12.5" (cinematic time) or "name:pilot:x,y,z,yawDeg,pitchDeg[,agl]" or "name:eval:<js>"
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/lib/node_modules/playwright');

const url = process.env.ALPINE_URL || 'http://127.0.0.1:4174/alpine.html';
const outDir = process.argv[2] || '.tools/captures/tmp';
const shots = process.argv.slice(3);
const width = Number(process.env.W || 1200);
const height = Number(process.env.H || 750);
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  args: process.env.GPU === '1'
    ? ['--use-angle=vulkan', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-gpu-vsync']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-gpu-vsync'],
});
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('requestfailed', (r) => logs.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`));
const responses = [];
page.on('response', (r) => { if (r.status() >= 400) responses.push(`${r.status()} ${r.url()}`); });

const t0 = Date.now();
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ALPINE__ && document.body.classList.contains('has-loaded'), null, { timeout: 600000 });
const loadMs = Date.now() - t0;
console.log(`loaded in ${loadMs} ms`);

const info = await page.evaluate(() => {
  const a = window.__ALPINE__;
  const r = a.renderer;
  const gl = r.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'n/a',
    three: window.__THREE__ || 'n/a',
    geometries: r.info.memory.geometries,
    textures: r.info.memory.textures,
    programs: r.info.programs?.length,
    quality: a.state.quality,
  };
});
console.log(JSON.stringify(info));

for (const shot of shots) {
  const i1 = shot.indexOf(':');
  const i2 = shot.indexOf(':', i1 + 1);
  const name = shot.slice(0, i1);
  const kind = shot.slice(i1 + 1, i2);
  const arg = shot.slice(i2 + 1);
  if (kind === 'film') {
    await page.evaluate((t) => window.__ALPINE__.setTime(t), Number(arg));
  } else if (kind === 'pilot') {
    // name:pilot:x,z,agl,yawDeg,pitchDeg   (or the long form x,y,z,yawDeg,pitchDeg,agl)
    const v = arg.split(',').map(Number);
    const pose = v.length >= 6
      ? { x: v[0], y: v[1], z: v[2], yaw: v[3], pitch: v[4], agl: v[5] }
      : { x: v[0], z: v[1], agl: v[2], yaw: v[3], pitch: v[4] };
    await page.evaluate((pose) => {
      const a = window.__ALPINE__;
      a.enterPilot();
      a.pause();
      const p = a.pilot;
      const ground = a.terrain.sampleHeight(pose.x, pose.z);
      p.position.set(pose.x, pose.y ?? ground + pose.agl, pose.z);
      p.yaw = p.targetYaw = (pose.yaw * Math.PI) / 180;
      p.pitch = p.targetPitch = (pose.pitch * Math.PI) / 180;
      p.velocity.set(0, 0, 0);
      if (pose.agl) { p.targetAgl = pose.agl; p._cmd.agl = pose.agl; }
      p._refInit = false;
      a.step(1 / 60);
      a.step(1 / 60);
    }, pose);
  } else if (kind === 'eval') {
    const r = await page.evaluate(arg);
    if (r !== undefined) console.log(`${name}:`, JSON.stringify(r));
  }
  await page.waitForTimeout(Number(process.env.SETTLE || 600));
  if (kind !== 'eval' || process.env.SHOT_EVAL) {
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
    console.log('shot', name);
  }
}

const perf = await page.evaluate(async () => {
  const a = window.__ALPINE__;
  a.play();
  a.renderer.info.autoReset = false;
  a.renderer.info.reset();
  const start = performance.now();
  let frames = 0;
  await new Promise((res) => {
    function tick() {
      frames++;
      if (performance.now() - start > 4000) res();
      else requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  const elapsed = (performance.now() - start) / 1000;
  const out = {
    fps: +(frames / elapsed).toFixed(1),
    calls: Math.round(a.renderer.info.render.calls / frames),
    triangles: Math.round(a.renderer.info.render.triangles / frames),
    textures: a.renderer.info.memory.textures,
    geometries: a.renderer.info.memory.geometries,
    programs: a.renderer.info.programs?.length,
  };
  a.renderer.info.autoReset = true;
  return out;
});
console.log('perf', JSON.stringify(perf));
console.log('console issues:', logs.length);
for (const l of logs.slice(0, 40)) console.log('  ', l);
console.log('http errors:', responses.length);
for (const l of responses.slice(0, 40)) console.log('  ', l);
await browser.close();
