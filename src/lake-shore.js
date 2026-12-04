import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAKE, riverCenterX, riverWaterY } from './valley-config.js';
import { Noise, clamp, smoothstep } from './noise.js';
import { mulberry } from './rng.js';
import { SUN_DIR } from './mountains.js';
import {
  createExactSampler,
  createSunSampler,
  terrainUniforms,
  lakePoint,
  SHORE_NOISE_GLSL,
  SHORE_LIGHT_GLSL,
} from './water.js';
import { createRockMaterial } from './cliffs.js';

// Snow banks that close the gap between the water surfaces and the ground, plus
// the small shore furniture. The banks are generated against the height field:
// they stand where the ground is too low to hold the water (the perched lower
// river, the open north side of the lake) and fade out wherever the terrain is
// already higher than the bank profile.

const bankVertex = /* glsl */ `
  #include <common>
  #include <shadowmap_pars_vertex>

  attribute float aAlpha;
  attribute float aWater;
  attribute float aSun;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vAlpha;
  varying float vWater;
  varying float vSun;

  void main() {
    vec4 worldPosition = modelMatrix * vec4( position, 1.0 );
    vWorldPos = worldPosition.xyz;
    vNormal = normalize( mat3( modelMatrix ) * normal );
    vAlpha = aAlpha;
    vWater = aWater;
    vSun = aSun;
    vec3 transformedNormal = normalMatrix * normal;
    #include <shadowmap_vertex>
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const snowFragment = /* glsl */ `
  precision highp float;
  #include <common>
  #include <packing>
  #include <shadowmap_pars_fragment>
  ${SHORE_NOISE_GLSL}
  ${SHORE_LIGHT_GLSL}

  uniform sampler2D uSnowAlbedo;
  uniform sampler2D uSnowNormal;
  uniform float uOpaque;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vAlpha;
  varying float vWater;
  varying float vSun;

  void main() {
    float alpha = mix( vAlpha, 1.0, uOpaque );
    if ( alpha < 0.004 ) discard;
    vec3 Ng = normalize( vNormal );
    if ( ! gl_FrontFacing ) Ng = - Ng;
    vec3 wp = vWorldPos;
    vec3 L = normalize( uSunDir );
    vec3 V = normalize( cameraPosition - wp );
    vec3 tri = pow( abs( Ng ), vec3( 4.0 ) );
    tri /= max( tri.x + tri.y + tri.z, 0.0001 );
    float tone;
    vec3 driftN = shoreDrift( wp.xz, tone );
    // Same relief as the terrain snow: the normal map at the detail scale plus
    // the wind-drift field.
    vec2 n1 = triNormal( uSnowNormal, wp, tri, 0.26 );
    vec3 N = normalize( Ng + vec3( n1.x, 0.0, n1.y ) * 0.41 + driftN * uDriftStrength );
    vec3 albedo = snowAlbedo( uSnowAlbedo, wp, tri, tone );
    // Wind crust and a grey-blue icy band where the bank meets the water.
    float wet = ( 1.0 - smoothstep( 0.02, 0.6, wp.y - vWater ) ) * ( 1.0 - uOpaque );
    albedo = mix( albedo, vec3( 0.40, 0.52, 0.60 ), wet * 0.55 );
    vec3 col = shoreDiffuse( albedo, N, L, V, shoreShadow(), vSun, shoreGround( wp ), 1.0 - wet * 0.6, 1.0 );
    col = shoreFog( col, wp, cameraPosition, L );
    gl_FragColor = vec4( col, alpha );
  }
`;

// Snow shaded exactly like the terrain's snow. Opaque for props, blended for banks.
export function createShoreSnowMaterial(terrain, { opaque = false } = {}) {
  const shared = terrainUniforms(terrain);
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights, {}]);
  Object.assign(uniforms, {
    uSunDir: { value: new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z) },
    uSunColor: shared.uSunColor,
    uSkyLight: shared.uSkyLight,
    uGroundLight: shared.uGroundLight,
    uSnowValleyColor: shared.uSnowValleyColor,
    uSnowColor: shared.uSnowColor,
    uDriftTex: shared.uDriftTex,
    uDriftStrength: shared.uDriftStrength,
    uCanopyShadow: shared.uCanopyShadow,
    uShadowMin: shared.uShadowMin,
    uShadowSize: shared.uShadowSize,
    uFogColor: shared.uFogColor,
    uFogSunColor: shared.uFogSunColor,
    uSunIntensity: shared.uSunIntensity,
    uAmbientIntensity: shared.uAmbientIntensity,
    uFogDensity: shared.uFogDensity,
    uSnowAlbedo: shared.uSnowAlbedo,
    uSnowNormal: shared.uSnowNormal,
    uOpaque: { value: opaque ? 1 : 0 },
  });
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: bankVertex,
    fragmentShader: snowFragment,
    lights: true,
    side: THREE.DoubleSide,
    transparent: !opaque,
    depthWrite: true,
  });
}

export function findShoreRadius(sample, angle) {
  let prev = 0.3;
  const point = new THREE.Vector3();
  for (let r = 0.3; r <= 1.0001; r += 0.004) {
    lakePoint(r, angle, point);
    if (sample(point.x, point.z) >= LAKE.waterLevel) {
      let lo = prev;
      let hi = r;
      for (let k = 0; k < 7; k++) {
        const mid = (lo + hi) * 0.5;
        lakePoint(mid, angle, point);
        if (sample(point.x, point.z) >= LAKE.waterLevel) hi = mid;
        else lo = mid;
      }
      return hi;
    }
    prev = r;
  }
  return 1.0;
}

function finishBank(positions, alphas, waters, suns, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aAlpha', new THREE.Float32BufferAttribute(alphas, 1));
  geometry.setAttribute('aWater', new THREE.Float32BufferAttribute(waters, 1));
  geometry.setAttribute('aSun', new THREE.Float32BufferAttribute(suns, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function buildLakeRim(sample, sunAt, jettyAngle) {
  const segments = 240;
  const dist = [-2.5, 0, 2.5, 6, 12, 20, 30, 42];
  const prof = [-0.4, 0.12, 0.75, 0.62, -0.6, -2.2, -4.2, -6.6];
  const colAlpha = [0, 1, 1, 1, 1, 1, 1, 0];
  const cols = dist.length;
  const noise = new Noise(8123);
  const point = new THREE.Vector3();
  const positions = [];
  const alphas = [];
  const waters = [];
  const suns = [];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const rs = findShoreRadius(sample, angle);
    lakePoint(1, angle, point);
    const radius = Math.hypot(point.x - LAKE.x, point.z - LAKE.z);
    let crest = 0.7 + 0.6 * noise.fbm(Math.cos(angle) * 3 + 5, Math.sin(angle) * 3 - 2, 2);
    // Keep the bank low where the jetty crosses it.
    let delta = angle - jettyAngle;
    delta = Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)));
    crest *= 0.12 + 0.88 * smoothstep(0.05, 0.2, delta);
    for (let c = 0; c < cols; c++) {
      lakePoint(rs + dist[c] / radius, angle, point);
      const ground = sample(point.x, point.z);
      let scale = crest;
      let gap = 1;
      if (point.z < 1000) {
        // North side: leave the river channel open.
        const m = smoothstep(13, 27, Math.abs(point.x - riverCenterX(point.z)));
        scale *= m;
        gap = smoothstep(0.15, 0.5, m);
      }
      const target = LAKE.waterLevel + prof[c] * scale;
      let y = Math.max(target, ground + 0.06);
      if (c === cols - 1) y = ground - 0.3;
      const above = smoothstep(0.0, 0.14, y - LAKE.waterLevel);
      const needed = smoothstep(-0.02, 0.3, target - ground);
      positions.push(point.x, y, point.z);
      alphas.push(colAlpha[c] * above * needed * gap);
      waters.push(LAKE.waterLevel);
      suns.push(sunAt(point.x, point.z));
    }
    if (i < segments) {
      const a = i * cols;
      const b = a + cols;
      for (let c = 0; c < cols - 1; c++) {
        indices.push(a + c, b + c, a + c + 1, b + c, b + c + 1, a + c + 1);
      }
    }
  }
  return finishBank(positions, alphas, waters, suns, indices);
}

function buildRiverBanks(sample, sunAt) {
  const z0 = -884;
  const z1 = 880;
  const step = 5;
  const dist = [9.5, 12.5, 15.5, 19, 25, 33, 44, 58];
  const colAlpha = [0, 0.9, 1, 1, 1, 1, 1, 0];
  const cols = dist.length;
  const noise = new Noise(5521);
  const positions = [];
  const alphas = [];
  const waters = [];
  const suns = [];
  const indices = [];

  for (const side of [-1, 1]) {
    const base = positions.length / 3;
    const count = Math.floor((z1 - z0) / step) + 1;
    for (let i = 0; i < count; i++) {
      const z = z0 + i * step;
      const cx = riverCenterX(z);
      const wy = riverWaterY(z);
      const dx = riverCenterX(z + 4) - riverCenterX(z - 4);
      const len = Math.hypot(dx, 8);
      const nx = 8 / len;
      const nz = -dx / len;
      const taper = smoothstep(z0, z0 + 40, z) * (1 - smoothstep(846, z1, z));
      const crest = 0.75 + 0.5 * noise.fbm(z * 0.045 + side * 7.3, 1.9, 2);
      const width = 1 + (noise.noise2(z * 0.03, side * 3.1) - 0.5) * 0.22;
      for (let c = 0; c < cols; c++) {
        const d = c < 2 ? dist[c] : dist[c] * width;
        const x = cx + nx * side * d;
        const zz = z + nz * side * d;
        const ground = sample(x, zz);
        let p;
        if (c === 0) p = -0.45;
        else if (c === 1) p = 0.10;
        else if (c === 2) p = 0.80;
        else if (c === 3) p = 0.74;
        else p = 0.74 - (d - 19) * 0.2;
        const target = wy + p * crest * taper;
        let y = Math.max(target, ground + 0.06);
        if (c === cols - 1) y = ground - 0.3;
        const above = smoothstep(0.0, 0.14, y - wy);
        const needed = smoothstep(-0.02, 0.3, target - ground);
        positions.push(x, y, zz);
        alphas.push(colAlpha[c] * above * needed * taper);
        waters.push(wy);
        suns.push(sunAt(x, zz));
      }
      if (i < count - 1) {
        const a = base + i * cols;
        const b = a + cols;
        for (let c = 0; c < cols - 1; c++) {
          indices.push(a + c, b + c, a + c + 1, b + c, b + c + 1, a + c + 1);
        }
      }
    }
  }
  return finishBank(positions, alphas, waters, suns, indices);
}

export function makeWoodTexture({ vertical = false, seed = 3 } = {}) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const random = mulberry(seed);
  ctx.fillStyle = '#6a4a34';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    const tone = 0.78 + random() * 0.34;
    ctx.fillStyle = `rgba(${Math.round(106 * tone)},${Math.round(74 * tone)},${Math.round(52 * tone)},0.9)`;
    ctx.fillRect(0, y, size, 1);
  }
  for (let i = 0; i < 260; i++) {
    const y = random() * size;
    const x = random() * size;
    const w = 20 + random() * 90;
    ctx.fillStyle = `rgba(40,26,16,${0.05 + random() * 0.12})`;
    ctx.fillRect(x, y, w, 1);
  }
  ctx.fillStyle = 'rgba(24,15,9,0.75)';
  for (let y = 0; y < size; y += 32) ctx.fillRect(0, y, size, 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  if (vertical) {
    texture.center.set(0.5, 0.5);
    texture.rotation = Math.PI / 2;
  }
  return texture;
}

function box(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const geometry = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  geometry.translate(x, y, z);
  return geometry;
}

function cylinder(r0, r1, h, x, y, z, segments = 8) {
  const geometry = new THREE.CylinderGeometry(r0, r1, h, segments);
  geometry.translate(x, y, z);
  return geometry;
}

function prism(width, height, depth, y) {
  const hw = width / 2;
  const hd = depth / 2;
  const vertices = [
    -hw, 0, hd, hw, 0, hd, 0, height, hd,
    hw, 0, -hd, -hw, 0, -hd, 0, height, -hd,
    -hw, 0, -hd, -hw, 0, hd, 0, height, hd,
    -hw, 0, -hd, 0, height, hd, 0, height, -hd,
    hw, 0, hd, hw, 0, -hd, 0, height, -hd,
    hw, 0, hd, 0, height, -hd, 0, height, hd,
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  const uvs = [];
  for (let i = 0; i < vertices.length; i += 3) uvs.push(vertices[i] * 0.25 + 0.5, vertices[i + 1] * 0.25);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  geometry.translate(0, y, 0);
  return geometry;
}

function boatHull() {
  const stations = 12;
  const around = 10;
  const length = 4.4;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= stations; i++) {
    const t = i / stations;
    const half = 0.66 * Math.pow(Math.sin(Math.PI * (0.13 + 0.87 * t)), 0.6);
    const depth = 0.42 * (1 - 0.3 * t * t);
    const sheer = 0.10 * t * t;
    for (let j = 0; j <= around; j++) {
      const phi = -Math.PI / 2 + (j / around) * Math.PI;
      positions.push(half * Math.sin(phi), -depth * Math.cos(phi) + sheer, (t - 0.5) * length);
      uvs.push(j / around, t * 2);
    }
  }
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * (around + 1) + j;
      const b = a + around + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // Transom.
  const centre = positions.length / 3;
  positions.push(0, -0.2, -length / 2);
  uvs.push(0.5, 0);
  for (let j = 0; j < around; j++) indices.push(centre, j, j + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function boatSnow() {
  const stations = 10;
  const positions = [];
  const uvs = [];
  const indices = [];
  const length = 4.1;
  for (let i = 0; i <= stations; i++) {
    const t = i / stations;
    const half = 0.6 * Math.pow(Math.sin(Math.PI * (0.13 + 0.87 * t)), 0.6);
    const z = (t - 0.5) * length;
    for (let j = 0; j <= 4; j++) {
      const s = j / 4 - 0.5;
      const dome = 0.09 * (1 - 4 * s * s);
      positions.push(half * 2 * s, -0.06 + dome + 0.08 * t * t, z);
      uvs.push(j / 4, t);
    }
  }
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < 4; j++) {
      const a = i * 5 + j;
      const b = a + 5;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function boulderGeometry(seed) {
  const noise = new Noise(seed);
  let geometry = new THREE.IcosahedronGeometry(1, 2);
  geometry.deleteAttribute('uv');
  geometry.deleteAttribute('normal');
  geometry = mergeVertices(geometry, 1e-4);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const k = 1 + (noise.fbm(x * 1.3 + seed, y * 1.3 + z * 0.7, 3) - 0.5) * 0.9;
    position.setXYZ(i, x * k, y * k * 0.62, z * k);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function tagSun(geometry, sunAt) {
  geometry.computeBoundingBox();
  const centre = geometry.boundingBox.getCenter(new THREE.Vector3());
  const count = geometry.attributes.position.count;
  geometry.setAttribute('aSun', new THREE.BufferAttribute(new Float32Array(count).fill(sunAt(centre.x, centre.z)), 1));
  return geometry;
}

function merge(parts) {
  const geometry = mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part)), false);
  for (const part of parts) part.dispose();
  return geometry;
}

export function addLakeShore(scene, assets, terrain) {
  const group = new THREE.Group();
  group.name = 'Frozen lake shore';
  const sample = createExactSampler(terrain);
  const sunAt = createSunSampler(terrain);
  const random = mulberry(4187);

  // --- snow banks -------------------------------------------------------
  const bankMaterial = createShoreSnowMaterial(terrain);
  const banks = [buildLakeRim(sample, sunAt, (321 / 180) * Math.PI), buildRiverBanks(sample, sunAt)];
  for (const geometry of banks) {
    const mesh = new THREE.Mesh(geometry, bankMaterial);
    mesh.name = 'Snow bank';
    mesh.renderOrder = 2;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // --- materials --------------------------------------------------------
  const woodMap = makeWoodTexture({ seed: 3 });
  const boardMap = makeWoodTexture({ vertical: true, seed: 9 });
  const wood = new THREE.MeshStandardMaterial({ map: woodMap, color: 0xb89a82, roughness: 0.86 });
  const boards = new THREE.MeshStandardMaterial({ map: boardMap, color: 0x9c7f68, roughness: 0.88 });
  const darkWood = new THREE.MeshStandardMaterial({ map: woodMap, color: 0x5e4636, roughness: 0.9 });
  const stone = new THREE.MeshStandardMaterial({
    map: assets.rock.dark.diffuse,
    normalMap: assets.rock.dark.normal,
    color: 0xb9bcc0,
    roughness: 0.95,
  });
  stone.normalScale.set(0.8, 0.8);
  const iron = new THREE.MeshStandardMaterial({ color: 0x2b3033, roughness: 0.48, metalness: 0.55 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xffd4a0, emissive: 0xff9b42, emissiveIntensity: 1.6, roughness: 0.4 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1d2b34, roughness: 0.12, emissive: 0xffb468, emissiveIntensity: 0.55 });
  const paint = new THREE.MeshStandardMaterial({ map: woodMap, color: 0x8e4a3c, roughness: 0.7 });
  const snow = createShoreSnowMaterial(terrain, { opaque: true });

  const parts = { wood: [], boards: [], darkWood: [], stone: [], iron: [], lamp: [], glass: [], paint: [], snow: [] };

  // --- jetty, placed on the real shoreline --------------------------------
  const jettyAngle = (321 / 180) * Math.PI;
  const shoreRadius = findShoreRadius(sample, jettyAngle);
  const edge = lakePoint(1, jettyAngle);
  const radiusAt = Math.hypot(edge.x - LAKE.x, edge.z - LAKE.z);
  const shore = lakePoint(shoreRadius + 2.5 / radiusAt, jettyAngle);
  const toLake = new THREE.Vector3(LAKE.x - shore.x, 0, LAKE.z - shore.z).normalize();
  const side = new THREE.Vector3(-toLake.z, 0, toLake.x);
  const deckY = LAKE.waterLevel + 0.55;
  const jetty = new THREE.Matrix4().makeRotationY(Math.atan2(toLake.x, toLake.z)).setPosition(shore.x, deckY, shore.z);
  const length = 21;
  const add = (bucket, geometry) => {
    geometry.applyMatrix4(jetty);
    parts[bucket].push(bucket === 'snow' ? tagSun(geometry, sunAt) : geometry);
  };

  for (let i = 0; i < 82; i++) {
    const z = 0.4 + i * 0.255;
    add('wood', box(2.8 + (random() - 0.5) * 0.06, 0.07, 0.22, (random() - 0.5) * 0.03, -0.035, z, 0, (random() - 0.5) * 0.012, 0));
  }
  for (const s of [-1, 1]) {
    add('darkWood', box(0.14, 0.2, length, s * 1.0, -0.17, length / 2));
    for (let i = 0; i < 7; i++) add('darkWood', cylinder(0.10, 0.13, 2.7, s * 1.32, -0.75, 0.8 + i * 3.25, 8));
    for (let i = 0; i < 10; i++) add('wood', box(0.09, 1.0, 0.09, s * 1.32, 0.5, 1.0 + i * 2.15));
    add('wood', box(0.10, 0.07, length - 1.2, s * 1.32, 0.98, length / 2 + 0.2));
    add('wood', box(0.07, 0.06, length - 1.2, s * 1.32, 0.52, length / 2 + 0.2));
    add('snow', box(0.15, 0.06, length - 1.2, s * 1.32, 1.045, length / 2 + 0.2));
    // Trodden snow: thick along the rails, thin down the middle.
    add('snow', box(0.78, 0.11, length - 0.8, s * 0.9, 0.05, length / 2 + 0.2));
  }
  add('snow', box(1.1, 0.05, length - 1.0, 0, 0.02, length / 2 + 0.2));
  add('iron', cylinder(0.05, 0.08, 3.0, 1.26, 1.5, length - 0.3, 8));
  add('lamp', box(0.26, 0.38, 0.26, 1.26, 3.1, length - 0.3));
  add('iron', box(0.34, 0.05, 0.34, 1.26, 3.32, length - 0.3));
  add('snow', box(0.38, 0.09, 0.38, 1.26, 3.39, length - 0.3));

  // --- boathouse behind the jetty ----------------------------------------
  const houseX = shore.x - toLake.x * 12;
  const houseZ = shore.z - toLake.z * 12;
  const houseY = sample(houseX, houseZ) - 0.35;
  const house = new THREE.Matrix4().makeRotationY(Math.atan2(toLake.x, toLake.z)).setPosition(houseX, houseY, houseZ);
  const addHouse = (bucket, geometry) => {
    geometry.applyMatrix4(house);
    parts[bucket].push(bucket === 'snow' ? tagSun(geometry, sunAt) : geometry);
  };
  const pitch = 0.45;
  const rise = Math.tan(pitch) * 3.0;
  addHouse('stone', box(6.5, 1.3, 5.3, 0, 0.25, 0));
  addHouse('boards', box(6.0, 2.7, 4.8, 0, 2.25, 0));
  addHouse('boards', prism(6.0, rise, 4.8, 3.6));
  for (const x of [-3.0, 3.0]) {
    for (const z of [-2.4, 2.4]) addHouse('wood', box(0.18, 2.7, 0.18, x, 2.25, z));
  }
  addHouse('wood', box(6.1, 0.14, 0.14, 0, 3.6, 2.42));
  for (const s of [-1, 1]) {
    addHouse('darkWood', box(3.6, 0.12, 5.7, s * 1.56, 3.6 + rise * 0.52 + 0.02, 0, 0, 0, -s * pitch));
    addHouse('snow', box(3.66, 0.22, 5.8, s * 1.61, 3.6 + rise * 0.52 + 0.19, 0, 0, 0, -s * pitch));
  }
  addHouse('darkWood', box(2.3, 2.3, 0.1, 0, 2.05, 2.42));
  addHouse('wood', box(2.6, 0.14, 0.12, 0, 3.24, 2.44));
  for (const x of [-1.22, 1.22]) addHouse('wood', box(0.12, 2.3, 0.12, x, 2.05, 2.44));
  for (const x of [-1.95, 1.95]) {
    addHouse('glass', box(0.9, 0.8, 0.08, x, 2.7, 2.43));
    addHouse('wood', box(1.12, 0.1, 0.1, x, 3.15, 2.44));
    addHouse('wood', box(1.12, 0.1, 0.1, x, 2.25, 2.44));
    for (const dx of [-0.51, 0.51]) addHouse('wood', box(0.1, 0.9, 0.1, x + dx, 2.7, 2.44));
    addHouse('wood', box(0.05, 0.8, 0.11, x, 2.7, 2.45));
    addHouse('snow', box(1.2, 0.09, 0.2, x, 3.25, 2.5));
  }
  addHouse('stone', box(0.7, 2.6, 0.7, 1.5, 4.9, -0.9));
  addHouse('snow', box(0.86, 0.16, 0.86, 1.5, 6.26, -0.9));

  // --- rowboat frozen in beside the jetty ---------------------------------
  const boat = new THREE.Matrix4()
    .makeRotationFromEuler(new THREE.Euler(0.05, 0.5, 0.13))
    .setPosition(shore.x + side.x * 4.6 + toLake.x * 11, LAKE.waterLevel + 0.03, shore.z + side.z * 4.6 + toLake.z * 11);
  const hull = boatHull();
  hull.applyMatrix4(boat);
  parts.paint.push(hull);
  const hullSnow = boatSnow();
  hullSnow.applyMatrix4(boat);
  parts.snow.push(tagSun(hullSnow, sunAt));
  for (const z of [-0.9, 0.5]) {
    const thwart = box(1.25, 0.05, 0.24, 0, -0.12, z);
    thwart.applyMatrix4(boat);
    parts.wood.push(thwart);
  }

  // --- shore boulders ------------------------------------------------------
  const rockParts = [];
  const templates = [boulderGeometry(11), boulderGeometry(29), boulderGeometry(47)];
  const placeBoulder = (x, z, size) => {
    const ground = sample(x, z);
    const template = templates[Math.floor(random() * templates.length)];
    const geometry = template.clone();
    geometry.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(x, ground + size * 0.12, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler((random() - 0.5) * 0.5, random() * Math.PI * 2, (random() - 0.5) * 0.5)),
      new THREE.Vector3(size * (0.9 + random() * 0.5), size * (0.75 + random() * 0.4), size * (0.9 + random() * 0.5))
    ));
    const vertices = geometry.attributes.position.count;
    geometry.setAttribute('aBase', new THREE.BufferAttribute(new Float32Array(vertices).fill(ground + size * 0.45 - 1.0), 1));
    geometry.setAttribute('aSun', new THREE.BufferAttribute(new Float32Array(vertices).fill(sunAt(x, z)), 1));
    rockParts.push(geometry);
  };
  for (let i = 0; i < 34; i++) {
    const angle = random() * Math.PI * 2;
    const rs = findShoreRadius(sample, angle);
    lakePoint(1, angle, edge);
    const radius = Math.hypot(edge.x - LAKE.x, edge.z - LAKE.z);
    let delta = angle - jettyAngle;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (Math.abs(delta) < 0.2) continue;
    const offset = -1.5 + random() * 9;
    const point = lakePoint(rs + offset / radius, angle);
    if (point.z < 1000 && Math.abs(point.x - riverCenterX(point.z)) < 30) continue;
    placeBoulder(point.x, point.z, 0.45 + Math.pow(random(), 2) * 2.2);
  }
  for (let i = 0; i < 22; i++) {
    const z = 300 + random() * 540;
    const s = random() < 0.5 ? -1 : 1;
    const d = 12.5 + random() * 5;
    placeBoulder(riverCenterX(z) + s * d, z, 0.4 + Math.pow(random(), 2) * 1.6);
  }
  for (const template of templates) template.dispose();
  const rockMaterial = createRockMaterial(terrain, { base: true, sun: true });
  const rocks = new THREE.Mesh(mergeGeometries(rockParts, false), rockMaterial);
  for (const part of rockParts) part.dispose();
  rocks.name = 'Shore boulders';
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  group.add(rocks);

  for (const [key, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(merge(list), key === 'snow' ? snow : key === 'boards' ? boards : key === 'darkWood' ? darkWood : key === 'paint' ? paint : key === 'stone' ? stone : key === 'iron' ? iron : key === 'lamp' ? lamp : key === 'glass' ? glass : wood);
    mesh.name = `Shore ${key}`;
    mesh.castShadow = key !== 'lamp' && key !== 'glass';
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  scene.add(group);
  return group;
}
