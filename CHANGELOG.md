# Changelog

All notable changes to Snow Alpine Fly. The project follows semantic
versioning: minor releases add content or visual fidelity, patch releases
fix defects.

## [1.1.0] — 2026-12-07

Graphics and asset overhaul. No engine/API changes.

### Added

- Blender 5.2.5 / Cycles GPU asset pipeline under `tools/blender/`
  (OptiX first, CUDA fallback; CPU renders are rejected).
- 4K snow and rock albedo/normal maps, 4K ice colour/normal, and 4K
  cloud/relief data, shipped as WebP.
- Blender-authored 4K macro relief: 420 m snow sastrugi/dunes and 300 m
  bedded gneiss, packed as normal XY + AO + roughness.
- 4K tileable cloud deck used by the sky shader and for drifting cloud
  shadows on the terrain.
- 2048² (3 m/texel) curvature/flow data map for smooth per-fragment snow
  edges on distant cliffs.
- 2K tree sprites in a 4K atlas, a 110k-triangle hero fir, 32k-triangle
  boulders, and a 2K village-kit re-export with baked vertex AO preserved.

### Changed

- Terrain mesh raised to 832², shadow map to 4096².
- Rock colour/strata treatment, blue snow shadows, more exposed blue lake
  ice and fractures, and a denser snow-drift mesh.
- Runtime asset set is now 50 files / ~110.5 MB; `dist/` is ~113 MB.

### Verified

- Production build on an RTX 3080 through ANGLE/Vulkan at 1600×1000:
  60 fps (vsync), 106 textures, no HTTP errors.

## [1.0.0] — 2026-12-05

Initial commit: the cinematic Three.js valley, village kit, forest,
lake/river, flight model and pilot HUD.
