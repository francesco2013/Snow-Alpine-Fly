// Captures README previews from the built page.
//   node .tools/scripts/capture-previews.mjs [url] [outDir]
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const url = process.argv[2] || 'http://127.0.0.1:4174/alpine.html';
const outDir = process.argv[3] || '.';
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 750 }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => logs.push(String(e.message).slice(0, 300)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ALPINE__ && document.body.classList.contains('has-loaded'), null, { timeout: 600000 });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(1500);

// Cinematic frame: the village with the peaks behind it.
await page.evaluate(() => window.__ALPINE__.setTime(17));
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(outDir, 'preview.png') });
console.log('preview.png');

// Manual flight: hovering over the south side of the market square, HUD visible.
await page.evaluate(() => {
  const a = window.__ALPINE__;
  a.enterPilot();
  a.play();
  const p = a.pilot;
  const x = 310, z = 655, agl = 32;
  const ground = a.terrain.sampleHeight(x, z);
  p.position.set(x, ground + agl, z);
  p.velocity.set(0, 0, 0);
  p.yaw = p.targetYaw = 0;
  p.pitch = p.targetPitch = -0.2;
  p.targetAgl = agl;
  p._cmd.agl = agl;
  p._refInit = false;
  a.step(1 / 60);
  a.step(1 / 60);
});
await page.waitForTimeout(4000);
await page.screenshot({ path: path.join(outDir, 'preview-pilot.png') });
console.log('preview-pilot.png');
console.log('console errors:', logs.length, logs.slice(0, 5));
await browser.close();
