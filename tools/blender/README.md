# Snow Alpine Fly — Blender asset pipeline

These scripts produce the higher-resolution assets used by the game.  They are
designed to run headless on the RTX 3080 through Cycles (OptiX first, CUDA
fallback).  `lib.py:setup_cycles_gpu()` raises if it cannot get a GPU device, so
a render can never silently fall back to the CPU.

All renders print a proof line before starting:

```
CYCLES_GPU_PROOF {"compute_device_type": "OPTIX", "scene_device": "GPU",
                  "enabled": [["NVIDIA GeForce RTX 3080", "OPTIX", true]], ...}
```

During a 512-sample test render `nvidia-smi` showed the 3080 at 97 % GPU
utilisation, 259 W and 2.6 GB of memory, with `/opt/blender/blender` listed as
the compute process.

## Source assets

```
python3 -c "import os; os.environ['FETCH_TREES']='1'"  # optional, for trees
/opt/blender/blender -b --python tools/blender/fetch_sources.py
```

This pulls the CC0 Poly Haven 4K/2K maps and the ambientCG Ice002 4K pack into
`assets/_source/` (git-ignored).  `FETCH_TREES=1` additionally downloads the
two Poly Haven source blends (~790 MB) into `assets/_source/models/trees/`.
The tree scripts also accept the copies that already exist under
`/data/Sentinel Manager/assets/models/trees/`.

## Build order

```bash
# 1. 4K terrain/road/ice maps -> web-ready WebP
python3 tools/blender/fetch_sources.py   # run inside Blender or with system Python
node tools/blender/optimize_textures.mjs

# 2. Blender-authored macro relief (sastrugi, dunes, bedded gneiss)
/opt/blender/blender -b --python tools/blender/make_macro_textures.py

# 2b. 2K curvature/flow data map for smooth per-fragment snow edges
node tools/terrain/bake_terrain_detail.mjs

# 3. 4K tileable cloud field (altocumulus + cirrus, for sky and cloud shadows)
/opt/blender/blender -b --python tools/blender/make_cloud_texture.py
node tools/blender/optimize_textures.mjs

# 4. 2K tree sprites (LOD0 source, 64 samples, transparent)
SOURCE_BLEND=assets/_source/models/trees/fir_tree_01_1k.blend \
  VARIANTS=a,b,c LOD=LOD0 RES_X=2048 RES_Y=3072 SAMPLES=64 SNOW_COUNT=2800 \
  /opt/blender/blender -b --python tools/blender/render_tree_sprites.py

SOURCE_BLEND=assets/_source/models/trees/pine_tree_01_1k.blend \
  VARIANTS=a LOD=LOD0 RES_X=2048 RES_Y=3072 SAMPLES=64 SNOW_COUNT=2800 \
  /opt/blender/blender -b --python tools/blender/render_tree_sprites.py

# 5. Higher-detail hero fir, boulders, and 2K village-kit retexture
SOURCE_BLEND=assets/_source/models/trees/fir_tree_01_1k.blend \
  /opt/blender/blender -b --python tools/blender/make_hero_conifer.py
/opt/blender/blender -b --python tools/blender/make_boulders.py
/opt/blender/blender -b --python tools/blender/upgrade_village_kit.py
```

The sprite PNGs can be converted to the runtime WebP with:

```bash
node - <<'JS'
const sharp = require('sharp');
for (const n of ['fir_a','fir_b','fir_c','pine_a']) {
  sharp(`assets/models/trees/sprites/trimmed/${n}.png`)
    .webp({quality: 95, alphaQuality: 100, chromaSubsampling: '4:4:4'})
    .toFile(`assets/models/trees/sprites/trimmed/${n}.webp`);
}
JS
```

## What each asset is for

| Asset | Producer | Runtime use |
| --- | --- | --- |
| `textures/snow/snow_01/*_4k.webp` | Poly Haven Snow 01, 4K | terrain snow albedo + normal |
| `textures/rock/rock_face/*_4k.webp` | Poly Haven Rock Face, 4K | cliff albedo + normal |
| `textures/terrain/snow_macro_4k.webp` | `make_macro_textures.py` | 420 m wind dunes and sastrugi normal, AO and roughness (packed RGBA) |
| `textures/terrain/rock_macro_4k.webp` | `make_macro_textures.py` | 300 m bedded/cracked rock normal, AO and roughness |
| `textures/terrain/snow_macro_albedo_2k.webp` | `make_macro_textures.py` | large-scale snow tint |
| `textures/terrain/terrain_detail_2k.webp` | `tools/terrain/bake_terrain_detail.mjs` | 3 m curvature/flow data for the snow mask |
| `textures/sky/clouds_tile_4k.webp` | `make_cloud_texture.py` | 4K cloud deck (R cumulus, G cirrus, B banks) used by the sky and by terrain cloud shadows |
| `models/trees/sprites/trimmed/*.webp` | `render_tree_sprites.py` | 2K forest billboards (4K atlas) |
| `models/trees/conifer_hero_hi.glb` | `make_hero_conifer.py` | 110k-triangle hero fir with 2,200 fine snow clumps |
| `models/props/rock_[1-3].glb` | `make_boulders.py` | 32k-triangle boulders with 2K PBR |
| `models/buildings/village_kit_ao_2k.glb` | `upgrade_village_kit.py` | same kit, 2K albedo/normal, baked vertex AO preserved |
| `textures/ice/Ice002/*.webp` | ambientCG Ice002, 4K | lake ice colour + normal |

## Notes

- Macro maps are packed as `R,G = normal XY`, `B = AO`, `A = roughness`; the
  shader reconstructs normal Z.  This keeps the whole 4K macro layer in one
  texture per material.
- The 4K snow/rock normal maps are encoded with 4:4:4 chroma so normal data is
  not smeared by JPEG-style subsampling.
- Roughness and AO for the tiled scans are 2K because they hold almost no
  high-frequency information; the 4K macro maps carry the large-scale cavity.
- The village kit keeps its original 1K roughness PNGs.  Blender's WebP
  exporter writes an empty metallic-roughness texture when that channel is
  re-encoded, which breaks GLTFLoader; albedo and normal are the maps that
  actually need the resolution.
