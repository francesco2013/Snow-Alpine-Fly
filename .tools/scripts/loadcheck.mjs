// Quick load check: prints console errors while the page loads.
//   node .tools/scripts/loadcheck.mjs [url] [timeoutMs]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const url = process.argv[2] || 'http://127.0.0.1:4174/alpine.html';
const timeout = Number(process.argv[3] || 180000);
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 750 } });
const t0 = Date.now();
let n = 0;
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { if (n++ < 12) console.log(`[${m.type()}] ${m.text().slice(0, 600)}`); } });
page.on('pageerror', (e) => { if (n++ < 12) console.log('[pageerror]', String(e.stack || e.message).slice(0, 900)); });
page.on('response', (r) => { if (r.status() >= 400) console.log('[http]', r.status(), r.url()); });
await page.goto(url, { waitUntil: 'load' });
try {
  await page.waitForFunction(() => window.__ALPINE__ && document.body.classList.contains('has-loaded'), null, { timeout });
  console.log('loaded in', Date.now() - t0, 'ms');
} catch (e) {
  const status = await page.evaluate(() => ({ status: document.getElementById('loaderStatus')?.textContent, pct: document.getElementById('loaderPct')?.textContent, error: document.getElementById('webgl-error')?.hidden }));
  console.log('NOT LOADED after', Date.now() - t0, 'ms', JSON.stringify(status));
}
await browser.close();
