import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const ROOT = new URL('assets/', document.baseURI).href;

// Only the sets the scene samples are fetched. Each 2K map costs about 22 MB
// of GPU memory once uploaded, so unused downloads are pure waste.
const SNOW_SETS = {
  primary: { id: 'snow_01', channels: ['diffuse', 'normal', 'roughness'] },
};
const ROCK_SETS = {
  strata: { id: 'rock_face', channels: ['diffuse', 'normal', 'roughness'] },
  cliff: { id: 'cliff_side', channels: ['diffuse'] },
  dark: { id: 'dark_rock', channels: ['diffuse', 'normal'] },
};

function textureUrl(kind, id, channel, ext = 'jpg') {
  return `${ROOT}textures/${kind}/${id}/${id}_${channel}_2k.${ext}`;
}

function configureTexture(texture, renderer, srgb = false, repeat = true) {
  texture.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function loadTexture(loader, url, renderer, srgb) {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (texture) => resolve(configureTexture(texture, renderer, srgb)),
      undefined,
      (error) => reject(new Error(`Texture failed: ${url} (${error?.message || error})`))
    );
  });
}

async function loadSet(kind, id, renderer, channels) {
  const result = {};
  const loader = new THREE.TextureLoader();
  await Promise.all(channels.map(async (channel) => {
    result[channel] = await loadTexture(loader, textureUrl(kind, id, channel), renderer, channel === 'diffuse');
  }));
  return result;
}

function loadNamedSet(kind, set, renderer) {
  return loadSet(kind, set.id, renderer, set.channels);
}

const TREE_SPRITES = ['fir_a', 'fir_b', 'fir_c', 'pine_a'];

export async function loadRuntimeAssets({ renderer, onProgress }) {
  const jobs = [];
  for (const set of Object.values(SNOW_SETS)) jobs.push(loadNamedSet('snow', set, renderer));
  for (const set of Object.values(ROCK_SETS)) jobs.push(loadNamedSet('rock', set, renderer));
  jobs.push(loadSet('road', 'asphalt_snow', renderer, ['diffuse', 'normal', 'roughness']));

  const spriteJobs = TREE_SPRITES.map(async (name) => {
    const texture = await loadTexture(new THREE.TextureLoader(), `${ROOT}models/trees/sprites/trimmed/${name}.png`, renderer, true);
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    report();
    return texture;
  });

  const iceMaps = (async () => {
    const ice = {};
    ice.diffuse = await loadTexture(new THREE.TextureLoader(), `${ROOT}textures/ice/Ice002/Ice002_2K-JPG_Color.jpg`, renderer, true);
    ice.normal = await loadTexture(new THREE.TextureLoader(), `${ROOT}textures/ice/Ice002/Ice002_2K-JPG_NormalGL.jpg`, renderer, false);
    ice.roughness = await loadTexture(new THREE.TextureLoader(), `${ROOT}textures/ice/Ice002/Ice002_2K-JPG_Roughness.jpg`, renderer, false);
    report();
    return ice;
  })();

  let done = 0;
  const total = jobs.length + 3 + TREE_SPRITES.length;
  const report = () => onProgress?.(Math.min(0.98, ++done / total));
  const wrapped = jobs.map((job) => job.then((set) => { report(); return set; }));

  const hdrLoader = new HDRLoader();
  const loadHdr = (path) => new Promise((resolve, reject) => {
    hdrLoader.load(path, (texture) => {
      texture.mapping = THREE.EquirectangularReflectionMapping;
      texture.colorSpace = THREE.LinearSRGBColorSpace;
      report();
      resolve(texture);
    }, undefined, reject);
  });
  // The 4K sky panorama is not used by the scene (the sky is a shader), so it
  // is no longer downloaded.
  const envHdr = loadHdr(`${ROOT}hdri/horn-koppe_snow_2k.hdr`);

  const [all, forestMaps, ice] = await Promise.all([
    Promise.all([...wrapped, ...spriteJobs, envHdr]),
    loadSet('forest', 'forest_leaves_04', renderer, ['diffuse']),
    iceMaps,
  ]);
  const [snowPrimary, rockStrata, rockCliff, rockDark, roadMaps] = all;
  const spriteList = all.slice(jobs.length, jobs.length + TREE_SPRITES.length);
  const env = all[all.length - 1];
  const sprites = {};
  TREE_SPRITES.forEach((name, index) => { sprites[name] = spriteList[index]; });

  return {
    root: ROOT,
    // Keys the scene does not use are kept, as null, so the shape stays stable.
    snow: { primary: snowPrimary, drift: null, packed: null, floor: null, aerial: null },
    rock: { strata: rockStrata, cliff: rockCliff, dark: rockDark },
    road: roadMaps,
    forest: forestMaps,
    ice,
    sprites,
    hdri: { environment: env, sky: null },
  };
}

export function buildEnvironment(renderer, assets) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const environment = pmrem.fromEquirectangular(assets.hdri.environment).texture;
  return { environment, sky: assets.hdri.sky || null, pmrem };
}
