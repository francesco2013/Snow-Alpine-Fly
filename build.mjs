import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
// ALPINE_OUT=<dir> builds into an isolated directory (used for parallel test builds);
// runtime assets are then expected to be linked there instead of copied.
const outDir = path.resolve(root, process.env.ALPINE_OUT || 'dist');
const isolated = Boolean(process.env.ALPINE_OUT);
fs.mkdirSync(outDir, { recursive: true });

const result = await build({
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  platform: 'browser',
  write: false,
  sourcemap: false,
  legalComments: 'none',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
});

const js = result.outputFiles[0].text;

const fonts = [
  ['Cormorant Garamond', 300, 'cormorant-garamond-300.woff2'],
  ['Cormorant Garamond', 400, 'cormorant-garamond-400.woff2'],
  ['Manrope', 200, 'manrope-200.woff2'],
  ['Manrope', 300, 'manrope-300.woff2'],
  ['Manrope', 400, 'manrope-400.woff2'],
  ['Manrope', 500, 'manrope-500.woff2'],
];

const fontCss = fonts
  .map(([family, weight, file]) => {
    const data = fs.readFileSync(path.join(root, 'assets/fonts', file)).toString('base64');
    return `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${data}) format('woff2');}`;
  })
  .join('\n');

const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

html = html
  .replace(/\s*<link rel="stylesheet" href="\.\/assets\/fonts\/fonts-local\.css" \/>/, '')
  .replace(/\s*<link rel="stylesheet" href="\.\/styles\.css" \/>/, () => `\n    <style>\n${fontCss}\n${css}\n    </style>`)
  .replace(/\s*<script type="importmap">[\s\S]*?<\/script>/, '')
  .replace(/\s*<script type="module" src="\.\/src\/main\.js"><\/script>/, () => `\n    <script>\n${js}\n    </script>`);

fs.writeFileSync(path.join(outDir, 'alpine.html'), html);
const bytes = fs.statSync(path.join(outDir, 'alpine.html')).size;
console.log(`Built dist/alpine.html (${(bytes / 1024 / 1024).toFixed(2)} MB)`);

const assetDirs = [
  ['assets/basis', 'assets/basis'],
  ['assets/textures/snow', 'assets/textures/snow'],
  ['assets/textures/rock', 'assets/textures/rock'],
  ['assets/textures/road', 'assets/textures/road'],
  ['assets/textures/forest/forest_leaves_04', 'assets/textures/forest/forest_leaves_04'],
  ['assets/textures/ice/Ice002', 'assets/textures/ice/Ice002'],
  ['assets/models/props', 'assets/models/props'],
  ['assets/models/trees/sprites/trimmed', 'assets/models/trees/sprites/trimmed'],
];
const assetFiles = [
  ['assets/hdri/horn-koppe_snow_2k.hdr', 'assets/hdri/horn-koppe_snow_2k.hdr'],
  ['assets/hdri/snow_field_puresky_4k.hdr', 'assets/hdri/snow_field_puresky_4k.hdr'],
  ['assets/models/trees/pine_hero_webp.glb', 'assets/models/trees/pine_hero_webp.glb'],
  ['assets/models/buildings/winterized/church_snow_ao.glb', 'assets/models/buildings/winterized/church_snow_ao.glb'],
  ['assets/models/buildings/winterized/tevy_ski_lodge_flat.glb', 'assets/models/buildings/winterized/tevy_ski_lodge_flat.glb'],
  ['assets/models/buildings/village_kit_ao.glb', 'assets/models/buildings/village_kit_ao.glb'],
];
// Runtime assets. assets/runtime-manifest.json lists exactly what the built
// page requests (regenerate it with `node .tools/scripts/asset-manifest.mjs`
// against a running build). Without a manifest, fall back to whole folders.
const manifestPath = path.join(root, 'assets/runtime-manifest.json');
let manifest = null;
if (fs.existsSync(manifestPath)) {
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    console.warn(`Ignoring unreadable assets/runtime-manifest.json: ${error.message}`);
  }
}
if (!isolated || process.env.ALPINE_COPY_ASSETS === '1') {
  if (manifest && Array.isArray(manifest.files)) {
    const distAssets = path.join(outDir, 'assets');
    if (!isolated) fs.rmSync(distAssets, { recursive: true, force: true });
    let copied = 0;
    let total = 0;
    for (const rel of manifest.files) {
      const src = path.join(root, 'assets', rel);
      if (!fs.existsSync(src)) {
        console.warn(`Manifest entry missing on disk: assets/${rel}`);
        continue;
      }
      const dest = path.join(distAssets, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
      copied++;
      total += fs.statSync(src).size;
    }
    console.log(`Copied ${copied} runtime assets (${(total / 1024 / 1024).toFixed(1)} MB)`);
  } else {
    for (const [from, to] of assetDirs) {
      const src = path.join(root, from);
      if (!fs.existsSync(src)) continue;
      fs.cpSync(src, path.join(outDir, to), { recursive: true });
    }
    for (const [from, to] of assetFiles) {
      const src = path.join(root, from);
      if (!fs.existsSync(src)) continue;
      fs.mkdirSync(path.dirname(path.join(outDir, to)), { recursive: true });
      fs.copyFileSync(src, path.join(outDir, to));
    }
  }
}
fs.copyFileSync(path.join(root, 'server.js'), path.join(outDir, 'serve.mjs'));
