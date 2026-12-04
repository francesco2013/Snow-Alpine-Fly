// Prints brightness statistics for PNG captures.
//   node .tools/scripts/imgstats.mjs <image.png> [x0,y0,x1,y1 in 0..1]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const file = process.argv[2];
const region = (process.argv[3] || '0,0,1,1').split(',').map(Number);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const b64 = fs.readFileSync(file).toString('base64');
const stats = await page.evaluate(async ({ b64, region }) => {
  const img = new Image();
  img.src = 'data:image/png;base64,' + b64;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const x0 = Math.floor(region[0] * img.width), y0 = Math.floor(region[1] * img.height);
  const w = Math.floor((region[2] - region[0]) * img.width), h = Math.floor((region[3] - region[1]) * img.height);
  const d = ctx.getImageData(x0, y0, w, h).data;
  const hist = new Array(8).fill(0);
  let n = 0, clipped = 0, dark = 0, sum = [0, 0, 0], sat = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    hist[Math.min(7, Math.floor(l / 32))]++;
    if (r >= 250 && g >= 250 && b >= 250) clipped++;
    if (l < 12) dark++;
    sum[0] += r; sum[1] += g; sum[2] += b;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    sat += mx > 0 ? (mx - mn) / mx : 0;
    n++;
  }
  return {
    size: `${img.width}x${img.height}`,
    mean: sum.map((v) => Math.round(v / n)),
    clippedWhitePct: +(100 * clipped / n).toFixed(1),
    nearBlackPct: +(100 * dark / n).toFixed(1),
    meanSaturation: +(sat / n).toFixed(3),
    lumaHistogram: hist.map((v) => +(100 * v / n).toFixed(1)),
  };
}, { b64, region });
console.log(file, JSON.stringify(stats));
await browser.close();
