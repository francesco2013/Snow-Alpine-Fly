# Asset credits

All third-party assets below are used under CC0 / public-domain or the
royalty-free licence stated by their publisher. The Blender-derived assets
(snow shells, tree sprites, near pine, AO bakes, rock and drift meshes) are
included in this repository and may be reused with the project.

## Poly Haven (CC0)
- Snow 01, Snow 03, Snow 05, Snow Floor, Snow Field Aerial
- Dark Rock, Rock Face, Cliff Side
- Forest Leaves 04
- Weathered Plank Siding, Weathered Peeling Timber, Roof Planks,
  Wood Shutter, Dark Paneled Wood
- HDRI: Horn-Koppe Snow (2K), Snow Field Pure Sky (4K)
- Models: Fir Tree 01, Pine Tree 01
- https://polyhaven.com/

### 4K and 2K maps added in the 2026-12 quality pass (Poly Haven, CC0)
- Snow 01 — 4K diffuse, OpenGL normal, roughness and AO
- Rock Face — 4K diffuse, OpenGL normal, roughness and AO
- Cliff Side — 4K diffuse
- Dark Rock — 4K diffuse, OpenGL normal and roughness
- Asphalt Snow — 4K diffuse, OpenGL normal, roughness and AO
- Forest Leaves 04 — 4K diffuse
- White Stucco 02, Weathered Plank Siding, Dark Paneled Wood, Roof Planks,
  Wood Shutter and Snow 01 — 2K diffuse, normal and roughness for the village
  kit re-export
- Source models: Fir Tree 01 and Pine Tree 01 (the original Poly Haven blends)
  were used to render the new 2K tree sprites and to build the 110k-triangle
  hero fir.

## ambientCG (CC0)
- Snow010A, Snow011, Snow012, Snow013, Snow014, Snow015
- Ice002, Ice003
- https://ambientcg.com/

### 4K maps added in the 2026-12 quality pass (ambientCG, CC0)
- Ice002 — 4K colour, OpenGL normal and roughness
- https://ambientcg.com/view?id=Ice002

## Buildings
- Mountain chalet: Mint (mint.gg), CC0/royalty-free download
- Alpine chalet: Grab3D, CC0/royalty-free download
- Old stone church: Mint (mint.gg), CC0/royalty-free download
- Ski lodge: Tevy, CC0/royalty-free download
The winterised versions add Blender-authored roof snow, drifts, icicles and
baked vertex ambient occlusion. The Tevy ski-lodge mesh is dequantised and
flattened for runtime use.

## Software
- Blender 5.2.5 LTS on an NVIDIA GeForce RTX 3080 (Cycles, OptiX) —
  modelling, tileable macro-relief authoring, cloud-field authoring, 2K tree
  sprite renders, hero fir, boulder generation and village-kit re-export.
- sharp (libvips) — WebP encoding and 2K roughness/AO downsampling.
- Three.js r180, esbuild.

## Village rebuild assets (Blender-authored)
- Parametric alpine village kit: chalet, large chalet, plaster/timber chalet,
  shop, barn and town hall, with modelled stone foundations, timber balconies,
  shutters, flower boxes, awnings, signs, chimneys, snow roofs and icicles.
- Market square fountain, market stalls, benches, lamps, Christmas tree and
  ice-fishing huts.
- Animated car fleet, red deer and alpine cattle.
- Funicular track, stations and cars; groomed ski piste, piste furniture and
  snow cannons.
- Stone arch bridges, large stratified rock outcrops and snow-drift meshes.
- Additional 1K PBR sources used by the kit: Poly Haven White Stucco 02,
  Weathered Plank Siding, Dark Paneled Wood, Roof Planks and Wood Shutter.

## 2026-12 graphics and texture upgrade (Blender-authored)
- `snow_macro_4k` / `rock_macro_4k` — tileable 4K relief maps for wind
  sastrugi and dunes (420 m tile) and bedded, fractured gneiss (300 m tile),
  packed as normal XY + AO + roughness.
- `snow_macro_albedo_2k` — large-scale snow tint.
- `clouds_tile_4k` — 4K tileable cloud deck (altocumulus, cirrus and bank
  mask) used by the sky shader and for terrain cloud shadows.
- `terrain_detail_2k` — 3 m/texel curvature and drainage-flow data map baked
  from the game's own height function (`tools/terrain/bake_terrain_detail.mjs`)
  so the snow/rock mask is sampled per fragment instead of per mesh vertex.
- `conifer_hero_hi.glb` — 110k-triangle hero fir decimated from Poly Haven Fir
  Tree 01 LOD1, with 2,200 Blender-authored snow clumps.
- `rock_1/2/3.glb` — 32k-triangle displaced boulders with 2K PBR.
- `village_kit_ao_2k.glb` — the existing parametric kit retextured at 2K for
  albedo and normal, with the original baked vertex AO and node names kept.
- 2K tree sprites (fir a/b/c and pine a) re-rendered from the Poly Haven
  Fir Tree 01 / Pine Tree 01 LOD0 meshes with Cycles, transparent background
  and fine snow clumps.
- All sources and rebuild commands are in `tools/blender/`; the CC0 downloads
  and the full-size source blends stay in the git-ignored `assets/_source/`.

## Software libraries
- N8AO 2.1.0 (ISC) — screen-space ambient occlusion post-process, vendored under `vendor/addons/n8ao/`.
