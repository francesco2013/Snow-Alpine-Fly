import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { N8AOPass } from '../vendor/addons/n8ao/N8AO.js';
import { createSky, SKY_HAZE_LINEAR } from './sky.js';
import { createTerrain } from './terrain.js';
import { createCloudField, createSnowfall, createBirds } from './atmosphere.js';
import { createGradePass } from './grade.js';
import { loadRuntimeAssets, buildEnvironment } from './assets.js';
import { createForest } from './forest.js';
import { createBuildingTextures } from './building-textures.js';
import { createVillage } from './village.js';
import { loadBuildingTemplates, addChurch, addSkiLodges } from './buildings.js';
import { loadVillageKit, addKitBuildings } from './village-kit.js';
import { loadTraffic } from './traffic.js';
import { loadWildlife } from './wildlife.js';
import { addLakeIce } from './lake-ice.js';
import { addCliffs } from './cliffs.js';
import { addLakeShore } from './lake-shore.js';
import { loadNearPine, addNearPines } from './near-trees.js';
import { loadProps, addProps } from './props.js';
import { mergeStaticMeshes } from './merge-static.js';
import { createWater } from './water.js';
import { createCanopyShadow } from './canopy.js';
import { createDistantRanges } from './backdrop.js';
import { SUN_DIR } from './mountains.js';
import { Flight, FLIGHT_DURATION, CHAPTERS } from './flight.js';
import { Pilot, CEILING_HEIGHT, SLIDER_MIN_AGL, SLIDER_MAX_AGL, ALTITUDE_STEP } from './pilot.js';
import { createDroneModel } from './drone.js';
import { NavigationHUD } from './nav-hud.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const els = {
  loader: document.getElementById('loader'),
  loaderBar: document.getElementById('loaderBar'),
  loaderPct: document.getElementById('loaderPct'),
  loaderStatus: document.getElementById('loaderStatus'),
  filmTitle: document.getElementById('film-title'),
  fade: document.getElementById('fade'),
  alt: document.getElementById('altitude'),
  speed: document.getElementById('speed'),
  heading: document.getElementById('heading'),
  flightState: document.getElementById('flightState'),
  modeBadge: document.getElementById('modeBadge'),
  pilotHud: document.getElementById('pilot-hud'),
  pilotWarning: document.getElementById('pilotWarning'),
  pilotAgl: document.getElementById('pilotAgl'),
  pilotVario: document.getElementById('pilotVario'),
  altitudeControl: document.getElementById('altitudeControl'),
  altModeLabel: document.getElementById('altModeLabel'),
  altTrack: document.getElementById('altTrack'),
  altFill: document.getElementById('altFill'),
  altThumb: document.getElementById('altThumb'),
  altNow: document.getElementById('altNow'),
  altNowValue: document.getElementById('altNowValue'),
  altNowUnit: document.getElementById('altNowUnit'),
  altTargetLabel: document.getElementById('altTargetLabel'),
  altStateLabel: document.getElementById('altStateLabel'),
  altUpBtn: document.getElementById('altUpBtn'),
  altDownBtn: document.getElementById('altDownBtn'),
  altModeBtn: document.getElementById('altModeBtn'),
  altLandBtn: document.getElementById('altLandBtn'),
  viewLabel: document.getElementById('viewLabel'),
  flightModeLabel: document.getElementById('flightModeLabel'),
  modeCycle: document.getElementById('modeCycle'),
  modeCycleLabel: document.getElementById('modeCycleLabel'),
  rthToggle: document.getElementById('rthToggle'),
  rthStatus: document.getElementById('rthStatus'),
  rthDistance: document.getElementById('rthDistance'),
  touchModeButton: document.querySelector('.touch-button[data-touch="mode"]'),
  touchRthButton: document.querySelector('.touch-button[data-touch="rth"]'),
  modeToggle: document.getElementById('modeToggle'),
  modeLabel: document.getElementById('modeLabel'),
  modeKey: document.getElementById('modeKey'),
  viewToggle: document.getElementById('viewToggle'),
  viewToggleLabel: document.getElementById('viewToggleLabel'),
  pauseToggle: document.getElementById('pauseToggle'),
  pauseLabel: document.getElementById('pauseLabel'),
  pauseIcon: document.getElementById('pauseIcon'),
  touchControls: document.getElementById('touchControls'),
  moveStick: document.getElementById('moveStick'),
  stickKnob: document.querySelector('.touch-stick-knob'),
  lookPad: document.getElementById('lookPad'),
  chapterIndex: document.getElementById('chapterIndex'),
  chapterName: document.getElementById('chapterName'),
  progressFill: document.getElementById('progressFill'),
  progressHead: document.getElementById('progressHead'),
  timecode: document.getElementById('timecode'),
  hint: document.getElementById('hint'),
  webglError: document.getElementById('webgl-error'),
};

const state = {
  quality: Math.min(window.devicePixelRatio || 1, window.innerWidth < 760 ? 1.3 : 1.5),
  autoQuality: true,
  filmTime: 0,
  paused: false,
  hidden: false,
  startedAt: 0,
  frames: 0,
  fpsWindow: 0,
  fps: 60,
  endedOnce: false,
  wasPlayingBeforeHide: false,
  qualityStartedAt: 0,
  worldTime: 0,
  mode: 'cinematic',
  pointerLocked: false,
  returning: null,
  touchDevice: false,
  hasLooked: false,
  ignoreLookUntil: 0,
};

let renderer;
let composer;
let scene;
let assets;
let environment;
let camera;
let flight;
let terrain;
let forest;
let village;
let traffic;
let wildlife;
let water;
let ranges;
let sky;
let sunLight;
let fillLight;
let hemisphereLight;
let clouds;
let snow;
let birds;
let gradePass;
let bloomPass;
let pilot;
let drone;
let navHud;
let lastNow = 0;
const shadowFocus = new THREE.Vector3();
const shadowViewDir = new THREE.Vector3();
let idleTimer = 0;
let hintTimeout = 0;
let lastNavHudUpdate = 0;
const loadTimings = {};
let loadPhaseStart = 0;

function markLoad(label) {
  const now = performance.now();
  loadTimings[label] = Math.round(now - loadPhaseStart);
  loadPhaseStart = now;
}

const heldKeys = new Set();
const touchAxes = { forward: 0, strafe: 0, vertical: 0, boost: false };
let dragLook = false;
let dragLastX = 0;
let dragLastY = 0;
let touchLookId = null;
let touchLookX = 0;
let touchLookY = 0;
let stickPointerId = null;
let stickCenterX = 0;
let stickCenterY = 0;

state.touchDevice = window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;

const LOOP_HOLD = 2.6;
const CYCLE = FLIGHT_DURATION + LOOP_HOLD;

const VERTICAL_STATE_LABELS = {
  holding: 'HOLDING',
  climbing: 'CLIMBING',
  descending: 'DESCENDING',
  clearance: 'MIN CLEARANCE',
  landing: 'LANDING',
  landed: 'LANDED',
};

function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

function setStyle(el, prop, value) {
  if (el && el.style[prop] !== value) el.style[prop] = value;
}

function setLoading(p, label) {
  const percent = Math.round(clamp(p, 0, 1) * 100);
  els.loaderBar.style.width = `${percent}%`;
  els.loaderPct.textContent = String(percent).padStart(2, '0');
  if (label) els.loaderStatus.textContent = label.toUpperCase();
}

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function createRenderer() {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', 'A dawn flight between snow-covered alpine peaks');
  document.getElementById('app').prepend(canvas);

  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(state.quality);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.82;
  renderer.setClearColor(0x05080d, 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
}

function createComposer() {
  const renderTarget = new THREE.WebGLRenderTarget(
    Math.floor(window.innerWidth * state.quality),
    Math.floor(window.innerHeight * state.quality),
    {
      type: THREE.HalfFloatType,
      samples: 4,
      depthBuffer: true,
    }
  );

  composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(state.quality);
  composer.setSize(window.innerWidth, window.innerHeight);

  const renderPass = new N8AOPass(scene, camera, Math.floor(window.innerWidth * state.quality), Math.floor(window.innerHeight * state.quality));
  renderPass.configuration.gammaCorrection = false;
  renderPass.configuration.halfRes = true;
  renderPass.configuration.aoRadius = 4.5;
  renderPass.configuration.distanceFalloff = 1.4;
  renderPass.configuration.intensity = 2.2;
  renderPass.setQualityMode('Low');
  bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.32,
    0.72,
    0.98
  );
  const smaaPass = new SMAAPass();
  const outputPass = new OutputPass();
  gradePass = createGradePass();
  gradePass.uniforms.uResolution.value.set(window.innerWidth * state.quality, window.innerHeight * state.quality);

  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(smaaPass);
  composer.addPass(outputPass);
  composer.addPass(gradePass);
}

function applyQuality(ratio) {
  state.quality = clamp(ratio, 0.72, 2);
  renderer.setPixelRatio(state.quality);
  composer.setPixelRatio(state.quality);
  composer.setSize(window.innerWidth, window.innerHeight);
  gradePass.uniforms.uResolution.value.set(
    window.innerWidth * state.quality,
    window.innerHeight * state.quality
  );
  snow.uniforms.uPixelRatio.value = state.quality;
}

async function buildWorld() {
  loadPhaseStart = performance.now();
  setLoading(0.015, 'Reading the atmosphere');
  await new Promise((resolve) => requestAnimationFrame(resolve));

  scene = new THREE.Scene();
  // Distance haze for the standard materials: the same colour as the sky's horizon.
  scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(...SKY_HAZE_LINEAR), 0.0001);

  camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.5, 15000);
  scene.add(camera);

  setLoading(0.01, 'Loading snow, stone and winter light');
  await new Promise((resolve) => requestAnimationFrame(resolve));
  assets = await loadRuntimeAssets({
    renderer,
    onProgress: (p) => setLoading(0.01 + p * 0.12, 'Loading high-resolution winter assets'),
  });
  environment = buildEnvironment(renderer, assets);
  markLoad('assets');
  scene.environment = environment.environment;
  scene.environmentIntensity = 0.55;

  sunLight = new THREE.DirectionalLight(new THREE.Color('#fff2df'), 2.15);
  sunLight.position.set(SUN_DIR.x * 2400, SUN_DIR.y * 2400, SUN_DIR.z * 2400);
  sunLight.target.position.set(0, 0, 0);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(4096, 4096);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 3200;
  sunLight.shadow.camera.left = -520;
  sunLight.shadow.camera.right = 520;
  sunLight.shadow.camera.top = 520;
  sunLight.shadow.camera.bottom = -520;
  sunLight.shadow.bias = -0.00012;
  sunLight.shadow.normalBias = 1.15;
  sunLight.shadow.radius = 2.0;
  scene.add(sunLight, sunLight.target);

  hemisphereLight = new THREE.HemisphereLight(new THREE.Color('#b8d6f2'), new THREE.Color('#56616a'), 0.32);
  scene.add(hemisphereLight);

  fillLight = new THREE.DirectionalLight(new THREE.Color('#c6dcf0'), 0.16);
  fillLight.position.set(320, 550, 1200);
  fillLight.target.position.set(0, 0, -500);
  scene.add(fillLight, fillLight.target);

  sky = createSky({ clouds: assets.sky.clouds });
  sky.mesh.visible = true;
  scene.add(sky.mesh);

  setLoading(0.15, 'Sculpting the massif');
  await new Promise((resolve) => requestAnimationFrame(resolve));

  terrain = await createTerrain({
    maps: assets,
    onProgress: (p, label) => setLoading(0.15 + p * 0.66, label),
  });
  scene.add(terrain.mesh);
  markLoad('terrain');

  setLoading(0.85, 'Raising the village');
  await new Promise((resolve) => requestAnimationFrame(resolve));
  const buildingTextures = createBuildingTextures({
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
  });
  village = createVillage(terrain, buildingTextures, {
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
  });
  scene.add(village.group);
  markLoad('village');

  setLoading(0.9, 'Unpacking the winter village');
  await new Promise((resolve) => requestAnimationFrame(resolve));
  const [buildingTemplates, kit] = await Promise.all([
    loadBuildingTemplates({
      renderer,
      base: assets.root,
      onProgress: (p) => setLoading(0.9 + p * 0.02, 'Unpacking the winter village'),
    }),
    loadVillageKit({
      base: assets.root,
      onProgress: (t) => setLoading(0.925, `Building ${t}`),
    }),
  ]);
  for (const mesh of village.meshes || []) {
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
  }
  if (village.church) village.church.visible = false;
  addKitBuildings(village.group, kit, village.placements);
  addChurch(village, buildingTemplates.church, terrain);
  addSkiLodges(village, buildingTemplates.lodge, terrain);
  markLoad('buildings');
  setLoading(0.94, 'Starting village traffic');
  traffic = await loadTraffic({ base: assets.root, terrain, group: village.group });
  setLoading(0.95, 'Releasing the deer');
  wildlife = await loadWildlife({ base: assets.root, terrain, group: village.group, village });

  // Fold the village's hundreds of small static meshes into one mesh per
  // material. The kit's level-of-detail sets are left alone.
  const kitMeshes = new Set();
  for (const cell of village.group.userData.kitLod?.cells || []) {
    for (const set of cell.sets) for (const mesh of set) if (mesh) kitMeshes.add(mesh);
  }
  const mergeResult = mergeStaticMeshes(village.group, {
    exclude: kitMeshes,
    animate: (t) => {
      village.update(t);
      traffic?.update(t);
      wildlife?.update(t);
    },
  });
  markLoad('merge');

  if (village?.materials) {
    const roadMaterial = new THREE.MeshStandardMaterial({
      map: assets.road.diffuse,
      normalMap: assets.road.normal,
      roughnessMap: assets.road.roughness,
      roughness: 1,
      metalness: 0,
      color: 0x4b5862,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    roadMaterial.normalScale.set(0.6, 0.6);
    const snowMaterial = new THREE.MeshStandardMaterial({
      map: assets.snow.primary.diffuse,
      normalMap: assets.snow.primary.normal,
      roughnessMap: assets.snow.primary.roughness,
      roughness: 1,
      metalness: 0,
      color: 0xf4f8ff,
    });
    snowMaterial.normalScale.set(0.48, 0.48);
    village.group.traverse((obj) => {
      if (!obj.isMesh) return;
      if (obj.material === village.materials.road) obj.material = roadMaterial;
      else if (obj.material === village.materials.snow) obj.material = snowMaterial;
    });
  }

  setLoading(0.94, 'Planting the forest');
  await new Promise((resolve) => requestAnimationFrame(resolve));
  forest = createForest(terrain, { quality: 1, village, treeAssets: assets.sprites });
  scene.add(forest.group);
  markLoad('forest');

  setLoading(0.945, 'Planting the hero pines');
  const nearPine = await loadNearPine({ renderer, base: assets.root });
  addNearPines(forest.group, nearPine, terrain, village);

  setLoading(0.958, 'Drifting the snow');
  const props = await loadProps({ base: assets.root, maps: assets, onProgress: (p) => setLoading(0.958 + p * 0.018, 'Drifting the snow') });
  addProps(village.group, props, terrain, village);
  await addCliffs({ group: village.group, terrain });
  markLoad('props');

  setLoading(0.95, 'Baking the forest shadows');
  await new Promise((resolve) => requestAnimationFrame(resolve));
  const canopyShadow = createCanopyShadow(terrain, forest, village, {
    resolution: window.innerWidth < 760 ? 1024 : 2048,
  });
  terrain.material.uniforms.uCanopyShadow.value = canopyShadow.texture;
  terrain.material.uniforms.uShadowMin.value.set(canopyShadow.minX, canopyShadow.minZ);
  terrain.material.uniforms.uShadowSize.value = canopyShadow.size;

  ranges = createDistantRanges(new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z));
  scene.add(ranges.group);
  markLoad('canopy');

  setLoading(0.93, 'Gathering the weather');
  await new Promise((resolve) => requestAnimationFrame(resolve));

  clouds = createCloudField();
  scene.add(clouds.group);

  birds = createBirds();
  scene.add(birds.group);

  snow = createSnowfall();
  camera.add(snow.points);

  setLoading(0.92, 'Setting the camera');
  await new Promise((resolve) => requestAnimationFrame(resolve));

  flight = new Flight(camera, terrain);
  flight.update(0, 1 / 60);
  sky.update(camera, 0);

  drone = createDroneModel();
  scene.add(drone.group);
  pilot = new Pilot({ camera, terrain, drone });
  navHud = new NavigationHUD({
    terrain,
    routePoints: flight.positionCurve.getPoints(160),
  });

  setLoading(0.94, 'Freezing the lake');
  await new Promise((resolve) => requestAnimationFrame(resolve));
  water = createWater(terrain, {
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
    ice: assets.ice,
  });
  addLakeIce(scene, assets);
  addLakeShore(scene, assets, terrain);
  scene.add(water.group);
  sky.update(camera, 0);
  water.captureEnvironment(renderer, scene, sky);
  markLoad('water');
  sky.update(camera, 0);
  document.body.classList.toggle('is-touch', state.touchDevice);
  els.pilotHud.setAttribute('aria-hidden', 'true');
  if (state.touchDevice) {
    const pausedSub = document.querySelector('.paused-sub');
    if (pausedSub) pausedSub.textContent = 'TAP RESUME';
  }

  createComposer();
  markLoad('composer');

  setLoading(0.97, 'Calibrating the lens');
  await document.fonts.ready;
  await new Promise((resolve) => requestAnimationFrame(resolve));

  // Compile every shader before the curtain lifts.
  if (renderer.compileAsync) {
    await renderer.compileAsync(scene, camera);
  } else {
    renderer.compile(scene, camera);
  }

  updateScene(0);
  updateInterface();
  composer.render();
  markLoad('compile');

  setLoading(1, 'Ready for takeoff');
  await new Promise((resolve) => setTimeout(resolve, 380));

  els.loader.classList.add('is-hidden');
  document.body.classList.add('has-loaded');
  state.startedAt = performance.now() / 1000;
  state.qualityStartedAt = state.startedAt;
  lastNow = state.startedAt;
  requestAnimationFrame(frame);
  setTimeout(() => els.loader.remove(), 1800);
}

const BASE_SUN_INTENSITY = 2.3;
const BASE_AMBIENT_INTENSITY = 0.72;
const BASE_EXPOSURE = 0.95;
const BASE_BLOOM = 0.08;
const BASE_BLOOM_THRESHOLD = 1.25;
const BASE_DETAIL = 0.48;

function updateAdaptiveLook(dt) {
  const inLowFlight = state.mode === 'pilot';
  const target = inLowFlight
    ? 1.0 - smoothstep(30, 230, pilot ? pilot.agl : 999)
    : 0.0;
  state.adaptiveLook = THREE.MathUtils.lerp(state.adaptiveLook ?? 0, target, 1 - Math.exp(-dt * 2.2));
  const t = state.adaptiveLook;

  const sun = THREE.MathUtils.lerp(BASE_SUN_INTENSITY, 1.62, t);
  const ambient = THREE.MathUtils.lerp(BASE_AMBIENT_INTENSITY, 0.44, t);
  const exposure = THREE.MathUtils.lerp(BASE_EXPOSURE, 0.8, t);
  const detail = THREE.MathUtils.lerp(BASE_DETAIL, 1.0, t);
  const bloom = THREE.MathUtils.lerp(BASE_BLOOM, 0.1, t);
  const threshold = THREE.MathUtils.lerp(BASE_BLOOM_THRESHOLD, 1.35, t);

  terrain.material.uniforms.uSunIntensity.value = sun;
  terrain.material.uniforms.uAmbientIntensity.value = ambient;
  terrain.material.uniforms.uDetailStrength.value = detail;
  renderer.toneMappingExposure = exposure;
  bloomPass.strength = bloom;
  bloomPass.threshold = threshold;
}

function updateEnvironment(dt) {
  updateAdaptiveLook(dt);
  const time = state.worldTime;
  sky.update(camera, time);
  clouds.update(time);
  snow.update(time);
  birds.update(time, dt);
  if (village) village.update(time);
  if (traffic) traffic.update(time);
  if (wildlife) wildlife.update(time);
  if (water) water.update(time);

  if (state.mode === 'pilot' && pilot) {
    shadowFocus.copy(pilot.position);
  } else {
    camera.getWorldDirection(shadowViewDir);
    shadowFocus.copy(camera.position).addScaledVector(shadowViewDir, 180);
    const ground = terrain.sampleHeight(shadowFocus.x, shadowFocus.z);
    shadowFocus.y = Math.min(shadowFocus.y, ground + 45);
  }
  sunLight.target.position.copy(shadowFocus);
  sunLight.position.copy(shadowFocus).addScaledVector(SUN_DIR, 1900);
  sunLight.target.updateMatrixWorld();
  sunLight.updateMatrixWorld();

  terrain.material.uniforms.uCameraPos.value.copy(camera.position);
  terrain.material.uniforms.uTime.value = time;
  gradePass.uniforms.uTime.value = time;
  const speedFx = state.mode === 'pilot' && pilot ? clamp(pilot.viewSpeed / 1.7, 0, 1) : 0;
  gradePass.uniforms.uSpeed.value = THREE.MathUtils.lerp(gradePass.uniforms.uSpeed.value, speedFx, 1 - Math.exp(-dt * 3.5));
}

function finishReturn() {
  const transition = state.returning;
  if (!transition) return;
  camera.position.copy(transition.toPos);
  camera.quaternion.copy(transition.toQuat);
  camera.fov = transition.toFov;
  camera.updateProjectionMatrix();
  state.returning = null;
  state.mode = 'cinematic';
  document.body.classList.remove('is-pilot', 'pointer-free');
  els.pilotHud.setAttribute('aria-hidden', 'true');
  if (drone) drone.group.visible = false;
  if (pilot?.shadow) pilot.shadow.visible = false;
  resetInput();
  showHint(CINEMATIC_HINT, 9000);
}

function updateReturnTransition(dt) {
  const transition = state.returning;
  if (!transition) return;
  transition.elapsed += dt;
  const t = clamp(transition.elapsed / transition.duration, 0, 1);
  const eased = t * t * (3 - 2 * t);
  camera.position.lerpVectors(transition.fromPos, transition.toPos, eased);
  camera.quaternion.slerpQuaternions(transition.fromQuat, transition.toQuat, eased);
  camera.fov = THREE.MathUtils.lerp(transition.fromFov, transition.toFov, eased);
  camera.updateProjectionMatrix();
  if (t >= 1) finishReturn();
}

function updateScene(dt) {
  if (state.mode === 'cinematic') {
    flight.update(Math.min(state.filmTime, FLIGHT_DURATION), dt);
  } else if (state.mode === 'pilot') {
    pilot.update(dt, state.worldTime);
  } else if (state.mode === 'returning') {
    updateReturnTransition(dt);
  }
  updateEnvironment(dt);
}

function updateInterface() {
  const inPilot = state.mode !== 'cinematic';
  const telemetry = inPilot && pilot ? pilot.getTelemetry() : null;

  document.body.classList.toggle('is-pilot', inPilot);
  document.body.classList.toggle(
    'pointer-free',
    inPilot && !state.touchDevice && !state.pointerLocked
  );
  els.pilotHud.setAttribute('aria-hidden', String(!inPilot));

  // Cinematic-only overlays.
  if (!inPilot) {
    const titleIn = smoothstep(0.75, 1.9, state.filmTime);
    const titleOut = 1 - smoothstep(5.3, 6.5, state.filmTime);
    const titleOpacity = titleIn * titleOut;
    els.filmTitle.style.opacity = String(titleOpacity);
    els.filmTitle.style.transform = `translate(-50%, -50%) translateY(${(1 - titleIn) * 16}px)`;

    const startFade = 1 - smoothstep(0.15, 2.5, state.filmTime);
    const endFade = smoothstep(FLIGHT_DURATION - 2.4, FLIGHT_DURATION + 0.1, state.filmTime);
    els.fade.style.opacity = String(Math.max(startFade, endFade));

    const progress = clamp(state.filmTime / FLIGHT_DURATION, 0, 1);
    els.progressFill.style.width = `${progress * 100}%`;
    els.progressHead.style.left = `${progress * 100}%`;
    els.timecode.textContent = formatTime(progress * FLIGHT_DURATION);

    const chapter = CHAPTERS[flight.chapterIndex];
    if (els.chapterIndex.textContent !== chapter.index) els.chapterIndex.textContent = chapter.index;
    if (els.chapterName.textContent !== chapter.name) els.chapterName.textContent = chapter.name;

    const altText = Math.round(flight.altitudeMeters).toLocaleString('en-US');
    if (els.alt.textContent !== altText) els.alt.textContent = altText;
    const heading = String(flight.headingDegrees).padStart(3, '0');
    if (els.heading.textContent !== heading) els.heading.textContent = heading;

    els.modeBadge.textContent = 'CINEMATIC';
    els.flightState.textContent = 'LIVE FLIGHT';
    els.modeLabel.textContent = 'FLY MANUALLY';
    els.modeKey.textContent = 'F';
    els.modeToggle.classList.remove('is-autopilot');
    els.viewToggleLabel.textContent = pilot?.view?.toUpperCase() || 'FPV';
    els.pilotWarning.classList.remove('is-visible');
    els.rthStatus.classList.remove('is-visible');
  } else {
    els.filmTitle.style.opacity = '0';
    els.fade.style.opacity = '0';

    const isReturning = state.mode === 'returning';
    els.chapterIndex.textContent = isReturning ? 'AUTOPILOT' : 'MANUAL FLIGHT';
    els.chapterName.textContent = isReturning ? 'RETURNING TO FILM' : 'FREE FLIGHT';

    const altText = Math.round(telemetry.msl).toLocaleString('en-US');
    if (els.alt.textContent !== altText) els.alt.textContent = altText;
    const heading = String(Math.round(telemetry.heading) % 360).padStart(3, '0');
    if (els.heading.textContent !== heading) els.heading.textContent = heading;
    const speed = String(Math.round(telemetry.speed)).padStart(3, '0');
    if (els.speed.textContent !== speed) els.speed.textContent = speed;

    els.modeBadge.textContent = isReturning ? 'AUTOPILOT' : 'MANUAL';
    els.flightState.textContent = isReturning ? 'RETURNING' : 'PILOT CONTROL';
    els.modeLabel.textContent = isReturning ? 'RETURNING…' : 'AUTOPILOT';
    els.modeKey.textContent = 'C';
    els.modeToggle.classList.add('is-autopilot');

    const agl = Math.max(0, Math.round(telemetry.agl));
    setText(els.pilotAgl, String(agl).padStart(3, '0'));
    const vario = telemetry.verticalSpeed;
    setText(els.pilotVario, `${vario >= 0 ? '+' : ''}${vario.toFixed(1)}`);
    if (els.altModeLabel) {
      // Altitude panel: current height, selected target and the active mode.
      const hold = telemetry.altitudeMode === 'hold';
      const span = SLIDER_MAX_AGL - SLIDER_MIN_AGL;
      const ratioOf = (v) => clamp((v - SLIDER_MIN_AGL) / span, 0, 1);
      const targetAgl = hold
        ? telemetry.targetAltitude - pilot.surfaceHeight
        : telemetry.targetAgl;
      const nowRatio = ratioOf(telemetry.agl);
      const targetRatio = ratioOf(targetAgl);
      setText(els.altModeLabel, hold ? 'ALT HOLD' : 'TERRAIN FOLLOW');
      setText(els.altModeBtn, hold ? 'ALT HOLD' : 'TERRAIN');
      setText(els.altNowValue, hold ? Math.round(telemetry.msl).toLocaleString('en-US') : String(agl).padStart(3, '0'));
      setText(els.altNowUnit, hold ? 'M MSL' : 'M AGL');
      setText(
        els.altTargetLabel,
        hold
          ? `TARGET ${Math.round(1480 + telemetry.targetAltitude * 1.8).toLocaleString('en-US')} M`
          : `TARGET ${String(Math.round(telemetry.targetAgl)).padStart(3, '0')} M`
      );
      let stateText = VERTICAL_STATE_LABELS[telemetry.verticalState] || '';
      if (!telemetry.landing && telemetry.speedScale < 0.9) stateText += ' · SPEED LIMITED';
      setText(els.altStateLabel, stateText);
      els.altStateLabel.classList.toggle('is-warning', telemetry.verticalState === 'clearance' || telemetry.verticalState === 'landing');
      setStyle(els.altFill, 'height', `${(nowRatio * 100).toFixed(1)}%`);
      setStyle(els.altNow, 'bottom', `${(nowRatio * 100).toFixed(1)}%`);
      setStyle(els.altThumb, 'bottom', `${(targetRatio * 100).toFixed(1)}%`);
      els.altTrack.setAttribute('aria-valuenow', String(Math.round(clamp(targetAgl, SLIDER_MIN_AGL, SLIDER_MAX_AGL))));
      setText(els.altLandBtn, telemetry.landing === 'landed' ? 'TAKE OFF · L' : telemetry.landing ? 'LANDING…' : 'LAND · L');
      els.altLandBtn.classList.toggle('is-active', Boolean(telemetry.landing));
    }
    setText(els.viewLabel, pilot.view === 'chase' ? 'CHASE' : 'FPV');
    setText(els.viewToggleLabel, pilot.view === 'chase' ? 'CHASE' : 'FPV');
    setText(els.flightModeLabel, telemetry.modeLabel);
    setText(els.modeCycleLabel, telemetry.modeLabel);
    els.rthToggle.classList.toggle('is-active', telemetry.rthActive);
    els.rthToggle.setAttribute('aria-pressed', String(telemetry.rthActive));
    if (els.touchModeButton) els.touchModeButton.textContent = telemetry.modeLabel;
    if (els.touchRthButton) {
      els.touchRthButton.textContent = telemetry.rthActive ? 'ABORT' : 'RTH';
      els.touchRthButton.classList.toggle('is-active', telemetry.rthActive);
    }
    if (!isReturning && telemetry.rthActive) {
      els.rthDistance.textContent = `${(telemetry.homeDistance / 1000).toFixed(2)} KM`;
      els.rthStatus.classList.add('is-visible');
    } else {
      els.rthStatus.classList.remove('is-visible');
    }

    if (telemetry.warning && !isReturning) {
      els.pilotWarning.textContent = telemetry.warning;
      els.pilotWarning.classList.add('is-visible');
    } else {
      els.pilotWarning.classList.remove('is-visible');
    }

    if (!isReturning && navHud) {
      // The compass and minimap are redrawn at 20 Hz, not every frame.
      const now = performance.now();
      if (now - lastNavHudUpdate > 50) {
        lastNavHudUpdate = now;
        navHud.update(telemetry);
      }
    }
  }

  els.pauseToggle.classList.toggle('is-paused', state.paused);
  els.pauseLabel.textContent = state.paused ? 'RESUME' : 'PAUSE';
  els.pauseIcon.textContent = state.paused ? '▶' : 'Ⅱ';
}

function updateQuality(rawDt) {
  if (!state.autoQuality) return;
  state.frames++;
  state.fpsWindow += rawDt;
  if (state.fpsWindow < 1.1) return;

  const fps = state.frames / state.fpsWindow;
  state.fps = fps;
  state.frames = 0;
  state.fpsWindow = 0;

  if (performance.now() / 1000 - state.qualityStartedAt < 2.5) return;

  if (fps < 27 && state.quality > 0.78) {
    applyQuality(Math.max(0.75, state.quality - 0.28));
  } else if (fps < 42 && state.quality > 1.02) {
    applyQuality(1.0);
  }
}

function filmTimeSafe() {
  return state.filmTime;
}

function frame(nowMs) {
  requestAnimationFrame(frame);

  const now = nowMs / 1000;
  let rawDt = now - lastNow;
  lastNow = now;
  if (!Number.isFinite(rawDt) || rawDt < 0) rawDt = 0;
  rawDt = Math.min(rawDt, 0.2);

  if (!state.paused) {
    state.worldTime += rawDt;
    if (state.mode === 'cinematic') {
      state.filmTime += rawDt;
      if (state.filmTime >= CYCLE) {
        state.filmTime = 0;
        state.endedOnce = true;
      }
    }
  }

  const dt = state.paused ? 0 : rawDt;
  updateScene(dt);
  updateInterface();
  updateQuality(rawDt);
  composer.render();
}

function onResize() {
  if (!renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  gradePass.uniforms.uResolution.value.set(
    window.innerWidth * state.quality,
    window.innerHeight * state.quality
  );
  snow.uniforms.uPixelRatio.value = state.quality;
}

function releasePointerLock() {
  if (document.pointerLockElement) {
    try {
      document.exitPointerLock();
    } catch (_) {
      /* ignore */
    }
  }
}

function requestPointerLock() {
  if (state.touchDevice || !renderer?.domElement) return;
  if (document.pointerLockElement === renderer.domElement) return;
  try {
    const result = renderer.domElement.requestPointerLock?.();
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (_) {
    /* drag-to-look remains available */
  }
}

function syncPilotAxes() {
  if (!pilot) return;
  let forward =
    (heldKeys.has('KeyW') || heldKeys.has('ArrowUp') ? 1 : 0) -
    (heldKeys.has('KeyS') || heldKeys.has('ArrowDown') ? 1 : 0);
  let strafe = (heldKeys.has('KeyD') ? 1 : 0) - (heldKeys.has('KeyA') ? 1 : 0);
  let vertical = (heldKeys.has('KeyE') ? 1 : 0) - (heldKeys.has('KeyQ') ? 1 : 0);
  let yaw = (heldKeys.has('ArrowRight') ? 1 : 0) - (heldKeys.has('ArrowLeft') ? 1 : 0);

  forward += touchAxes.forward;
  strafe += touchAxes.strafe;
  vertical += touchAxes.vertical;

  const boost =
    heldKeys.has('ShiftLeft') ||
    heldKeys.has('ShiftRight') ||
    touchAxes.boost;

  pilot.setInput({ forward, strafe, vertical, yaw, boost });
}

function resetInput() {
  heldKeys.clear();
  touchAxes.forward = 0;
  touchAxes.strafe = 0;
  touchAxes.vertical = 0;
  touchAxes.boost = false;
  dragLook = false;
  stickPointerId = null;
  touchLookId = null;
  if (els.stickKnob) els.stickKnob.style.transform = 'translate(0px, 0px)';
  if (pilot) pilot.setInput({ forward: 0, strafe: 0, vertical: 0, yaw: 0, boost: false });
}

function showHint(html, duration = 11000) {
  if (!els.hint) return;
  els.hint.innerHTML = html;
  els.hint.classList.remove('is-gone');
  clearTimeout(hintTimeout);
  hintTimeout = window.setTimeout(() => els.hint.classList.add('is-gone'), duration);
}

const CINEMATIC_HINT = '<kbd>SPACE</kbd> PAUSE <span></span> <kbd>R</kbd> REPLAY <span></span> <kbd>F</kbd> FLY <span></span> <kbd>H</kbd> HIDE UI';
const PILOT_HINT = '<kbd>WASD</kbd> FLY <span></span> <kbd>Q/E</kbd> WHEEL OR SLIDER ALTITUDE <span></span> <kbd>T</kbd> TERRAIN / ALT HOLD <span></span> <kbd>L</kbd> LAND <span></span> <kbd>SHIFT</kbd> BOOST <span></span> <kbd>G</kbd> RTH <span></span> <kbd>C</kbd> AUTOPILOT';

function enterPilot({ requestLock = false } = {}) {
  if (!pilot || state.mode !== 'cinematic') return;
  if (state.paused) togglePause(false);
  state.mode = 'pilot';
  state.hasLooked = false;
  pilot.startFromCamera(camera);
  pilot.setView('fpv');
  resetInput();
  navHud.resetTrail();
  document.body.classList.add('is-pilot');
  document.body.classList.remove('pointer-free');
  els.pilotHud.setAttribute('aria-hidden', 'false');
  els.fade.style.opacity = '0';
  showHint(PILOT_HINT, 14000);
  updateInterface();
  if (requestLock) requestPointerLock();
}

function returnToAutopilot() {
  if (!pilot || state.mode !== 'pilot') return;
  releasePointerLock();

  const fromPos = camera.position.clone();
  const fromQuat = camera.quaternion.clone();
  const fromFov = camera.fov;

  flight.update(Math.min(state.filmTime, FLIGHT_DURATION), 0);
  const toPos = camera.position.clone();
  const toQuat = camera.quaternion.clone();
  const toFov = camera.fov;

  camera.position.copy(fromPos);
  camera.quaternion.copy(fromQuat);
  camera.fov = fromFov;
  camera.updateProjectionMatrix();

  state.mode = 'returning';
  state.returning = {
    elapsed: 0,
    duration: 1.8,
    fromPos,
    fromQuat,
    fromFov,
    toPos,
    toQuat,
    toFov,
  };
  pilot.drone.group.visible = false;
  if (pilot.shadow) pilot.shadow.visible = false;
  resetInput();
  updateInterface();
}

function forceCinematic() {
  state.mode = 'cinematic';
  state.returning = null;
  document.body.classList.remove('is-pilot', 'pointer-free');
  els.pilotHud.setAttribute('aria-hidden', 'true');
  if (drone) drone.group.visible = false;
  if (pilot?.shadow) pilot.shadow.visible = false;
  resetInput();
  releasePointerLock();
  showHint(CINEMATIC_HINT, 9000);
}

function togglePause(force) {
  state.paused = typeof force === 'boolean' ? force : !state.paused;
  if (state.paused) releasePointerLock();
  document.body.classList.toggle('is-paused', state.paused);
  const paused = document.getElementById('paused');
  paused.setAttribute('aria-hidden', String(!state.paused));
  updateInterface();
}

function restart() {
  if (state.mode !== 'cinematic') return;
  state.filmTime = 0;
  state.paused = false;
  document.body.classList.remove('is-paused');
  document.getElementById('paused').setAttribute('aria-hidden', 'true');
  lastNow = performance.now() / 1000;
  state.startedAt = lastNow;
  updateScene(1 / 60);
  updateInterface();
}

function hideUi() {
  state.hidden = !state.hidden;
  document.body.classList.toggle('hide-ui', state.hidden);
}

function setUpTouchControls() {
  if (!els.moveStick) return;

  const resetStick = () => {
    stickPointerId = null;
    touchAxes.forward = 0;
    touchAxes.strafe = 0;
    els.stickKnob.style.transform = 'translate(0px, 0px)';
    syncPilotAxes();
  };

  els.moveStick.addEventListener('pointerdown', (event) => {
    if (state.mode !== 'pilot' || event.pointerType === 'mouse') return;
    event.preventDefault();
    event.stopPropagation();
    const rect = els.moveStick.getBoundingClientRect();
    stickCenterX = rect.left + rect.width / 2;
    stickCenterY = rect.top + rect.height / 2;
    stickPointerId = event.pointerId;
    try { els.moveStick.setPointerCapture?.(event.pointerId); } catch (_) {}
  });

  els.moveStick.addEventListener('pointermove', (event) => {
    if (event.pointerId !== stickPointerId) return;
    event.preventDefault();
    const rect = els.moveStick.getBoundingClientRect();
    const maxRadius = rect.width * 0.32;
    let dx = event.clientX - stickCenterX;
    let dy = event.clientY - stickCenterY;
    const length = Math.hypot(dx, dy);
    if (length > maxRadius) {
      dx = (dx / length) * maxRadius;
      dy = (dy / length) * maxRadius;
    }
    els.stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    touchAxes.strafe = dx / maxRadius;
    touchAxes.forward = -dy / maxRadius;
    syncPilotAxes();
  });

  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
    els.moveStick.addEventListener(type, (event) => {
      if (event.pointerId === stickPointerId) resetStick();
    });
  }

  let lookPointer = null;
  let lookX = 0;
  let lookY = 0;

  els.lookPad.addEventListener('pointerdown', (event) => {
    if (state.mode !== 'pilot' || event.pointerType === 'mouse') return;
    event.preventDefault();
    event.stopPropagation();
    lookPointer = event.pointerId;
    lookX = event.clientX;
    lookY = event.clientY;
    try { els.lookPad.setPointerCapture?.(event.pointerId); } catch (_) {}
  });
  els.lookPad.addEventListener('pointermove', (event) => {
    if (event.pointerId !== lookPointer) return;
    event.preventDefault();
    const dx = event.clientX - lookX;
    const dy = event.clientY - lookY;
    lookX = event.clientX;
    lookY = event.clientY;
    pilot.addLook(dx, dy, 0.0032);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
    els.lookPad.addEventListener(type, () => {
      lookPointer = null;
    });
  }

  document.querySelectorAll('[data-touch]').forEach((button) => {
    const action = button.getAttribute('data-touch');
    if (action === 'view' || action === 'mode' || action === 'rth') {
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (state.mode !== 'pilot') return;
        if (action === 'view') pilot.toggleView();
        else if (action === 'mode') pilot.cycleFlightMode();
        else pilot.toggleReturnHome();
        updateInterface();
      });
      return;
    }

    const down = (event) => {
      if (state.mode !== 'pilot') return;
      event.preventDefault();
      event.stopPropagation();
      button.classList.add('is-active');
      if (action === 'up') touchAxes.vertical = 1;
      else if (action === 'down') touchAxes.vertical = -1;
      else if (action === 'boost') touchAxes.boost = true;
      syncPilotAxes();
    };
    const up = () => {
      button.classList.remove('is-active');
      if (action === 'up' && touchAxes.vertical > 0) touchAxes.vertical = 0;
      else if (action === 'down' && touchAxes.vertical < 0) touchAxes.vertical = 0;
      else if (action === 'boost') touchAxes.boost = false;
      syncPilotAxes();
    };
    button.addEventListener('pointerdown', down);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('pointerleave', up);
  });
}

function bindAltitudeControl() {
  if (!els.altTrack) return;
  let dragging = false;
  const apply = (event) => {
    const rect = els.altTrack.getBoundingClientRect();
    const ratio = clamp(1 - (event.clientY - rect.top) / rect.height, 0, 1);
    pilot.setAltitudeAgl(SLIDER_MIN_AGL + ratio * (SLIDER_MAX_AGL - SLIDER_MIN_AGL));
    updateInterface();
  };
  els.altTrack.addEventListener('pointerdown', (event) => {
    if (state.mode !== 'pilot') return;
    event.preventDefault();
    event.stopPropagation();
    dragging = true;
    els.altTrack.setPointerCapture?.(event.pointerId);
    apply(event);
  });
  els.altTrack.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    event.preventDefault();
    event.stopPropagation();
    apply(event);
  });
  for (const type of ['pointerup', 'pointercancel']) {
    els.altTrack.addEventListener(type, (event) => {
      dragging = false;
      event.stopPropagation();
    });
  }
  // Step buttons: one 5 m step per press, repeating while held.
  const bindStep = (button, delta) => {
    if (!button) return;
    let timer = null;
    const stop = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const step = () => {
      if (state.mode !== 'pilot') return;
      pilot.adjustAltitude(delta);
      updateInterface();
    };
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      step();
      stop();
      timer = setTimeout(function repeat() {
        step();
        timer = setTimeout(repeat, 110);
      }, 360);
    });
    for (const type of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) {
      button.addEventListener(type, stop);
    }
    // Keyboard activation (Enter / Space on a focused button).
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (event.detail === 0) step();
    });
  };
  bindStep(els.altUpBtn, ALTITUDE_STEP);
  bindStep(els.altDownBtn, -ALTITUDE_STEP);
  els.altModeBtn?.addEventListener('click', (event) => {
    event.stopPropagation();
    if (state.mode === 'pilot') pilot.toggleAltitudeMode();
    updateInterface();
  });
  els.altLandBtn?.addEventListener('click', (event) => {
    event.stopPropagation();
    if (state.mode === 'pilot') pilot.land();
    updateInterface();
  });
  els.altitudeControl?.addEventListener('pointerdown', (event) => event.stopPropagation());
}

function addEvents() {
  bindAltitudeControl();
  let lastPageStep = 0;
  let wheelAccum = 0;
  window.addEventListener('resize', onResize);

  window.addEventListener('keydown', (event) => {
    const code = event.code;
    const movementCodes = new Set([
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
      'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
      'ShiftLeft', 'ShiftRight',
    ]);

    if (code === 'Space') {
      event.preventDefault();
      if (!event.repeat) togglePause();
      return;
    }

    if (code === 'PageUp' || code === 'PageDown') {
      if (state.mode === 'pilot') {
        event.preventDefault();
        // One 5 m step per press; held keys repeat at a steady 9 steps per second.
        const now = performance.now();
        if (!event.repeat || now - lastPageStep > 110) {
          lastPageStep = now;
          pilot.adjustAltitude(code === 'PageUp' ? ALTITUDE_STEP : -ALTITUDE_STEP);
          updateInterface();
        }
      }
      return;
    }

    if (movementCodes.has(code)) {
      if (state.mode === 'pilot') event.preventDefault();
      heldKeys.add(code);
      syncPilotAxes();
      return;
    }

    if (event.repeat) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    if (code === 'KeyF') {
      event.preventDefault();
      enterPilot({ requestLock: !state.touchDevice });
    } else if (code === 'KeyC') {
      event.preventDefault();
      returnToAutopilot();
    } else if (code === 'KeyV') {
      if (state.mode === 'pilot') {
        pilot.toggleView();
        updateInterface();
      }
    } else if (code === 'KeyX') {
      if (state.mode === 'pilot') {
        pilot.cycleFlightMode();
        updateInterface();
      }
    } else if (code === 'KeyT') {
      if (state.mode === 'pilot') {
        pilot.toggleAltitudeMode();
        updateInterface();
      }
    } else if (code === 'KeyL') {
      if (state.mode === 'pilot') {
        pilot.land();
        updateInterface();
      }
    } else if (code === 'KeyG') {
      if (state.mode === 'pilot') {
        pilot.toggleReturnHome();
        updateInterface();
      }
    } else if (code === 'KeyH') {
      hideUi();
    } else if (code === 'KeyR') {
      if (state.mode === 'cinematic') restart();
    }
  });

  window.addEventListener('keyup', (event) => {
    if (heldKeys.delete(event.code)) syncPilotAxes();
  });

  window.addEventListener('wheel', (event) => {
    if (state.mode !== 'pilot' || state.paused) return;
    event.preventDefault();
    // 5 m per wheel notch (100 px of scroll); trackpads accumulate.
    const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 400 : 1;
    wheelAccum += event.deltaY * unit;
    const steps = Math.trunc(wheelAccum / 100);
    if (steps === 0) return;
    wheelAccum -= steps * 100;
    pilot.adjustAltitude(-steps * ALTITUDE_STEP);
    updateInterface();
  }, { passive: false });

  window.addEventListener('pointermove', (event) => {
    clearTimeout(idleTimer);
    document.body.classList.remove('ui-idle');
    idleTimer = window.setTimeout(() => document.body.classList.add('ui-idle'), 2600);

    if (event.pointerType === 'touch') return;
    if (state.mode === 'pilot') {
      if (state.pointerLocked) {
        if (performance.now() < state.ignoreLookUntil) return;
        pilot.addLook(clamp(event.movementX, -90, 90), clamp(event.movementY, -90, 90));
      } else if (dragLook) {
        pilot.addLook(clamp(event.clientX - dragLastX, -90, 90), clamp(event.clientY - dragLastY, -90, 90));
        dragLastX = event.clientX;
        dragLastY = event.clientY;
      }
    } else if (state.mode === 'cinematic' && flight) {
      const x = (event.clientX / window.innerWidth) * 2 - 1;
      const y = (event.clientY / window.innerHeight) * 2 - 1;
      flight.setPointer(x, y);
    }
  });

  window.addEventListener('pointerdown', (event) => {
    if (event.target.closest('button, a, .touch-stick, .touch-look, .touch-actions')) return;
    els.hint.classList.add('is-gone');

    if (state.mode === 'pilot' && event.pointerType === 'touch') {
      touchLookId = event.pointerId;
      touchLookX = event.clientX;
      touchLookY = event.clientY;
      return;
    }

    if (state.mode === 'pilot' && event.pointerType !== 'touch') {
      dragLook = true;
      dragLastX = event.clientX;
      dragLastY = event.clientY;
      if (!state.pointerLocked) requestPointerLock();
    }
  });

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'touch' || event.pointerId !== touchLookId) return;
    const dx = event.clientX - touchLookX;
    const dy = event.clientY - touchLookY;
    touchLookX = event.clientX;
    touchLookY = event.clientY;
    pilot.addLook(dx, dy, 0.0034);
  });

  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, (event) => {
      dragLook = false;
      if (event.pointerId === touchLookId) touchLookId = null;
    });
  }

  document.addEventListener('pointerlockchange', () => {
    state.pointerLocked = document.pointerLockElement === renderer.domElement;
    if (state.pointerLocked) {
      state.hasLooked = true;
      state.ignoreLookUntil = performance.now() + 320;
      if (pilot) {
        pilot.targetYaw = pilot.yaw;
        pilot.targetPitch = pilot.pitch;
      }
      document.body.classList.remove('pointer-free');
    }
    updateInterface();
  });

  document.addEventListener('pointerlockerror', () => {
    state.pointerLocked = false;
    if (state.mode === 'pilot' && !state.touchDevice) document.body.classList.add('pointer-free');
  });

  els.modeToggle.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (state.mode === 'cinematic') enterPilot({ requestLock: !state.touchDevice });
    else if (state.mode === 'pilot') returnToAutopilot();
  });

  els.viewToggle.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (state.mode === 'pilot') {
      pilot.toggleView();
      updateInterface();
    }
  });

  els.modeCycle.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (state.mode === 'pilot') {
      pilot.cycleFlightMode();
      updateInterface();
    }
  });

  els.rthToggle.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (state.mode === 'pilot') {
      pilot.toggleReturnHome();
      updateInterface();
    }
  });

  els.pauseToggle.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    togglePause();
  });

  setUpTouchControls();

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      state.wasPlayingBeforeHide = !state.paused;
      if (!state.paused) togglePause(true);
    } else if (state.wasPlayingBeforeHide) {
      togglePause(false);
      lastNow = performance.now() / 1000;
    }
  });

  showHint(CINEMATIC_HINT, 11500);
}

async function init() {
  try {
    createRenderer();
  } catch (error) {
    console.error(error);
    els.loader.classList.add('is-hidden');
    els.webglError.hidden = false;
    return;
  }

  try {
    await buildWorld();
    addEvents();
  } catch (error) {
    console.error(error);
    els.loaderStatus.textContent = 'SIGNAL LOST';
    els.loaderPct.textContent = '--';
    els.webglError.hidden = false;
  }

  window.__ALPINE__ = {
    get camera() { return camera; },
    get renderer() { return renderer; },
    get terrain() { return terrain; },
    get forest() { return forest; },
    get village() { return village; },
    get water() { return water; },
    get ranges() { return ranges; },
    get sky() { return sky; },
    get clouds() { return clouds; },
    get snow() { return snow; },
    get bloom() { return bloomPass; },
    get scene() { return scene; },
    get composer() { return composer; },
    get flight() { return flight; },
    get pilot() { return pilot; },
    get drone() { return drone; },
    get navHud() { return navHud; },
    loadTimings,
    get state() { return state; },
    set bloomStrength(value) { bloomPass.strength = value; },
    set exposure(value) { renderer.toneMappingExposure = value; },
    setTime(seconds) {
      forceCinematic();
      state.filmTime = clamp(seconds, 0, CYCLE - 0.001);
      state.worldTime = state.filmTime;
      lastNow = performance.now() / 1000;
      updateScene(0);
      updateInterface();
      composer.render();
    },
    enterPilot: (options = {}) => enterPilot(options),
    returnToAutopilot,
    updateInterface,
    // Advance the simulation by a fixed step (used by automated flight tests).
    step(dt = 1 / 60) {
      state.worldTime += dt;
      updateScene(dt);
      updateInterface();
    },
    togglePause,
    toggleView: () => {
      if (state.mode === 'pilot') {
        pilot.toggleView();
        updateInterface();
      }
    },
    pause: () => togglePause(true),
    play: () => togglePause(false),
    restart,
    setQuality(ratio) {
      state.autoQuality = false;
      applyQuality(ratio);
    },
    allowAdaptiveQuality() {
      state.autoQuality = true;
    },
  };
}

init();
