// Records which files under assets/ the built page actually requests, so the
// distributable can ship only those.
//   node .tools/scripts/asset-manifest.mjs [url]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/lib/node_modules/playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const url = process.argv[2] || process.env.ALPINE_URL || 'http://127.0.0.1:4174/alpine.html';
const browser = await chromium.launch({
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const page = await browser.newPage({ viewport: { width: 1200, height: 750 } });
const files = new Set();
const failed = [];
page.on('request', (r) => {
  const u = new URL(r.url());
  const i = u.pathname.indexOf('/assets/');
  if (i >= 0) files.add(decodeURIComponent(u.pathname.slice(i + '/assets/'.length)));
});
page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ALPINE__ && document.body.classList.contains('has-loaded'), null, { timeout: 600000 });
// Exercise the manual-flight path as well, in case anything is fetched lazily.
await page.evaluate(() => {
  const a = window.__ALPINE__;
  a.enterPilot();
  a.step(1 / 30);
});
await page.waitForTimeout(1500);
await browser.close();

const list = [...files].sort();
const missing = list.filter((f) => !fs.existsSync(path.join(root, 'assets', f)));
const outFile = path.join(root, 'assets/runtime-manifest.json');
fs.writeFileSync(outFile, JSON.stringify({ generated: new Date().toISOString(), source: url, files: list }, null, 1) + '\n');
console.log(`manifest: ${list.length} files, ${missing.length} missing on disk, ${failed.length} HTTP errors`);
for (const f of missing) console.log('  missing', f);
for (const f of failed) console.log('  http', f);
