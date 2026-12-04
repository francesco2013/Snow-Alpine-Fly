import * as THREE from 'three';
import { Noise } from './noise.js';

const noise = new Noise(9217);

// Cloud banks, valley mist and summit spindrift used to be camera-facing cards.
// They read as flat translucent patches whenever the camera crossed them, so the
// sky dome now draws the high cloud itself (see sky.js) and this group stays
// empty. The API is kept so main.js does not change.
export function createCloudField() {
  const group = new THREE.Group();
  group.name = 'Cloud banks';
  return {
    group,
    update() {},
  };
}

const snowVertex = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  uniform float uPixelRatio;

  attribute float aScale;
  attribute float aSpeed;
  attribute float aPhase;

  varying float vAlpha;

  void main() {
    // World-fixed flakes wrapped in a small box around the camera, so they
    // stay put when the drone turns and streak past when it flies.
    vec3 box = vec3(20.0, 12.0, 20.0);
    vec3 p = position;
    p.x += uTime * 1.6 + sin(uTime * 0.45 + aPhase) * 0.9;
    p.z += uTime * 0.7 + cos(uTime * 0.37 + aPhase * 1.3) * 0.9;
    p.y -= uTime * (0.6 + aSpeed * 0.9);
    vec3 rel = mod(p - cameraPosition + box * 0.5, box) - box * 0.5;
    vec4 mvPosition = viewMatrix * vec4(cameraPosition + rel, 1.0);
    float depth = max(-mvPosition.z, 0.1);
    gl_PointSize = clamp(uSize * aScale * uPixelRatio / depth, 3.0, 22.0);
    // Only the few flakes close to the lens are visible, as soft out-of-focus
    // discs; distant ones would read as noise on a clear day.
    vAlpha = smoothstep(10.0, 5.0, depth) * smoothstep(0.7, 2.2, depth);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const snowFragment = /* glsl */ `
  precision highp float;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - 0.5);
    float alpha = smoothstep(0.5, 0.3, d) * vAlpha * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

export function createSnowfall() {
  const count = 320;
  const positions = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  const speeds = new Float32Array(count);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = noise.noise2(i * 3.17, 2.1) * 20;
    positions[i * 3 + 1] = noise.noise2(i * 1.37, 8.6) * 12;
    positions[i * 3 + 2] = noise.noise2(i * 2.73, 4.9) * 20;
    scales[i] = 0.6 + noise.noise2(i * 5.71, 1.4) * 1.2;
    speeds[i] = noise.noise2(i * 2.31, 7.8);
    phases[i] = noise.noise2(i * 8.4, 2.2) * Math.PI * 2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
  geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const uniforms = {
    uTime: { value: 0 },
    uSize: { value: 30 },
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    uColor: { value: new THREE.Color('#f2f7ff') },
    // Off by default: under a clear sky and a hard sun nothing is falling, and
    // airborne specks read as dirt on the lens. To switch the diamond-dust
    // flakes on, set uOpacity to about 0.25 and points.visible to true.
    uOpacity: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: snowVertex,
    fragmentShader: snowFragment,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'Wind-borne snow';
  points.frustumCulled = false;
  points.renderOrder = 8;
  points.visible = false;

  return {
    points,
    uniforms,
    update(time) {
      uniforms.uTime.value = time;
    },
  };
}

function makeWing(sign) {
  const geometry = new THREE.BufferGeometry();
  const vertices = new Float32Array([
    0, 0, -0.38,
    sign * 1.75, 0.02, 0.35,
    sign * 0.14, 0.02, 0.46,
    sign * 1.42, 0.02, 0.12,
  ]);
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geometry.setIndex([0, 1, 2, 0, 3, 1]);
  geometry.computeVertexNormals();

  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#161b22'),
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: true,
  });

  return new THREE.Mesh(geometry, material);
}

export function createBirds() {
  const group = new THREE.Group();
  group.name = 'Circling birds';
  const birds = [];
  const count = 4;
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#151a21'),
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: true,
  });

  for (let i = 0; i < count; i++) {
    const bird = new THREE.Group();
    const leftPivot = new THREE.Group();
    const rightPivot = new THREE.Group();
    const left = makeWing(-1);
    const right = makeWing(1);
    left.material = material;
    right.material = material;

    leftPivot.add(left);
    rightPivot.add(right);
    bird.add(leftPivot, rightPivot);
    bird.scale.setScalar(1.15 + (i % 3) * 0.16);
    group.add(bird);

    birds.push({
      bird,
      leftPivot,
      rightPivot,
      phase: (i / count) * Math.PI * 2,
      radius: 80 + i * 17,
      height: 26 + i * 9,
      speed: 0.075 + i * 0.005,
      flap: 4.1 + i * 0.28,
    });
  }

  const center = new THREE.Vector3(-340, 520, -1180);

  return {
    group,
    update(time, dt) {
      // Keep the flock afloat with slow wing beats, independent of frame rate.
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i];
        const angle = time * b.speed + b.phase;
        const nextAngle = angle + 0.02;
        const x = center.x + Math.cos(angle) * b.radius;
        const z = center.z + Math.sin(angle) * b.radius * 1.35;
        const nx = center.x + Math.cos(nextAngle) * b.radius;
        const nz = center.z + Math.sin(nextAngle) * b.radius * 1.35;

        b.bird.position.set(x, center.y + Math.sin(angle * 2.1 + b.phase) * b.height, z);
        b.bird.lookAt(nx, b.bird.position.y, nz);
        b.bird.rotateY(Math.PI * 0.5);

        const flap = Math.sin(time * b.flap + b.phase * 3.0);
        b.leftPivot.rotation.z = -0.18 - flap * 0.55;
        b.rightPivot.rotation.z = 0.18 + flap * 0.55;
      }
    },
  };
}
