// Loads the built page headlessly and evaluates a JS file inside it.
// usage: node .tools/scripts/probe.mjs <script.js> [url]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const url = process.argv[3] || process.env.ALPINE_URL || 'http://127.0.0.1:4174/alpine.html';
const body = fs.readFileSync(process.argv[2], 'utf8');
const browser = await chromium.launch({
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const page = await browser.newPage({ viewport: { width: 1200, height: 750 }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('response', (r) => { if (r.status() >= 400) logs.push(`[http ${r.status()}] ${r.url()}`); });
const t0 = Date.now();
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ALPINE__ && document.body.classList.contains('has-loaded'), null, { timeout: 600000 });
console.log(`loaded in ${Date.now() - t0} ms`);
const result = await page.evaluate(`(async () => { ${body} })()`);
console.log(JSON.stringify(result, null, 1));
if (logs.length) { console.log('--- console/network issues ---'); for (const l of logs) console.log(l); }
await browser.close();
