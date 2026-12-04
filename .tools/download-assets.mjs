import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

const root = '/data/Sentinel Manager/assets';
const manifestDir = path.join(root, '_manifests');
const textureSets = {
  snow: ['snow_01','snow_02','snow_03','snow_04','snow_05','snow_floor','snow_field_aerial'],
  rock: ['dark_rock','rock_face','cliff_side','rock_face_04'],
  wood: ['weathered_plank_siding','weathered_peeling_timber','roof_planks','wood_shutter','dark_paneled_wood'],
  road: ['asphalt_snow'],
};
const outDirs = {
  snow: path.join(root, 'textures', 'snow'),
  rock: path.join(root, 'textures', 'rock'),
  wood: path.join(root, 'textures', 'wood'),
  road: path.join(root, 'textures', 'road'),
};
for (const dir of Object.values(outDirs)) await fsp.mkdir(dir, { recursive: true });
await fsp.mkdir(path.join(root, 'hdri'), { recursive: true });
await fsp.mkdir(path.join(root, 'models', 'trees'), { recursive: true });
await fsp.mkdir(path.join(root, 'models', 'buildings'), { recursive: true });
await fsp.mkdir(path.join(root, 'ambientcg'), { recursive: true });

const tasks = [];
function addTask(label, url, dest) {
  if (!url) return;
  tasks.push({ label, url, dest });
}
function mapChannel(manifest, channel, res='2k', fmt='jpg') {
  const entry = manifest[channel]?.[res]?.[fmt];
  return entry?.url || null;
}
for (const [category, ids] of Object.entries(textureSets)) {
  for (const id of ids) {
    const manifest = JSON.parse(await fsp.readFile(path.join(manifestDir, `${id}.json`), 'utf8'));
    const dir = path.join(outDirs[category], id);
    await fsp.mkdir(dir, { recursive: true });
    addTask(`${id} diffuse`, mapChannel(manifest, 'Diffuse'), path.join(dir, `${id}_diffuse_2k.jpg`));
    addTask(`${id} normal`, mapChannel(manifest, 'nor_gl'), path.join(dir, `${id}_normal_2k.jpg`));
    addTask(`${id} roughness`, mapChannel(manifest, 'Rough'), path.join(dir, `${id}_roughness_2k.jpg`));
    addTask(`${id} displacement`, mapChannel(manifest, 'Displacement'), path.join(dir, `${id}_displacement_2k.jpg`));
    addTask(`${id} ao`, mapChannel(manifest, 'AO'), path.join(dir, `${id}_ao_2k.jpg`));
  }
}
const hdris = [
  ['horn-koppe_snow', 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/horn-koppe_snow_4k.hdr'],
  ['snow_field_puresky', 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/snow_field_puresky_4k.hdr'],
];
for (const [id, url] of hdris) addTask(`HDRI ${id}`, url, path.join(root, 'hdri', `${id}_4k.hdr`));
addTask('fir tree blend', 'https://dl.polyhaven.org/file/ph-assets/Models/blend/1k/fir_tree_01/fir_tree_01_1k.blend', path.join(root, 'models', 'trees', 'fir_tree_01_1k.blend'));
addTask('pine tree blend', 'https://dl.polyhaven.org/file/ph-assets/Models/blend/1k/pine_tree_01/pine_tree_01_1k.blend', path.join(root, 'models', 'trees', 'pine_tree_01_1k.blend'));
addTask('Mountain Chalet GLB', 'https://cdn.mint.gg/owned-artifacts/68498549f9b441ba1e7384c770f47c7cabfb0a5016603cfa33aff5e361ef0e48', path.join(root, 'models', 'buildings', 'mountain_chalet_mint.glb'));

let cursor = 0;
let done = 0;
let failed = 0;
async function worker() {
  while (cursor < tasks.length) {
    const task = tasks[cursor++];
    try {
      await fsp.mkdir(path.dirname(task.dest), { recursive: true });
      const res = await fetch(task.url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const out = fs.createWriteStream(task.dest);
      await new Promise((resolve, reject) => {
        Readable.fromWeb(res.body).pipe(out);
        out.on('finish', resolve);
        out.on('error', reject);
      });
      const stat = await fsp.stat(task.dest);
      done++;
      console.log(`[${done}/${tasks.length}] ${task.label} ${(stat.size / 1e6).toFixed(2)} MB`);
    } catch (error) {
      failed++;
      console.error('FAILED', task.label, task.url, error.message);
    }
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
console.log(JSON.stringify({ done, failed, total: tasks.length }));
