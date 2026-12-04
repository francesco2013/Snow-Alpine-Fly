import * as THREE from 'three';
import { terrainHeight } from './mountains.js';

export const FLIGHT_DURATION = 46;

export const CHAPTERS = [
  { at: 0.0, index: 'CHAPTER I', name: 'FROZEN LAKE' },
  { at: 0.18, index: 'CHAPTER II', name: 'THE VILLAGE' },
  { at: 0.42, index: 'CHAPTER III', name: 'THE FOREST' },
  { at: 0.66, index: 'CHAPTER IV', name: 'THE RIDGE' },
  { at: 0.86, index: 'CHAPTER V', name: 'HIGH PEAKS' },
];

const CAMERA_POINTS = [
  [130, 175, 1470],
  [30, 135, 1300],
  [-65, 105, 1110],
  [-30, 90, 930],
  [80, 78, 780],
  [170, 68, 640],
  [215, 64, 500],
  [190, 68, 380],
  [95, 82, 260],
  [-10, 110, 110],
  [120, 165, -80],
  [300, 245, -330],
  [230, 340, -620],
  [40, 450, -950],
];

const LOOK_POINTS = [
  [-30, 105, 1210],
  [10, 88, 1010],
  [70, 72, 810],
  [140, 60, 640],
  [180, 52, 470],
  [190, 50, 340],
  [150, 56, 200],
  [180, 72, 80],
  [280, 110, -80],
  [380, 150, -260],
  [430, 240, -480],
  [350, 340, -740],
  [180, 450, -1100],
  [0, 620, -1750],
];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export class Flight {
  constructor(camera, terrain = null) {
    this.camera = camera;
    this.terrain = terrain;
    this.duration = FLIGHT_DURATION;
    this.positionCurve = new THREE.CatmullRomCurve3(
      CAMERA_POINTS.map((p) => new THREE.Vector3(...p)),
      false,
      'catmullrom',
      0.5
    );
    this.lookCurve = new THREE.CatmullRomCurve3(
      LOOK_POINTS.map((p) => new THREE.Vector3(...p)),
      false,
      'catmullrom',
      0.5
    );

    this._position = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._tangentA = new THREE.Vector3();
    this._tangentB = new THREE.Vector3();
    this._direction = new THREE.Vector3();
    this.bank = 0;
    this.smoothedHeading = 352;
    this.progress = 0;
    this.chapterIndex = 0;

    this.pointerX = 0;
    this.pointerY = 0;
    this.targetPointerX = 0;
    this.targetPointerY = 0;
    this.lastTime = 0;
  }

  setPointer(x, y) {
    this.targetPointerX = clamp(x, -1, 1);
    this.targetPointerY = clamp(y, -1, 1);
  }

  update(time, dt) {
    this.lastTime = time;
    const t = clamp(time / this.duration, 0, 1);
    this.progress = t;

    this.positionCurve.getPointAt(t, this._position);
    this.lookCurve.getPointAt(t, this._look);

    // Keep the camera a safe distance from the valley floor. The authored path
    // clears it comfortably, so this only matters during a resize or odd frame.
    const ground = this.terrain
      ? this.terrain.sampleHeight(this._position.x, this._position.z)
      : terrainHeight(this._position.x, this._position.z);
    if (this._position.y < ground + 26) this._position.y = ground + 26;

    // Drone-scale movement: a slow hover drift rather than handheld shake.
    this._position.x += Math.sin(time * 0.51 + 0.6) * 0.9 + Math.sin(time * 1.17) * 0.22;
    this._position.y += Math.sin(time * 0.72 + 1.7) * 0.55 + Math.cos(time * 1.63) * 0.12;

    // Bank into the curves, using the change of heading along the spline.
    const ta = clamp(t - 0.003, 0, 1);
    const tb = clamp(t + 0.003, 0, 1);
    this.positionCurve.getTangentAt(ta, this._tangentA);
    this.positionCurve.getTangentAt(tb, this._tangentB);
    const curvature = this._tangentA.z * this._tangentB.x - this._tangentA.x * this._tangentB.z;
    const targetBank = clamp(curvature * 125, -0.075, 0.075);
    this.bank += (targetBank - this.bank) * Math.min(1, dt * 2.2);
    const roll = this.bank + Math.sin(time * 0.24) * 0.0055 + Math.sin(time * 0.57 + 2.0) * 0.0028;

    // Smooth pointer parallax. It is deliberately small: this is still a film.
    this.pointerX += (this.targetPointerX - this.pointerX) * Math.min(1, dt * 2.4);
    this.pointerY += (this.targetPointerY - this.pointerY) * Math.min(1, dt * 2.4);

    this.camera.position.copy(this._position);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this._look);
    this.camera.rotateZ(roll);
    this.camera.rotateY(this.pointerX * 0.035);
    this.camera.rotateX(this.pointerY * 0.018);

    // A slow, almost imperceptible push from wide establishing lens to portrait.
    const lens = 55 - smoothstep(0.08, 1.0, t) * 14.0;
    if (Math.abs(this.camera.fov - lens) > 0.01) {
      this.camera.fov = lens;
      this.camera.updateProjectionMatrix();
    }

    this.camera.getWorldDirection(this._direction);
    const heading = (Math.atan2(this._direction.x, -this._direction.z) * 180) / Math.PI;
    const normalised = (heading + 360) % 360;
    let delta = normalised - this.smoothedHeading;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    this.smoothedHeading += delta * Math.min(1, dt * 2.0);

    let chapter = 0;
    for (let i = 0; i < CHAPTERS.length; i++) {
      if (t >= CHAPTERS[i].at) chapter = i;
    }
    this.chapterIndex = chapter;
  }

  get altitudeMeters() {
    return 1480 + this.camera.position.y * 1.8;
  }

  get headingDegrees() {
    return ((Math.round(this.smoothedHeading) % 360) + 360) % 360;
  }
}
