import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const ROOT = new URL('assets/', document.baseURI).href;

// Only the sets the scene samples are fetched. The maps that carry visible
// detail (albedo and normal) are 4K; roughness and AO are 2K because they hold
// almost no high-frequency information. The Blender-authored macro maps add
// the 10-500 m relief the tiled scans cannot provide.
const SNOW_SETS = {
  primary: {
    id: 'snow_01',
    channels: { diffuse: '4k', normal: '4k', roughness: '2k', ao: '2k' },
  },
};
const ROCK_SETS = {
  strata: {
    id: 'rock_face',
    channels: { diffuse: '4k', normal: '4k', roughness: '2k', ao: '2k' },
  },
  cliff: { id: 'cliff_side', channels: { diffuse: '2k' } },
  dark: { id: 'dark_rock', channels: { diffuse: '2k', normal: '2k', roughness: '2k' } },
};

const MACRO_SETS = {
  snow: 'textures/terrain/snow_macro_4k.webp',
  snowAlbedo: 'textures/terrain/snow_macro_albedo_2k.webp',
  rock: 'textures/terrain/rock_macro_4k.webp',
  terrainDetail: 'textures/terrain/terrain_detail_2k.webp',
};

function textureUrl(kind, id, channel, resolution = '2k', ext = 'webp') {
  return `${ROOT}textures/${kind}/${id}/${id}_${channel}_${resolution}.${ext}`;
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
  await Promise.all(Object.entries(channels).map(async ([channel, resolution]) => {
    result[channel] = await loadTexture(
      loader,
      textureUrl(kind, id, channel, resolution),
      renderer,
      channel === 'diffuse'
    );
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
  jobs.push(loadSet('road', 'asphalt_snow', renderer, {
    diffuse: '2k', normal: '2k', roughness: '2k', ao: '2k',
  }));

  const spriteJobs = TREE_SPRITES.map(async (name) => {
    const texture = await loadTexture(new THREE.TextureLoader(), `${ROOT}models/trees/sprites/trimmed/${name}.webp`, renderer, true);
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    report();
    return texture;
  });

  const iceMaps = (async () => {
    const ice = {};
    ice.diffuse = await loadTexture(new THREE.TextureLoader(), `${ROOT}textures/ice/Ice002/Ice002_4K-JPG_Color.webp`, renderer, true);
    ice.normal = await loadTexture(new THREE.TextureLoader(), `${ROOT}textures/ice/Ice002/Ice002_4K-JPG_NormalGL.webp`, renderer, false);
    ice.roughness = await loadTexture(new THREE.TextureLoader(), `${ROOT}textures/ice/Ice002/Ice002_4K-JPG_Roughness_2k.webp`, renderer, false);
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
    loadSet('forest', 'forest_leaves_04', renderer, { diffuse: '2k' }),
    iceMaps,
  ]);
  const [snowPrimary, rockStrata, rockCliff, rockDark, roadMaps] = all;
  const spriteList = all.slice(jobs.length, jobs.length + TREE_SPRITES.length);
  const env = all[all.length - 1];
  const sprites = {};
  TREE_SPRITES.forEach((name, index) => { sprites[name] = spriteList[index]; });

  const macro = {};
  await Promise.all(Object.entries(MACRO_SETS).map(async ([key, rel]) => {
    macro[key] = await loadTexture(
      new THREE.TextureLoader(),
      `${ROOT}${rel}`,
      renderer,
      key === 'snowAlbedo'
    );
    if (key === 'terrainDetail') {
      // One texel per 3 m; clamp at the edge and keep the texture's top row
      // aligned with the terrain's minimum Z.
      macro[key].wrapS = macro[key].wrapT = THREE.ClampToEdgeWrapping;
      macro[key].flipY = false;
      macro[key].anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      macro[key].needsUpdate = true;
    }
  }));
  const clouds = await loadTexture(
    new THREE.TextureLoader(),
    `${ROOT}textures/sky/clouds_tile_4k.webp`,
    renderer,
    false
  );

  return {
    root: ROOT,
    // Keys the scene does not use are kept, as null, so the shape stays stable.
    snow: { primary: snowPrimary, drift: null, packed: null, floor: null, aerial: null },
    rock: { strata: rockStrata, cliff: rockCliff, dark: rockDark },
    road: roadMaps,
    forest: forestMaps,
    ice,
    macro,
    sky: { clouds },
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
