<h1 align="center">ALPINE</h1>

<p align="center"><strong>Snow Alpine Fly &mdash; a real-time Three.js film and free-flight FPV drone experience through a snowbound alpine valley.</strong></p>

<p align="center">
  <img src="docs/media/badge-threejs.svg" alt="Three.js r180" height="28">
  &nbsp;
  <img src="docs/media/badge-glsl.svg" alt="Custom GLSL" height="28">
  &nbsp;
  <img src="docs/media/badge-composer.svg" alt="EffectComposer" height="28">
  &nbsp;
  <img src="docs/media/badge-blender.svg" alt="Blender 5.2.5 assets" height="28">
</p>

<p align="center">
  <a href="docs/media/hero-alpine-valley.png">
    <img src="docs/media/hero-alpine-valley.png" alt="ALPINE cinematic view of a snow-covered village beneath high alpine peaks, with the film telemetry bar above and chapter timeline below." width="100%">
  </a>
</p>

<p align="center">
  <a href="docs/media/demo.mp4">
    <img src="docs/media/demo.gif" alt="Animated flight: the ALPINE title card, then manual FPV flight, a pulled-back chase camera over the valley, and TURBO mode." width="800">
  </a>
</p>
<p align="center"><em>Leave the cinematic for manual FPV, pull back to the chase camera, and push into TURBO &mdash; <a href="docs/media/demo.mp4">watch the 7-second MP4</a>.</em></p>

<p align="center">
  <a href="#what-snow-alpine-fly-is">Overview</a> ·
  <a href="#visual-gallery">Visual gallery</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#flying-the-drone">Flying</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

## What Snow Alpine Fly Is

ALPINE is two experiences in one browser tab. It opens as a 46-second real-time film: a smooth camera flight following the river from the frozen lake, low over the chalet village, and up along the forested ridge toward the high peaks. At any moment you can press **`F`** and take the controls of a free-flight FPV drone, with an altitude-hold system, three flight profiles, a chase camera, and a complete pilot HUD.

The valley is a procedural, Blender-assisted world rather than a video backdrop. A 6.2 km terrain heightfield carries the snow, rock, and ice; roughly 210,000 trees build the forest; the village kit supplies about 240 building placements plus a stone church and ski lodges; and a frozen lake, partially frozen river, chairlift, funicular, pistes, traffic, deer, cattle, and birds keep the landscape alive. The film and the manual flight share the same world, lighting, and weather.

Version 1.1.0 is the current release. See [CHANGELOG.md](CHANGELOG.md) for the asset and image-quality changes in this pass.

### A valley built for the camera

- **Landscape** — a 6.2 km, 832² heightfield with pyramidal peaks, arêtes, ridges, couloirs, and snow/rock separation driven by slope, curvature, and flow. 4K snow and rock maps, 2K curvature data, and 4K macro-relief add detail down to the lake edge.
- **Forest and village** — spruce, larch, and pine cover the valley with a ragged tree line and avalanche chutes. The village has three detail levels, a stone church, three ski lodges, ploughed roads, snow banks, a market square, street lamps, fences, woodpiles, and chimney smoke.
- **Lake and river** — a frozen lake shaded with baked drift, fracture, and depth maps, plus pressure ridges, exposed blue ice, snow patches, a jetty, a boathouse, and fishing huts. The partly frozen river has ice shelves built against the height field.
- **Ski infrastructure and life** — a chairlift with towers, cables, and cabins; a funicular with two moving cars; groomed pistes, poles, netting, and snow cannons; moving and parked cars; deer, cattle, and circling birds.
- **Sky and light** — an analytic clear-sky model, a 4K cloud deck projected over the valley as drifting cloud shadows, a sun disc and glow, and distance haze that meets the horizon. Snowfall particles exist but are off by default.
- **Rendering** — real-time directional shadows up to 4096², MSAA, N8AO ambient occlusion, SMAA, ACES tone mapping, restrained bloom, and a film grade with a soft shoulder.

### From film to pilot in one key

The film is not a separate build and neither is the drone. `F` hands the current position to the flight model and swaps the film UI for the pilot HUD. **`C`** returns to autopilot; **`V`** switches between the stabilised FPV gimbal and a damped chase camera; **`X`** cycles **CINE**, **SPORT**, and **TURBO** profiles.

The altitude control is a target tracker rather than raw thrust. **Terrain Follow** holds the selected height above the ground using a look-ahead ground profile, **ALT HOLD** tracks an absolute altitude with a minimum clearance floor, and the five-metre target steps, slider, wheel, Page Up/Page Down, and on-screen buttons all feed the same tracker. Auto-land works on snow, lake ice, and river ice.

### A flight model that respects the terrain

- **Three profiles** — CINE, SPORT, and TURBO top out at roughly 80, 190, and 330 km/h, with hold-to-boost on `Shift`.
- **Jerk-limited response** — horizontal starts, stops, and turns, altitude corrections, and look angles are smoothed, so the FPV camera stays stable instead of fighting the airframe.
- **Smart speed** — the drone never approaches terrain faster than it can clear at the selected height. On steep faces it slows down, the HUD reports `SPEED LIMITED`, and the terrain-follow reference rounds crests ahead instead of chasing them.
- **Height-aware terrain following** — the ground reference is a weighted mean over the next 1.5 s of flight. The soft clearance floor replaces an old hard clamp; if contact still happens, the drone slides along the surface. Over cliffs the drone slows down and can sit above its selected AGL for a few seconds.
- **Return to home** — `G` climbs before crossing ridges and flies back to the village home point. Press `G` again to abort.
- **Pause and replay** — `Space` pauses, `R` replays the film while in cinematic mode, and `H` toggles the whole interface for clean recording.

### Touch and HUD

On touch screens the pilot HUD adds a movement stick, a look pad, altitude up/down buttons, boost, view, flight-mode, return-to-home, pause, and autopilot controls. The compass and minimap redraw at 20 Hz rather than every frame; the altitude panel and flight readouts use the same instruments as the desktop HUD.

## Visual Gallery

| The title card | The village in flight |
| :---: | :---: |
| [![ALPINE title card](docs/media/title-valley.png)](docs/media/title-valley.png) | [![The village from the film](docs/media/hero-alpine-valley.png)](docs/media/hero-alpine-valley.png) |
| **Frozen Lake, Chapter I.** The 46-second film opens over the lake with a title card, chapter marker, timeline, and live altitude and heading telemetry. | **The village, Chapter II.** The cinematic route drops toward the chalet village and the peaks beyond it. The camera is the only pilot on board until you press `F`. |

| Pilot control | The chase camera |
| :---: | :---: |
| [![Manual FPV flight with the pilot HUD](docs/media/pilot-fpv-hud.png)](docs/media/pilot-fpv-hud.png) | [![Chase camera over the valley](docs/media/chase-lake.png)](docs/media/chase-lake.png) |
| **The HUD at work.** A low FPV pass over the market square with the altitude target at 32 m AGL, the compass, terrain minimap, flight profile, and contextual autopilot controls. | **Pull back and fly the machine.** The chase view frames the drone over the river and village while the altitude panel tracks 70 m AGL. |

## Quick Start

**Prerequisites**

- **Node.js and npm** (the project was built and served with Node.js 24 during this documentation pass)
- A **WebGL 2 capable browser**; hardware-accelerated graphics are strongly recommended for the 4K maps, 4096² shadows, and large tree counts
- No external services and no API keys

The app streams PBR textures, an HDRI, and GLB models over HTTP, so it must be served by the included Node server. Opening `dist/alpine.html` directly with `file://` cannot fetch those assets.

```bash
# from the project root
npm install
npm run build          # writes dist/alpine.html and copies 50 runtime assets
node dist/serve.mjs    # or: npm run serve:dist
# → open http://127.0.0.1:4173/alpine.html
```

If port 4173 is already in use:

```bash
PORT=4174 node dist/serve.mjs
# → open http://127.0.0.1:4174/alpine.html
```

For development, serve the source tree directly:

```bash
npm run dev
# → open http://127.0.0.1:4173/
```

`dist/` is a complete runnable bundle. In 1.1.0, `npm run build` reports an inlined `dist/alpine.html` of 1.44 MB and 50 copied runtime assets totalling about 110.5 MB. The local server gzips text assets and caches the binary assets for a day.

**Checks**

There is no `npm test` script. The project ships development harnesses in `.tools/scripts/`: `sim-pilot.mjs` (flight dynamics over the real heightfield), `capture.mjs` and `probe.mjs` (headless screenshots and in-page measurements), and `asset-manifest.mjs`. The stills and demo under `docs/media/` were captured from the production build with Chromium at 1440×900 CSS pixels and ANGLE/Vulkan rendering.

## Flying the Drone

| Action | Control |
| --- | --- |
| Take manual control from the film | `F`, or **Fly Manually** |
| Forward, back, strafe | `W` `A` `S` `D` or arrow keys |
| Boost | hold `Shift` |
| Climb / descend | hold `Q` / `E` |
| Target altitude step | mouse wheel, `PageUp` / `PageDown`, or the ▲ / ▼ buttons (5 m per step) |
| Absolute target | drag the altitude slider thumb (5–250 m above ground) |
| Terrain Follow / ALT HOLD | `T`, or the mode button in the altitude panel |
| Auto-land / take off | `L`, or **Land · L** |
| Look and steer | click the view to capture the pointer, then mouse; `Esc` releases. Drag-to-look also works without pointer lock |
| FPV / chase camera | `V` |
| Flight profile | `X` cycles CINE / SPORT / TURBO |
| Return to home | `G`; press again to abort |
| Back to autopilot | `C` |
| Pause / resume | `Space` |
| Replay the film | `R` (cinematic mode) |
| Hide / show the interface | `H` |

On touch screens, use the move stick and look pad, plus the altitude, boost, view, flight-mode, return-to-home, pause, and autopilot buttons in the pilot HUD.

### Reading the altitude panel

- **NOW** is the current height: above ground in Terrain Follow, above sea level in ALT HOLD.
- **TARGET** is the selected height. The marker on the track shows the current height; the thumb is the target.
- **Mode** is `TERRAIN FOLLOW` or `ALT HOLD`, paired with a state such as `HOLDING`, `CLIMBING`, `DESCENDING`, `MIN CLEARANCE`, `LANDING`, `LANDED`, or `SPEED LIMITED`.
- **Terrain Follow** uses the weighted ground profile ahead, holds the chosen height within a band, and starts climbing before a ridge arrives. It will not fly into terrain faster than it can climb, follow down, or absorb bumps.
- **ALT HOLD** tracks an absolute altitude but rides up over rising ground at the minimum clearance and settles back afterwards.
- **Auto-land** descends at a rate proportional to height, brakes near the ground, and touches down on snow, lake ice, or river ice. Press `L` again to take off.
- **Target steps** move the altitude target by 5 m and brake into it; the altitude slider spans 5–250 m above ground.

## Architecture

```text
npm run build
   │  esbuild bundles src/main.js, vendors, styles and local fonts
   ▼
dist/alpine.html + 50 runtime assets
   │  node dist/serve.mjs
   ▼
browser
   ├── Film:  src/flight.js ── 46 s camera path · chapters · home point
   ├── Pilot: src/pilot.js · src/drone.js · src/nav-hud.js ── flight · altitude · HUD
   ├── World: terrain · mountains · sky · forest · village · lake · ski · life
   └── Look:  N8AO · SMAA · bloom · ACES · film grade
```

| Layer | Where it lives | Responsibility |
| --- | --- | --- |
| Entry and loop | `src/main.js` | WebGL renderer, progressive loading, state machine, film/autopilot/manual switching, input and interface binding |
| Cinematic | `src/flight.js`, `src/valley-config.js` | 46-second camera and look path, chapters, home point, waypoints, and valley geography |
| Pilot and instruments | `src/pilot.js`, `src/drone.js`, `src/nav-hud.js` | Flight model, altitude tracker, landing and return-to-home, FPV/chase cameras, drone model, compass, minimap, and HUD |
| Terrain, forest, and sky | `src/terrain.js`, `src/mountains.js`, `src/backdrop.js`, `src/forest.js`, `src/near-trees.js`, `src/canopy.js`, `src/sky.js`, `src/atmosphere.js` | Heightfield and terrain shaders, distant ranges, tree fields and hero conifers, canopy shadows, sky, clouds, birds, and snow particles |
| Village, water, and life | `src/village.js`, `src/village-kit.js`, `src/buildings.js`, `src/building-textures.js`, `src/lake-ice.js`, `src/lake-shore.js`, `src/water.js`, `src/ski.js`, `src/traffic.js`, `src/wildlife.js`, `src/props.js`, `src/cliffs.js` | Chalets and lodges, church, roads, lake and river, ski infrastructure, cars, animals, cliffs, and snow drifts |
| Rendering and assets | `src/assets.js`, `src/grade.js`, `vendor/`, `assets/runtime-manifest.json` | Runtime asset loading and compression, KTX2/Basis support, post-processing, and the 50-file runtime manifest |
| Build and serve | `build.mjs`, `server.js`, `dist/serve.mjs` | esbuild bundle, inlined page and fonts, runtime-asset copy, and the two static servers |
| Authoring | `tools/blender/`, `tools/terrain/`, `.tools/scripts/` | GPU Blender assets, terrain bakes, texture optimization, flight harness, and capture/probe tooling |

| Technology | Role |
| --- | --- |
| Three.js r180 | WebGL scene, custom GLSL, `EffectComposer`, post-processing passes |
| Custom GLSL | Terrain snow/rock shaders, water and ice, sky, clouds, and atmospheric effects |
| esbuild | Production bundle and inline page generation |
| Blender 5.2.5 (Cycles) | Tree-sprite, hero-conifer, boulder, cloud, macro-relief, and village-kit asset authoring (`tools/blender/`) |
| Node.js | Build orchestration, dev server, and the production static preview server |
| N8AO, SMAA, bloom, ACES | Ambient occlusion, anti-aliasing, restrained bloom, and filmic tone mapping |

### Build and assets

`npm run build` runs `build.mjs`: it bundles the application with esbuild, inlines JS, CSS, and local fonts into `dist/alpine.html`, and copies the 50 runtime assets listed in `assets/runtime-manifest.json`. The `assets/` source tree also holds the original downloaded archives and Blender sources; only the runtime set is tracked. Attribution for the source material is in [assets/CREDITS.md](assets/CREDITS.md). The Blender pipeline is documented in [tools/blender/README.md](tools/blender/README.md).

The terrain shader splits snow from rock by slope, curvature, and drainage, then adds 4K albedo/normal detail, a 2K curvature/flow data map baked at 3 m per texel, and 4K macro-relief. The forest draws around 210,000 sprites through one 4K atlas and one shader, switching hero firs to high-resolution impostors beyond 70 m; a baked canopy map supplies tree shadows on the snow. The sky, cloud shadows, and terrain detail are separate layers, so those effects do not multiply draw calls per tree or building.

## Good to Know

- **Serve it over HTTP.** The page streams an HDRI, PBR textures, GLBs, and fonts. `file://` cannot load those assets; use `dist/serve.mjs` or `npm run dev`.
- **First load is heavy.** The build is about 113 MB on disk and uploads a large set of 4K and 2K textures plus high-poly models. Shader compilation happens before the loader lifts, and the renderer can automatically lower its internal pixel ratio if frame time rises. Frame rate still depends on GPU, display size, and browser.
- **The film is not the only mode.** Leaving the film does not restart the world. Pressing `F` at any point hands the current position to the pilot; pressing `C` returns to autopilot and the film path.
- **Pointer lock is convenience, not a requirement.** If the browser refuses pointer lock, drag-to-look and the touch look pad still steer the camera. Free the pointer with `Esc`.
- **Static world, no persistence.** There are no accounts, no telemetry, no API calls, and no saved state. The page needs no database or server-side configuration; the included server only serves files.
- **Assets are attributed.** Third-party source textures and models are listed in [assets/CREDITS.md](assets/CREDITS.md); the reference photographs that informed the look are not used as runtime assets.
- **Known visual limits.** Mid-distance trees are alpha-cutout sprites and read flatter than the hero firs; snow-patch distribution is curvature-driven and can look stylised on the largest faces; cloud shadows are one drifting 2D field and do not exactly match the cloud deck's shape; the lake is mostly wind-packed snow with blue ice concentrated at edges and fractures; pressure ridges are flat at very close range and the river water is plain. The village ground is smooth below about 3 m.
- **A note on flight limits.** Over cliffs the drone slows down because terrain follow cannot track the ground down at full speed; height above ground can exceed the selected value for a few seconds. Return-to-home climbs before crossing ridges instead of cutting through them.

<p align="center"><em>ALPINE &mdash; a winter valley in flight, from the film to the controls.</em></p>
