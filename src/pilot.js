import * as THREE from 'three';
import { clamp, smoothstep } from './noise.js';
import { HOME, LAKE, riverCenterX, riverWaterY } from './valley-config.js';

export const WORLD_CENTER = new THREE.Vector2(0, -200);
export const AIRSPACE_RADIUS = 2700;
export const CEILING_HEIGHT = 1380;

// Vertical control limits shared with the HUD.
export const MIN_AGL = 5;
export const MAX_AGL = 620;
export const SLIDER_MIN_AGL = 5;
export const SLIDER_MAX_AGL = 250;
export const ALTITUDE_STEP = 5;
export const LANDED_HEIGHT = 0.3;

const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, -1);
const RIGHT = new THREE.Vector3(1, 0, 0);
const MAX_PITCH = 1.34;

const LAKE_COS = Math.cos(LAKE.rot);
const LAKE_SIN = Math.sin(LAKE.rot);
const LAKE_REACH2 = 1.08 * 1.08;
const RIVER_HALF_WIDTH = 13;

// Vertical controller.
const KP = 2.6;                // 1/s   residual altitude error -> climb rate
const FLOOR_GAIN = 5;          // 1/s   clearance deficit -> climb rate
const SOFT_MARGIN = 6;         // m     clearance below which the floor starts to push
const HARD_MIN = 1.1;          // m     last-resort body clearance above the surface
const HOLD_MIN_CLEARANCE = 6;  // m     ALT HOLD keeps this much over rising ground
const TRACK_ACCEL = 0.4;       // share of the airframe acceleration used for altitude tracking
const LOOK_WEIGHTS = [0.34, 0.22, 0.18, 0.14, 0.12];
const PROFILE_MAX = 32;

function shortestDelta(from, to) {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function damp(current, target, lambda, dt) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

// Critically damped approach with a speed cap: the velocity it starts and
// stops with is continuous, so a jump in the target never snaps.
function smoothDamp(current, target, state, key, smoothTime, maxSpeed, dt) {
  const omega = 2 / smoothTime;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const maxChange = maxSpeed * smoothTime;
  const change = clamp(current - target, -maxChange, maxChange);
  const goal = current - change;
  const temp = (state[key] + omega * change) * dt;
  state[key] = (state[key] - omega * temp) * exp;
  let output = goal + (change + temp) * exp;
  if ((target - current > 0) === (output > target)) {
    output = target;
    state[key] = 0;
  }
  return output;
}

// Move a command toward a target with a speed cap and a braking curve, so the
// command never asks for more acceleration than the drone can give.
function approach(current, target, state, key, vMax, aMax, dt) {
  const err = target - current;
  const vWant = Math.sign(err) * Math.min(vMax, Math.sqrt(2 * aMax * 0.9 * Math.abs(err)), 2 * Math.abs(err));
  state[key] += clamp(vWant - state[key], -aMax * dt, aMax * dt);
  return current + state[key] * dt;
}

export class Pilot {
  constructor({ camera, terrain, drone }) {
    this.camera = camera;
    this.terrain = terrain;
    this.drone = drone;

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.targetYaw = 0;
    this.targetPitch = 0;
    this.yawRate = 0;
    this.boostAmount = 0;
    this.viewSpeed = 0;
    this.view = 'fpv';
    this.controlEnabled = true;
    this.flightMode = 'sport';
    this.flightModes = {
      cine: { label: 'CINE', speed: 22, strafe: 14, vertical: 10, accel: 12, drag: 1.25 },
      sport: { label: 'SPORT', speed: 52, strafe: 30, vertical: 18, accel: 24, drag: 0.8 },
      turbo: { label: 'TURBO', speed: 92, strafe: 46, vertical: 26, accel: 40, drag: 0.45 },
    };
    this.rthActive = false;
    this.rthDistance = 0;
    this.rthCruiseY = 0;
    this.home = new THREE.Vector3(HOME.x, 0, HOME.z);
    this.home.altitude = HOME.altitude;

    this.input = {
      forward: 0,
      strafe: 0,
      vertical: 0,
      yaw: 0,
      boost: false,
    };

    this.warning = '';
    this.warningTime = 0;
    this.agl = 0;
    this.groundHeight = 0;
    this.surfaceHeight = 0;
    this.heading = 0;
    this.speedKmh = 0;
    this.verticalSpeed = 0;
    this.insideAirspace = true;

    // Altitude is held by a target instead of raw thrust. Terrain-follow keeps
    // a stable height above the ground; ALT HOLD keeps an absolute altitude.
    this.altitudeMode = 'terrain';
    this.targetAgl = 30;        // selected height above ground (terrain mode)
    this.targetAltitude = 0;    // selected absolute altitude (hold mode)
    this.landing = null;        // { phase: 'descend' | 'landed', resumeAgl }
    this.verticalState = 'holding';
    this.floorActive = false;
    this.floorDeficit = 0;
    this.speedScale = 1;
    this.altitudeError = 0;

    // The command is what the drone tracks; it glides toward the selected
    // target so every slider, wheel or key change becomes a smooth move.
    this._cmd = { agl: 30, aglVel: 0, alt: 0, altVel: 0, rth: 0, rthVel: 0, ground: 0, groundVel: 0, rawRate: 0 };
    this._prevRaw = 0;
    this._prevG0 = 0;
    this._hAccel = { x: 0, z: 0 };
    this._look = { yawVel: 0, pitchVel: 0 };
    this._profile = new Float32Array(PROFILE_MAX);
    this._yawInput = 0;
    this._refInit = false;
    this._floorBlend = 1;
    this._vyAccel = 0;
    this._throttle = 1;
    this._bodyPitch = 0;
    this._chaseLift = 0;

    this._flatForward = new THREE.Vector3(0, 0, -1);
    this._flatRight = new THREE.Vector3(1, 0, 0);
    this._homeTarget = new THREE.Vector3();
    this._desiredVelocity = new THREE.Vector3();
    this._viewQuat = new THREE.Quaternion();
    this._bodyQuat = new THREE.Quaternion();
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._bodyEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._chasePosition = new THREE.Vector3();
    this._chaseTarget = new THREE.Vector3();
    this._chaseInitialised = false;
    this._tmp = new THREE.Vector3();
    this._tmp2 = new THREE.Vector3();
    this._tmp3 = new THREE.Vector3();
    this._time = 0;

    this.shadowTexture = this.createShadowTexture();
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 3.4),
      new THREE.MeshBasicMaterial({
        map: this.shadowTexture,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        color: new THREE.Color('#0b1118'),
      })
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.visible = false;
    this.shadow.renderOrder = 3;
    if (drone.group.parent) drone.group.parent.add(this.shadow);
  }

  createShadowTexture() {
    const size = 96;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255,255,255,0.9)');
    gradient.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.NoColorSpace;
    return texture;
  }

  // Terrain plus the lake ice and the river surface, so the drone never sinks
  // through water and can land on it.
  surfaceHeightAt(x, z) {
    const h = this.terrain.sampleHeight(x, z);
    const dx = x - LAKE.x;
    const dz = z - LAKE.z;
    const lx = dx * LAKE_COS - dz * LAKE_SIN;
    const lz = dx * LAKE_SIN + dz * LAKE_COS;
    if ((lx / LAKE.rx) ** 2 + (lz / LAKE.rz) ** 2 < LAKE_REACH2) {
      const ice = LAKE.waterLevel + 0.06;
      if (ice > h) return ice;
    }
    if (z > -900 && z < 1080 && Math.abs(x - riverCenterX(z)) < RIVER_HALF_WIDTH) {
      const water = riverWaterY(z);
      if (water > h) return water;
    }
    return h;
  }

  updateShadow() {
    if (!this.shadow) return;
    const ground = this.surfaceHeightAt(this.position.x, this.position.z);
    const dx = (this.surfaceHeightAt(this.position.x + 3, this.position.z) - this.surfaceHeightAt(this.position.x - 3, this.position.z)) / 6;
    const dz = (this.surfaceHeightAt(this.position.x, this.position.z + 3) - this.surfaceHeightAt(this.position.x, this.position.z - 3)) / 6;
    const slope = 1 / Math.hypot(dx, 1, dz);
    this.shadow.position.set(this.position.x, ground + 0.6, this.position.z);
    this.shadow.visible = slope > 0.72 && this.view === 'chase';
    const fade = 1 - smoothstep(25, 180, this.agl);
    const scale = 0.8 + Math.min(this.agl, 120) * 0.007;
    this.shadow.scale.setScalar(scale);
    this.shadow.material.opacity = 0.24 * fade;
  }

  startFromCamera(camera) {
    this.position.copy(camera.position);
    const direction = new THREE.Vector3();
    camera.getWorldDirection(direction);
    this.yaw = Math.atan2(-direction.x, -direction.z);
    this.pitch = clamp(Math.asin(clamp(direction.y, -1, 1)), -MAX_PITCH, MAX_PITCH);
    this.targetYaw = this.yaw;
    this.targetPitch = this.pitch;
    this.roll = 0;
    this.yawRate = 0;
    this.velocity.set(0, 0, 0);
    this.rthActive = false;
    this.input.forward = 0;
    this.input.strafe = 0;
    this.input.vertical = 0;
    this.input.boost = false;
    this.view = 'fpv';
    this.drone.group.visible = false;
    this._chaseInitialised = false;
    this.warning = '';
    this.warningTime = 0;
    this.groundHeight = this.surfaceHeightAt(this.position.x, this.position.z);
    this.surfaceHeight = this.groundHeight;
    this.agl = this.position.y - this.groundHeight;
    this.altitudeMode = 'terrain';
    this.landing = null;
    this.verticalState = 'holding';
    this.targetAgl = clamp(this.agl, MIN_AGL, MAX_AGL);
    this.targetAltitude = this.position.y;
    this._cmd.agl = this.targetAgl;
    this._cmd.aglVel = 0;
    this._cmd.alt = this.position.y;
    this._cmd.altVel = 0;
    this._refInit = false;
    this._floorBlend = 1;
    this._vyAccel = 0;
    this._hAccel.x = 0;
    this._hAccel.z = 0;
    this._look.yawVel = 0;
    this._look.pitchVel = 0;
    this._yawInput = 0;
    this._bodyPitch = 0;
    this._throttle = 1;
    this.updateCamera(0, 0);
  }

  setAltitudeAgl(value) {
    if (this.landing) this.cancelLanding();
    this.targetAgl = clamp(value, MIN_AGL, MAX_AGL);
    if (this.altitudeMode === 'hold') {
      this.targetAltitude = clamp(this.surfaceHeight + this.targetAgl, this.surfaceHeight + MIN_AGL, CEILING_HEIGHT);
      this.setWarning(`ALTITUDE · ${Math.round(this.targetAltitude)} M`, 1.0);
    } else {
      this.setWarning(`ALTITUDE · ${Math.round(this.targetAgl)} M AGL`, 1.0);
    }
  }

  adjustAltitude(delta) {
    if (this.landing) this.cancelLanding();
    if (this.altitudeMode === 'terrain') {
      this.targetAgl = clamp(this.targetAgl + delta, MIN_AGL, MAX_AGL);
      this.setWarning(`ALTITUDE · ${Math.round(this.targetAgl)} M AGL`, 1.0);
    } else {
      this.targetAltitude = clamp(this.targetAltitude + delta, this.surfaceHeight + MIN_AGL, CEILING_HEIGHT);
      this.targetAgl = this.targetAltitude - this.surfaceHeight;
      this.setWarning(`ALTITUDE · ${Math.round(this.targetAltitude)} M`, 1.0);
    }
  }

  toggleAltitudeMode() {
    if (this.landing) this.cancelLanding();
    if (this.altitudeMode === 'terrain') {
      this.altitudeMode = 'hold';
      this.targetAltitude = this.position.y;
      this._cmd.alt = this.position.y;
      this._cmd.altVel = 0;
      this.setWarning('ALT HOLD · FIXED ALTITUDE', 1.6);
    } else {
      this.altitudeMode = 'terrain';
      this.targetAgl = clamp(this.agl, MIN_AGL, MAX_AGL);
      this._cmd.agl = clamp(this.agl, LANDED_HEIGHT, MAX_AGL);
      this._cmd.aglVel = 0;
      this.setWarning('TERRAIN FOLLOW · CONSTANT HEIGHT ABOVE GROUND', 1.6);
    }
  }

  land() {
    if (this.landing) {
      this.cancelLanding();
      return;
    }
    this.landing = { phase: 'descend', resumeAgl: Math.max(MIN_AGL, this.targetAgl) };
    this.altitudeMode = 'terrain';
    this.rthActive = false;
    this.setWarning('AUTO LAND · DESCENDING', 2.0);
  }

  cancelLanding() {
    if (!this.landing) return;
    const resume = this.landing.resumeAgl;
    this.landing = null;
    this.altitudeMode = 'terrain';
    this.targetAgl = resume;
    this._cmd.agl = clamp(this.agl, LANDED_HEIGHT, MAX_AGL);
    this._cmd.aglVel = 0;
    // Ease the clearance floor back in so the take-off has no first-frame jump.
    this._floorBlend = 0;
    this._vyAccel = 0;
    this.setWarning('TAKE OFF · CLIMBING', 1.4);
  }

  get modeLabel() {
    return this.flightModes[this.flightMode].label;
  }

  setFlightMode(mode) {
    if (!this.flightModes[mode]) return;
    this.flightMode = mode;
    this.setWarning(`FLIGHT MODE · ${this.flightModes[mode].label}`, 1.2);
  }

  cycleFlightMode() {
    const order = ['cine', 'sport', 'turbo'];
    this.setFlightMode(order[(order.indexOf(this.flightMode) + 1) % order.length]);
  }

  computeReturnAltitude() {
    let maxTerrain = this.surfaceHeightAt(this.home.x, this.home.z);
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const x = THREE.MathUtils.lerp(this.position.x, this.home.x, t);
      const z = THREE.MathUtils.lerp(this.position.z, this.home.z, t);
      maxTerrain = Math.max(maxTerrain, this.surfaceHeightAt(x, z));
    }
    const homeY = this.surfaceHeightAt(this.home.x, this.home.z) + this.home.altitude;
    return Math.max(homeY + 14, maxTerrain + 58, this.position.y);
  }

  toggleReturnHome(force) {
    this.rthActive = typeof force === 'boolean' ? force : !this.rthActive;
    if (this.rthActive) {
      if (this.landing) this.cancelLanding();
      this.rthCruiseY = this.computeReturnAltitude();
      this._cmd.rth = this.position.y;
      this._cmd.rthVel = 0;
      this.rthDistance = Math.hypot(this.position.x - this.home.x, this.position.z - this.home.z);
      this.setWarning('RETURN TO HOME', 2.2);
    }
    return this.rthActive;
  }

  setView(view) {
    this.view = view === 'chase' ? 'chase' : 'fpv';
    this.drone.group.visible = this.view === 'chase' && this.controlEnabled;
    this._chaseInitialised = false;
    this._chaseLift = 0;
  }

  toggleView() {
    this.setView(this.view === 'fpv' ? 'chase' : 'fpv');
  }

  setInput(partial) {
    Object.assign(this.input, partial);
    this.input.forward = clamp(this.input.forward, -1, 1);
    this.input.strafe = clamp(this.input.strafe, -1, 1);
    this.input.vertical = clamp(this.input.vertical, -1, 1);
    this.input.yaw = clamp(this.input.yaw, -1, 1);
  }

  addLook(dx, dy, sensitivity = 0.0019) {
    this.targetYaw -= dx * sensitivity;
    this.targetPitch = clamp(this.targetPitch - dy * sensitivity, -MAX_PITCH, MAX_PITCH);
  }

  setWarning(text, time = 1.6) {
    this.warning = text;
    this.warningTime = Math.max(this.warningTime, time);
  }

  clampToAirspace() {
    const dx = this.position.x - WORLD_CENTER.x;
    const dz = this.position.z - WORLD_CENTER.y;
    const distance = Math.hypot(dx, dz);
    if (distance > AIRSPACE_RADIUS) {
      const scale = AIRSPACE_RADIUS / distance;
      this.position.x = WORLD_CENTER.x + dx * scale;
      this.position.z = WORLD_CENTER.y + dz * scale;
      const nx = dx / distance;
      const nz = dz / distance;
      const outward = this.velocity.x * nx + this.velocity.z * nz;
      if (outward > 0) {
        this.velocity.x -= nx * outward;
        this.velocity.z -= nz * outward;
      }
      this.insideAirspace = false;
      this.setWarning('AIRSPACE LIMIT');
    } else {
      this.insideAirspace = true;
    }

    if (this.position.y > CEILING_HEIGHT) {
      this.position.y = CEILING_HEIGHT;
      if (this.velocity.y > 0) this.velocity.y = 0;
      this.setWarning('CEILING');
    }
  }

  // Last-resort contact handling. The altitude tracker normally keeps the drone
  // clear, so this only runs when flying straight into a face: the drone slides
  // along the surface instead of stopping dead.
  resolveContact(ground) {
    const min = this.landing
      ? LANDED_HEIGHT
      : LANDED_HEIGHT + (HARD_MIN - LANDED_HEIGHT) * this._floorBlend;
    const floor = ground + min;
    if (this.position.y >= floor) return;
    this.position.y = floor;
    const e = 2.5;
    const gx = (this.surfaceHeightAt(this.position.x + e, this.position.z) - this.surfaceHeightAt(this.position.x - e, this.position.z)) / (2 * e);
    const gz = (this.surfaceHeightAt(this.position.x, this.position.z + e) - this.surfaceHeightAt(this.position.x, this.position.z - e)) / (2 * e);
    const len = Math.hypot(gx, 1, gz);
    const nx = -gx / len;
    const ny = 1 / len;
    const nz = -gz / len;
    const into = this.velocity.x * nx + this.velocity.y * ny + this.velocity.z * nz;
    if (into < 0) {
      this.velocity.x -= nx * into;
      this.velocity.y -= ny * into;
      this.velocity.z -= nz * into;
    }
    if (!this.landing) this.setWarning('TERRAIN PULL-UP', 1.1);
  }

  // Vertical channel: builds the altitude reference from the ground profile
  // ahead of the drone and tracks it with a feed-forward + braking-curve law.
  updateVertical(dt, mode) {
    const x = this.position.x;
    const y = this.position.y;
    const z = this.position.z;
    const speedH = Math.hypot(this.velocity.x, this.velocity.z);
    const moving = speedH > 0.5;
    const dirX = moving ? this.velocity.x / speedH : 0;
    const dirZ = moving ? this.velocity.z / speedH : 0;
    const vTrack = mode.vertical * 2.0;   // terrain-induced climb limit
    const vDesc = mode.vertical * 3.0;    // terrain-induced descent limit: drops are followed down
    const vClimb = mode.vertical * 1.6;   // sustainable climb rate used for planning
    const accelFull = mode.accel * (1 + this.boostAmount * 0.35);
    const aTrack = accelFull * TRACK_ACCEL;
    const aPlan = aTrack * 0.75;          // acceleration a pilot-commanded target change may use
    const aGround = aTrack * 0.35;        // acceleration the ground reference may use: the drone
                                          // flies through small bumps instead of bobbing over them
    const jerk = mode.accel * 2.5;
    const cmd = this._cmd;

    const g0 = this.surfaceHeightAt(x, z);

    if (this.landing) {
      // Auto-land: descend at a rate that falls with height, so the last
      // metres are slow and the touchdown is soft.
      const height = Math.max(0, y - g0 - LANDED_HEIGHT);
      if (this.landing.phase === 'landed') {
        this.velocity.y = 0;
        this.position.y = g0 + LANDED_HEIGHT;
        this.altitudeError = 0;
        this.floorActive = false;
        this.floorDeficit = 0;
        this.speedScale = 1;
        this.verticalState = 'landed';
        this._refInit = false;
        this._vyAccel = 0;
        return;
      }
      // Moving fast: descend no faster than the horizontal braking can keep
      // up with, so the drone is down to walking pace before the last metres.
      const fast = smoothstep(2, 8, speedH);
      const cap = mode.vertical * 0.75 * (1 - fast) + (2.5 + Math.max(0, speedH - 8) * 0.22) * fast;
      const rate = clamp(height * 0.55, 0.3, cap);
      const groundRate = moving ? (this.surfaceHeightAt(x + dirX * 2, z + dirZ * 2) - this.surfaceHeightAt(x - dirX * 2, z - dirZ * 2)) / 4 * speedH : 0;
      const vyCmd = clamp(groundRate - rate, -vTrack, 2);
      // Feed-forward the profile's own deceleration so the last metres are
      // not reached with speed left over.
      const aCmd = clamp((vyCmd - this.velocity.y) * 6 - 0.55 * vyCmd, -aTrack, aTrack);
      this._vyAccel += clamp(aCmd - this._vyAccel, -jerk * dt, jerk * dt);
      this.velocity.y += this._vyAccel * dt;
      this.altitudeError = -height;
      this.floorActive = false;
      this.floorDeficit = 0;
      this.speedScale = 1;
      this.verticalState = 'landing';
      if (height <= 0.02 && Math.abs(this.velocity.y) < 0.8) {
        this.landing.phase = 'landed';
        this.verticalState = 'landed';
        this.position.y = g0 + LANDED_HEIGHT;
        this.velocity.y = 0;
        this._vyAccel = 0;
        this.setWarning('LANDED · PRESS L TO TAKE OFF', 4.0);
      }
      return;
    }

    this._floorBlend = damp(this._floorBlend, 1, 1.4, dt);
    this.speedScale = 1;

    // Ground profile along the predicted path. The reference is a weighted
    // mean of the ground ahead, so it anticipates ridges and drops; the mean
    // of a steady slope is the ground under the drone, so slopes cost nothing.
    const lookDist = clamp(speedH * 1.5, 0, 110);
    let gSum = 0;
    for (let i = 0; i <= 4; i++) {
      const d = lookDist * (i / 4);
      gSum += this.surfaceHeightAt(x + dirX * d, z + dirZ * d) * LOOK_WEIGHTS[i];
    }
    const dip = clamp(cmd.agl * 0.35, 1.5, 12);
    const gRaw = Math.max(gSum, g0 - dip);

    // Clearance floor, sampled densely: the lowest altitude from which the
    // drone can still out-climb the terrain ahead. On a steady slope it is
    // just the soft margin; before a wall it starts pushing early.
    const softTarget = clamp(Math.min(SOFT_MARGIN, cmd.agl * 0.5), 1.5, SOFT_MARGIN);
    const soft = LANDED_HEIGHT + 0.3 + (softTarget - LANDED_HEIGHT - 0.3) * this._floorBlend;
    const v0 = this.velocity.y;
    const target = this.rthActive || this.altitudeMode === 'hold'
      ? Math.max(this.agl, HOLD_MIN_CLEARANCE)
      : this.targetAgl;
    let floorY = g0 + soft;
    let reach = g0 + soft - y;
    if (moving) {
      const horizon = clamp(speedH * 2.0, 12, 120);
      const n = Math.min(PROFILE_MAX - 1, Math.max(3, Math.ceil(horizon / 4)));
      const step = horizon / n;
      const profile = this._profile;
      profile[0] = g0;
      let riseRate = 0;
      let dropRate = 0;
      let stepRate = 0;
      for (let i = 1; i <= n; i++) {
        const d = step * i;
        const t = d / speedH;
        const g = this.surfaceHeightAt(x + dirX * d, z + dirZ * d);
        // Lowest altitude from which the drone can still clear this point,
        // given its climb rate and a share of its acceleration.
        const plan = g + soft - (v0 * t + 0.3 * accelFull * t * t);
        if (plan > floorY) floorY = plan;
        const local = ((g - profile[i - 1]) / step) * speedH;
        if (local > stepRate) stepRate = local;
        profile[i] = g;
        const r = g + soft - (y + v0 * t + 0.5 * accelFull * t * t);
        if (r > reach) reach = r;
        if (d >= 8) {
          const rate = (g - g0) / t;
          if (rate > riseRate) riseRate = rate;
          if (-rate > dropRate) dropRate = -rate;
        }
      }
      // Roughness: how far the ground departs from its local mean.
      let rough = 0;
      for (let i = 1; i <= n; i++) {
        const lo = Math.max(0, i - 5);
        const hi = Math.min(n, i + 5);
        let sum = 0;
        for (let k = lo; k <= hi; k++) sum += profile[k];
        const dev = Math.abs(profile[i] - sum / (hi - lo + 1));
        if (dev > rough) rough = dev;
      }
      // Speed planning: never approach terrain faster than the drone can climb
      // over it, follow it down, or absorb its bumps at the selected height.
      const tolRough = Math.max(2.5, target * 0.3);
      if (riseRate > vClimb) this.speedScale = Math.min(this.speedScale, vClimb / riseRate);
      if (stepRate > vClimb * 0.85) this.speedScale = Math.min(this.speedScale, (vClimb * 0.85) / stepRate);
      if (dropRate > vDesc * 0.7) this.speedScale = Math.min(this.speedScale, (vDesc * 0.7) / dropRate);
      if (rough > tolRough) this.speedScale = Math.min(this.speedScale, tolRough / rough);
      this.speedScale = clamp(this.speedScale, 0.12, 1);
    }
    const deficit = floorY - y;
    this.floorDeficit = Math.max(0, deficit);
    const emergency = reach > 2;
    this.floorActive = deficit > 0.5 || emergency;
    // Behind the clearance plan: slow down so there is time to regain it.
    if (deficit > 0) this.speedScale = Math.min(this.speedScale, clamp(1 - deficit / 4, 0.15, 1));

    if (!this._refInit) {
      cmd.ground = gRaw;
      cmd.groundVel = 0;
      cmd.rawRate = 0;
      this._prevRaw = gRaw;
      this._prevG0 = g0;
      this._refInit = true;
    }
    // Rate of the raw ground reference: a mean over ~100 m, so already smooth.
    cmd.rawRate = damp(cmd.rawRate, clamp((gRaw - this._prevRaw) / dt, -vDesc, vTrack), 8, dt);
    this._prevRaw = gRaw;

    const groundRate = clamp((g0 - this._prevG0) / dt, -vDesc, vTrack);
    this._prevG0 = g0;

    let refY;
    let refRate;
    if (this.rthActive) {
      const rthTarget = this.rthDistance > 24 ? this.rthCruiseY : this._homeTarget.y;
      cmd.rth = approach(cmd.rth, rthTarget, cmd, 'rthVel', mode.vertical * 1.3, aPlan, dt);
      refY = cmd.rth;
      refRate = cmd.rthVel;
    } else if (this.altitudeMode === 'terrain') {
      cmd.agl = approach(cmd.agl, this.targetAgl, cmd, 'aglVel', mode.vertical, aPlan, dt);
      // Ground reference: follow the raw profile with a bounded acceleration,
      // so the drone flies through small bumps instead of bobbing over them.
      const want = clamp(cmd.rawRate + 3 * (gRaw - cmd.ground), -vDesc, vTrack);
      cmd.groundVel += clamp(want - cmd.groundVel, -aGround * dt, aGround * dt);
      cmd.ground += cmd.groundVel * dt;
      // The reference may depart from the ground under the drone (to round
      // off crests and to fly through bumps) but never by more than the
      // allowed deviation. When it is riding the bound it moves with the
      // ground, which is what keeps the drone from lagging over a drop.
      if (cmd.ground < g0 - dip) {
        cmd.ground = g0 - dip;
        if (groundRate > cmd.groundVel) cmd.groundVel = groundRate;
      } else if (cmd.ground > g0 + dip) {
        cmd.ground = g0 + dip;
        if (groundRate < cmd.groundVel) cmd.groundVel = groundRate;
      }
      refY = cmd.ground + cmd.agl;
      refRate = cmd.groundVel + cmd.aglVel;
    } else {
      cmd.alt = approach(cmd.alt, this.targetAltitude, cmd, 'altVel', mode.vertical, aPlan, dt);
      refY = cmd.alt;
      refRate = cmd.altVel;
    }

    // Safety reference: whatever the mode, the drone never plans to be lower
    // than it takes to clear the terrain ahead. ALT HOLD and RTH ride up over
    // rising ground at their minimum clearance and settle back afterwards.
    const hold = this.rthActive ? 14 : this.altitudeMode === 'hold' ? HOLD_MIN_CLEARANCE : 0;
    const floorRef = floorY + (hold > soft ? hold - soft : 0);
    const limited = floorRef > refY;
    if (limited) {
      refY = floorRef;
      if (groundRate > refRate) refRate = groundRate;
    }

    // Track the reference: feed-forward its rate, close the residual with a
    // braking curve (fast when far, linear when near), never overshoot.
    const err = refY - y;
    // Gentle acceleration for small corrections, more of the airframe's
    // acceleration when the drone has fallen well behind the reference.
    const aEff = aTrack * (1 + clamp(Math.abs(err) / 20, 0, 1));
    const mag = Math.min(vTrack, Math.sqrt(2 * aEff * 0.8 * Math.abs(err)), KP * Math.abs(err));
    let vyCmd = refRate + Math.sign(err) * mag;
    if (deficit > 0) vyCmd = Math.max(vyCmd, Math.min(mode.vertical * 2.5, deficit * FLOOR_GAIN));
    vyCmd = clamp(vyCmd, -vDesc, Math.max(vTrack, mode.vertical * 2.5));
    if (y > CEILING_HEIGHT - 80 && vyCmd > 0) vyCmd *= clamp((CEILING_HEIGHT - y) / 80, 0, 1);

    // Velocity loop with a jerk limit: acceleration ramps in and out, so the
    // climb never starts or stops with a jolt.
    let aCmd = clamp((vyCmd - this.velocity.y) * 6, -aEff, aEff);
    if (emergency) aCmd = accelFull;
    this._vyAccel += clamp(aCmd - this._vyAccel, -jerk * dt, jerk * dt);
    this.velocity.y = Math.min(this.velocity.y + this._vyAccel * dt, mode.vertical * 3);
    this.altitudeError = err;

    if (this.floorActive || limited) {
      this.verticalState = 'clearance';
    } else if (Math.abs(err) > 0.6 || Math.abs(this.velocity.y) > 0.7) {
      this.verticalState = err > 0 ? 'climbing' : 'descending';
    } else {
      this.verticalState = 'holding';
    }
  }

  update(dt, time) {
    this._time = time;
    if (dt <= 0) {
      this.updateCamera(0, time);
      return;
    }

    const boost = this.input.boost ? 1 : 0;
    this.boostAmount = damp(this.boostAmount, boost, 4.0, dt);

    const manual = Math.abs(this.input.forward) + Math.abs(this.input.strafe) + Math.abs(this.input.vertical) > 0.05;

    this._yawInput = damp(this._yawInput, this.input.yaw, 9, dt);
    this.targetYaw -= this._yawInput * dt * 1.8;

    // Look angles: critically damped smoothing, so the angular velocity is
    // continuous (no snap when the target jumps) and the yaw rate comes from
    // the filter itself instead of a finite difference (no frame-time noise).
    this.yaw = smoothDamp(this.yaw, this.targetYaw, this._look, 'yawVel', this.rthActive ? 0.4 : 0.09, 14, dt);
    this.pitch = smoothDamp(this.pitch, this.targetPitch, this._look, 'pitchVel', 0.1, 14, dt);
    this.yawRate = this._look.yawVel;

    const mode = this.flightModes[this.flightMode];
    const boostMultiplier = 1 + this.boostAmount * 0.24;
    this._euler.set(0, this.yaw, 0, 'YXZ');
    this._flatForward.copy(FORWARD).applyEuler(this._euler).normalize();
    this._flatRight.copy(RIGHT).applyEuler(this._euler).normalize();

    this._desiredVelocity.set(0, 0, 0);

    if (this.rthActive) {
      this._homeTarget.set(
        this.home.x,
        this.surfaceHeightAt(this.home.x, this.home.z) + this.home.altitude,
        this.home.z
      );
      const dx = this._homeTarget.x - this.position.x;
      const dz = this._homeTarget.z - this.position.z;
      const dy = this._homeTarget.y - this.position.y;
      const distance = Math.hypot(dx, dz);
      this.rthDistance = distance;
      if (distance < 14 && Math.abs(dy) < 7) {
        this.rthActive = false;
        this.altitudeMode = 'terrain';
        this.targetAgl = clamp(this.agl, MIN_AGL, MAX_AGL);
        this._cmd.agl = clamp(this.agl, LANDED_HEIGHT, MAX_AGL);
        this._cmd.aglVel = 0;
        this.targetAltitude = this.position.y;
        this._refInit = false;
        this.setWarning('HOME · HOLDING', 2.0);
      } else {
        // Climb to the cruise altitude before crossing ridges, then ease in
        // over home. The heading is left alone at the very end so passing
        // over the home point cannot spin the drone around.
        if (distance > 8) this.targetYaw = this.yaw + shortestDelta(this.yaw, Math.atan2(-dx, -dz));
        const clearToMove = distance < 60 || this.position.y > this.rthCruiseY - 9;
        let autoSpeed = clearToMove ? Math.min(mode.speed * 0.78, Math.max(8, distance * 0.55)) : 0;
        if (distance < 60) autoSpeed = Math.min(autoSpeed, Math.max(1.5, distance * 0.4));
        if (distance > 1.5 && autoSpeed > 0) {
          this._desiredVelocity.set((dx / distance) * autoSpeed, 0, (dz / distance) * autoSpeed);
        }
      }
    } else if (this.landing?.phase !== 'landed') {
      const forwardSpeed = mode.speed * boostMultiplier;
      const strafeSpeed = mode.strafe * boostMultiplier;
      this._desiredVelocity.addScaledVector(this._flatForward, this.input.forward * forwardSpeed);
      this._desiredVelocity.addScaledVector(this._flatRight, this.input.strafe * strafeSpeed);
    }

    if (!this.rthActive && Math.abs(this.input.vertical) > 0.02 && this.landing?.phase !== 'landed') {
      if (this.landing) this.cancelLanding();
      const step = this.input.vertical * mode.vertical * 1.15 * dt;
      if (this.altitudeMode === 'terrain') {
        this.targetAgl = clamp(this.targetAgl + step, MIN_AGL, MAX_AGL);
      } else {
        this.targetAltitude = clamp(this.targetAltitude + step, this.surfaceHeight + MIN_AGL, CEILING_HEIGHT);
        this.targetAgl = this.targetAltitude - this.surfaceHeight;
      }
    }

    // Ease off near the airspace edge instead of hitting a wall.
    const ax = this.position.x - WORLD_CENTER.x;
    const az = this.position.z - WORLD_CENTER.y;
    const aDist = Math.hypot(ax, az);
    const edge = AIRSPACE_RADIUS - aDist;
    if (edge < 160 && aDist > 1) {
      const nx = ax / aDist;
      const nz = az / aDist;
      const outward = this._desiredVelocity.x * nx + this._desiredVelocity.z * nz;
      if (outward > 0) {
        const k = 1 - clamp(edge / 160, 0, 1);
        this._desiredVelocity.x -= nx * outward * k;
        this._desiredVelocity.z -= nz * outward * k;
      }
    }

    this.updateVertical(dt, mode);

    // Too steep to out-climb at this speed: brake so the drone has time to
    // hold its height. Auto-land brakes to walking pace near the ground.
    let speedLimit = Infinity;
    if (!this.landing) speedLimit = mode.speed * boostMultiplier * this.speedScale;
    if (this.landing?.phase === 'descend') {
      const height = Math.max(0, this.position.y - this.surfaceHeightAt(this.position.x, this.position.z) - LANDED_HEIGHT);
      speedLimit = 2 + (mode.speed - 2) * smoothstep(1.5, 30, height);
    }
    const braking = speedLimit < Infinity && Math.hypot(this.velocity.x, this.velocity.z) > speedLimit + 0.5;
    if (speedLimit < Infinity) {
      const want = Math.hypot(this._desiredVelocity.x, this._desiredVelocity.z);
      if (want > speedLimit) this._desiredVelocity.multiplyScalar(speedLimit / want);
    }

    // Horizontal channel: acceleration-limited thrust with real momentum. The
    // acceleration itself ramps in and out (jerk limit), so starts, stops and
    // direction changes are S-curves rather than steps.
    const acceleration = mode.accel * (1 + this.boostAmount * 0.35) * (this.rthActive ? 0.8 : 1);
    const accelLimit = braking ? Math.min(acceleration, mode.accel * 0.5) : acceleration;
    const wantAx = clamp((this._desiredVelocity.x - this.velocity.x) * 8, -accelLimit, accelLimit);
    const wantAz = clamp((this._desiredVelocity.z - this.velocity.z) * 8, -accelLimit, accelLimit);
    const jerkStep = acceleration * 3 * dt;
    this._hAccel.x += clamp(wantAx - this._hAccel.x, -jerkStep, jerkStep);
    this._hAccel.z += clamp(wantAz - this._hAccel.z, -jerkStep, jerkStep);
    this.velocity.x += this._hAccel.x * dt;
    this.velocity.z += this._hAccel.z * dt;

    if (!this.rthActive && !manual && this.landing?.phase !== 'landed') {
      const drag = Math.exp(-dt * mode.drag);
      this.velocity.x *= drag;
      this.velocity.z *= drag;
    }
    const maxSpeed = mode.speed * boostMultiplier * 1.08;
    const speedH = Math.hypot(this.velocity.x, this.velocity.z);
    if (speedH > maxSpeed) {
      this.velocity.x *= maxSpeed / speedH;
      this.velocity.z *= maxSpeed / speedH;
    }
    if (speedH < 0.02 && this._desiredVelocity.lengthSq() < 0.0004) {
      this.velocity.x = 0;
      this.velocity.z = 0;
    }

    const speedFactor = clamp(this.velocity.length() / 58, 0, 1.7);
    const localForwardSpeed = this.velocity.dot(this._flatForward);
    const localStrafeSpeed = this.velocity.dot(this._flatRight);
    const targetRoll = clamp(-localStrafeSpeed * 0.010 - this.yawRate * 0.22, -0.5, 0.5);
    this.roll = damp(this.roll, targetRoll, 3.6, dt);

    // Integrate in short steps so a fast drone cannot skip through a ridge.
    const travel = this.velocity.length() * dt;
    const substeps = clamp(Math.ceil(travel / 6), 1, 8);
    for (let step = 0; step < substeps; step++) {
      this.position.addScaledVector(this.velocity, dt / substeps);
      if (this.landing?.phase !== 'landed') {
        this.resolveContact(this.surfaceHeightAt(this.position.x, this.position.z));
      }
    }
    this.clampToAirspace();

    const ground = this.surfaceHeightAt(this.position.x, this.position.z);
    this.groundHeight = ground;
    this.surfaceHeight = ground;
    this.agl = this.position.y - ground;
    this.heading = ((-this.yaw * 180) / Math.PI + 360) % 360;
    this.speedKmh = this.velocity.length() * 3.6;
    this.verticalSpeed = this.velocity.y;
    this.viewSpeed = damp(this.viewSpeed, speedFactor, 3.2, dt);
    this.rthDistance = Math.hypot(this.position.x - this.home.x, this.position.z - this.home.z);

    if (this.warningTime > 0) {
      this.warningTime -= dt;
      if (this.warningTime <= 0) this.warning = '';
    }

    // Body attitude for the chase view. The gimbal camera is not affected.
    const landed = this.landing?.phase === 'landed';
    const bodyPitchTarget = landed
      ? 0
      : clamp(this.pitch * 0.22 - localForwardSpeed * 0.0075, -0.5, 0.5);
    this._bodyPitch = damp(this._bodyPitch, bodyPitchTarget, 5, dt);
    this._throttle = damp(this._throttle, landed ? 0 : 1, 3, dt);
    this._bodyEuler.set(this._bodyPitch, this.yaw, this.roll, 'YXZ');
    this._bodyQuat.setFromEuler(this._bodyEuler);
    this.drone.group.position.copy(this.position);
    this.drone.group.quaternion.copy(this._bodyQuat);
    this.drone.update(time, this.velocity.length(), this._throttle);
    this.updateShadow();
    this.updateCamera(dt, time);
  }

  updateCamera(dt) {
    if (this.view === 'chase') {
      this._euler.set(0, this.yaw, 0, 'YXZ');
      const flatForward = this._tmp2.copy(FORWARD).applyEuler(this._euler);
      const flatRight = this._tmp3.copy(RIGHT).applyEuler(this._euler);

      const portrait = THREE.MathUtils.clamp(1 + (1 - this.camera.aspect) * 0.82, 1, 1.5);
      const desired = this._tmp
        .copy(this.position)
        .addScaledVector(flatForward, -9.2 * portrait - this.viewSpeed * 1.9)
        .addScaledVector(UP, 2.8 * portrait + this.viewSpeed * 0.65)
        .addScaledVector(flatRight, 0.55);

      // Keep the chase camera above the ridge line behind the drone. The lift
      // is damped so the camera never jumps when the ground rises under it.
      let need = 0;
      for (let i = 1; i <= 4; i++) {
        const t = i / 4;
        const sx = THREE.MathUtils.lerp(this.position.x, desired.x, t);
        const sz = THREE.MathUtils.lerp(this.position.z, desired.z, t);
        const ground = this.surfaceHeightAt(sx, sz) + 3.2;
        if (ground - desired.y > need) need = ground - desired.y;
      }
      if (!this._chaseInitialised) {
        this._chaseLift = need;
        desired.y += need;
        this._chasePosition.copy(desired);
        this._chaseInitialised = true;
      } else {
        this._chaseLift = damp(this._chaseLift, need, need > this._chaseLift ? 12 : 2.0, dt);
        desired.y += this._chaseLift;
        this._chasePosition.lerp(desired, 1 - Math.exp(-dt * 7.0));
      }

      this._chaseTarget
        .copy(this.position)
        .addScaledVector(flatForward, 5.8)
        .addScaledVector(UP, 0.9);

      this.camera.position.copy(this._chasePosition);
      this.camera.up.copy(UP);
      this.camera.lookAt(this._chaseTarget);
      this.camera.fov = damp(this.camera.fov, 57 + (1 - this.camera.aspect) * 12 + this.viewSpeed * 6, 1.6, dt);
    } else {
      // FPV: a fully stabilised gimbal on a rigid mount. No time-based shake,
      // no roll coupling from the airframe, no vertical lag.
      this._euler.set(this.pitch, this.yaw, 0, 'YXZ');
      this._viewQuat.setFromEuler(this._euler);
      this.camera.position.copy(this.position);
      this.camera.quaternion.copy(this._viewQuat);
      this.drone.group.visible = false;
      this.camera.fov = damp(this.camera.fov, 55 + this.viewSpeed * 5, 1.4, dt);
    }

    this.camera.updateProjectionMatrix();
  }

  getTelemetry() {
    return {
      msl: 1480 + this.position.y * 1.8,
      agl: this.agl,
      speed: this.speedKmh,
      verticalSpeed: this.verticalSpeed,
      heading: this.heading,
      warning: this.warning,
      view: this.view,
      boost: this.boostAmount,
      flightMode: this.flightMode,
      modeLabel: this.modeLabel,
      rthActive: this.rthActive,
      homeDistance: this.rthDistance,
      altitudeMode: this.altitudeMode,
      targetAgl: this.targetAgl,
      targetAltitude: this.targetAltitude,
      verticalState: this.verticalState,
      landing: this.landing ? this.landing.phase : null,
      floorActive: this.floorActive,
      speedScale: this.speedScale,
      altitudeError: this.altitudeError,
      position: this.position,
      insideAirspace: this.insideAirspace,
    };
  }
}
