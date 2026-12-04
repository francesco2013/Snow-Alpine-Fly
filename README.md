# ALPINE — A Winter Valley in Flight

A real-time Three.js film and free-flight FPV drone experience through a
snowbound alpine valley: a chalet village, conifer forests, a frozen lake and
river, ski-lift infrastructure and a high-peak backdrop.

![ALPINE winter valley](preview.png)

![ALPINE manual flight](preview-pilot.png)

## Run it

The app streams PBR textures, an HDRI and GLB models, so it must be served
over HTTP (opening `dist/alpine.html` with `file://` cannot fetch the assets).

```bash
npm install
npm run build
node dist/serve.mjs
# open http://127.0.0.1:4173/alpine.html
```

If port 4173 is already in use, run `PORT=4174 node dist/serve.mjs` and open
<http://127.0.0.1:4174/alpine.html>. For development use `npm run dev` and open
<http://127.0.0.1:4173/>.

The film runs for 46 seconds, following the river from the frozen lake, low over
the village, then climbing along the forested ridge toward the high peaks. You
can take control at any moment.

## Flying the drone

- **`F`** — take manual control from the cinematic flight.
- **`W A S D`** — forward / strafe (arrow keys also work).
- **`Q` / `E`** — descend / climb: hold to move the target height continuously.
- **Mouse wheel**, **PageUp / PageDown**, the **▲ / ▼ buttons** — change the
  target height by 5 m per step (a held PageUp/PageDown repeats steadily).
- **Altitude slider** — drag the thumb on the altitude panel to pick a height
  from 5 to 250 m above ground.
- **`T`** — switch between terrain following (**TERRAIN FOLLOW**) and absolute
  altitude (**ALT HOLD**).
- **`L`** — auto-land; press `L` again (or any altitude control) to take off.
- **`Shift`** — boost.
- **Mouse** — click the view to capture the pointer, then look/steer. `Esc`
  releases the pointer (drag-to-look also works).
- **`V`** — switch between FPV and a cinematic chase camera.
- **`X`** — cycle flight profiles: **CINE / SPORT / TURBO**.
- **`G`** — return to home; press `G` again to abort.
- **`C`** — return to autopilot.
- **`Space`** — pause / resume. **`R`** — replay. **`H`** — hide the interface.

On touch screens the pilot HUD provides a move stick, a look pad, altitude
buttons, boost, view, flight-mode, return-to-home, pause and autopilot controls.

### Vertical control

Altitude is held by a target, not by raw thrust. The altitude panel on the
right shows everything at a glance:

- **NOW** — the current height (above ground, or above sea level in ALT HOLD).
- **TARGET** — the selected height. The marker on the track is the current
  height, the thumb is the target.
- **Mode** — `TERRAIN FOLLOW` or `ALT HOLD`, plus the state: `HOLDING`,
  `CLIMBING`, `DESCENDING`, `MIN CLEARANCE`, `LANDING`, `LANDED`, and
  `SPEED LIMITED` when the drone is slowing down to hold its height.

How it behaves:

- **Terrain follow** holds the selected height above the ground. The reference
  is a weighted mean of the ground along the next 1.5 s of flight, so the drone
  starts over a ridge before it arrives and rounds crests instead of chasing
  them. Small bumps are flown through; the height error is kept within a band
  of about a quarter of the selected height.
- **Smart speed.** The drone never approaches terrain faster than it can climb
  over it, follow it down, or absorb its bumps at the selected height. On a
  steep face it slows down (down to about 12 % of cruise speed) and the HUD
  says `SPEED LIMITED`.
- **Clearance floor.** A soft floor keeps at least a few metres above the
  ground and looks 2 s ahead. It pushes smoothly; the old hard stop at 7.5 m
  is gone.
- **ALT HOLD** keeps an absolute altitude, but rides up over rising ground at
  a minimum clearance of 6 m and settles back afterwards.
- **Steps.** Wheel, keys and buttons change the target in 5 m steps; the drone
  then glides to it along a braking curve, without overshoot.
- **Auto-land** descends at a rate proportional to height (capped by the
  flight profile), brakes to walking pace near the ground and touches down at
  about 0.3 m/s. Landing works on snow, on the lake ice and on the river.
- The lake ice and the river are part of the "ground": the drone cannot sink
  through them.

## Smooth flight

The camera shake that was added in `src/pilot.js` is removed. The FPV camera is
now a fully stabilised gimbal: no time-based shake, no roll coupling from the
airframe, no vertical lag, and the field of view changes slowly with speed.
The chase camera follows on a damped path with no roll.

The remaining sources of jitter were in the flight model and are fixed:

- the hard terrain clamp (which produced vertical acceleration spikes of
  hundreds of m/s²) is replaced by the soft clearance floor and, as a last
  resort, sliding along the surface;
- altitude corrections are jerk-limited, and the reference itself may not ask
  for more acceleration than the drone has;
- horizontal starts, stops and turns are jerk-limited too;
- look angles use a critically damped filter, so the angular velocity is
  continuous (the yaw rate is read from the filter, not from a finite
  difference);
- return-to-home no longer spins the drone when it passes over the home point.

Measured with the flight-dynamics harness (`.tools/scripts/sim-pilot.mjs`,
60 Hz steps over the real heightfield, FPV camera, sport profile):

| Flight | Camera vertical acceleration, rms / max (m/s²) | Height error, rms / max (m) |
| --- | --- | --- |
| Terrain follow, 30 m, up the valley | 2.6 / 12.6 → **3.0 / 4.7** | 3.0 / 21.4 → **2.0 / 6.8** |
| Terrain follow, 8 m, up the valley | 9.4 / 198 → **6.7 / 24** | 0.9 / 4.4 → 3.7 / 18.0 |
| Terrain follow, 30 m, into the valley wall | 39.7 / 715 → **11.7 / 24** | 20.4 / 22.5 → 14.2 / 31.9 |
| ALT HOLD into the valley wall | 41.6 / 1219 → **7.4 / 24** | — |
| Slider jump 30 → 80 → 10 m | 6.1 / 21.0 → **5.6 / 9.1** | 2.4 m off after 6 s → **0.4 m** |
| Six wheel steps | 12.0 / 33.3 → **7.0 / 8.8** | — |
| Uneven frame times (8–33 ms) | 8.9 / 91.6 → **3.2 / 7.1** | — |
| Camera angular acceleration | 0.18 / 0.34 rad/s² → **0** | — |

The peaks are what a viewer feels as vibration: the worst frame is now bounded
by the drone's own acceleration limit (24 m/s² in sport, used only for
clearance), instead of by collisions with the terrain clamp. Auto-land, which
previously stopped at the 7.5 m clamp and never landed, now lands in 13.5 s
from 60 m at 0.27 m/s.

## What is inside

- **Landscape:** a 6.2 km heightfield with pyramidal peaks, arêtes, radial
  ribs, couloirs, cirques and tilted bedding terraces. The terrain shader
  splits snow from rock by slope, curvature and drainage, adds wind-drift
  relief and bedding ledges on steep faces, and uses biplanar rock sampling
  with distance LOD. A polar far-field mesh with real relief closes the
  horizon.
- **Forest:** about 210,000 trees (spruce, larch, pine) on a jittered grid with
  a slope limit, a ragged tree line and avalanche chutes. One atlas and one
  shader for all billboards, with cone lighting, distance LOD and far fade
  into a canopy painted on the terrain. 3D hero pines near the village switch
  to impostors beyond 210 m. A baked canopy map gives the snow its tree
  shadows.
- **Village:** 239 buildings from a Blender-authored kit with three detail
  levels, a stone church and three ski lodges. Ploughed roads with wheel
  tracks, snow banks, driveways, trodden paths, shovelled heaps, a market
  square with a fountain, stalls and a Christmas tree, street lamps, fences,
  woodpiles and chimney smoke.
- **Bridges and water:** a frozen lake shaded from baked drift, fracture and
  depth maps, with pressure ridges, snow patches and reflections; a partly
  frozen river with ice shelves; snow banks generated against the height
  field; a jetty, a boathouse and fishing huts.
- **Rock:** generated cliff bands and boulder fields that use the terrain's
  grey rock recipe with snow on the ledges.
- **Ski infrastructure:** chairlift with towers, cables and cabins; a
  funicular with two moving cars; groomed pistes with corduroy, poles, netting
  and snow cannons.
- **Life:** moving and parked cars, red deer in the meadows and cattle by the
  farm, and circling birds.
- **Sky and light:** an analytic clear-sky model fitted to photographic
  targets, cirrus from a tileable noise texture, a sun disc and glow, and
  distance haze that matches the horizon. The old cloud and mist sprites were
  removed; the snowfall particles are off by default.
- **Rendering:** real-time directional shadows, MSAA, N8AO ambient occlusion,
  SMAA, ACES, restrained bloom and a film grade with a soft shoulder.
- **Flight model:** acceleration-limited thrust with momentum, banking, three
  profiles topping out at roughly **80 / 190 / 330 km/h**, airspace and
  ceiling limits that ease in rather than stop the drone, and return-to-home
  that climbs before crossing ridges.

## Performance

Measured in headless Chromium on a software renderer (SwiftShader), so the
frame rate itself is not representative; the counts are.

| | Before | After |
| --- | --- | --- |
| Triangles per frame | 48.5 M in every view | 1.3 M (ridge) to 3.6 M (forest edge) |
| Draw calls per frame | 332 | 117 (ridge) to 566 (lake) |
| Textures loaded at runtime | 42 | 17 |
| `dist/` size | 261 MB | 100 MB |
| Load time (software renderer) | 17 s | 12–14 s |

- The triangle count fell by about 18×: the forest draws 0.2–0.4 M triangles
  in 16–34 draw calls, the buildings use three detail levels with low-poly
  shadow proxies, cars and animals are instanced, and the lake, river, banks
  and cliffs are a few dozen meshes.
- Draw calls went up because the forest and the buildings are now split into
  chunks that the main and shadow cameras can cull, and because each detail
  level is its own mesh. Static village meshes that share a material are
  merged at load.
- `dist/` ships only the 36 files the page requests
  (`assets/runtime-manifest.json`, regenerated by
  `node .tools/scripts/asset-manifest.mjs`). The server gzips the page and
  caches assets for a day.
- The compass and minimap redraw at 20 Hz instead of every frame.

## Build

```bash
npm install
npm run build   # inlines JS/CSS/fonts into dist/alpine.html and copies the runtime assets
node dist/serve.mjs
```

`dist/` is a complete runnable bundle (about 100 MB). The source `assets/`
tree also contains the original downloaded archives and Blender sources used
to produce the runtime assets; see [assets/CREDITS.md](assets/CREDITS.md) for
attribution. The reference photos that guided the look were not used as
assets.

Development tools live in `.tools/scripts/`: `sim-pilot.mjs` (flight-dynamics
harness), `capture.mjs` and `probe.mjs` (headless screenshots and in-page
measurements), `asset-manifest.mjs`.

Technology: Three.js r180, custom GLSL, EffectComposer, esbuild, Blender 4.5.3.

## Known limits

- Everything was rendered and measured in headless Chromium with a software
  renderer. Frame rate on real GPUs was not measured.
- Tree billboards are alpha-cutout, so their edges rely on SMAA.
- The peaks are a little too clean and the summits too pointed; the far ranges
  are subtle. The shaded east wall is dark.
- Pressure ridges on the lake are flat at very close range and the river water
  is plain.
- The village ground is smooth below about 3 m.
- Over cliffs the drone cannot follow the ground down at full speed; it slows
  down, and the height above ground can exceed the selected one for a few
  seconds.
