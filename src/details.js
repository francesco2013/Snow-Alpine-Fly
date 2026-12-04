import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { SUN_DIR } from './mountains.js';

// Shared geometry and material helpers for the village: ground-hugging strips and
// discs with soft alpha edges, a batcher that folds many small props into one mesh
// per material, and a snow shader that lights village ground exactly the way the
// terrain lights its own snow, so roads, banks and paths can dissolve into the
// snowfield without a seam.

export function valueNoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const hash = (a, b) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * sx + (c - a + (a - b - c + d) * sx) * sy;
}

// Height of the rendered terrain surface (the triangulated grid) rather than the
// bilinear sampler the terrain exposes. On rough ground the two differ by up to a
// metre, which is the difference between a road that lies on the snow and one that
// floats over it or sinks beneath it. Falls back to the plain sampler if the mesh
// is not the regular grid this expects.
export function createSurfaceSampler(terrain) {
  const sample = terrain.sampleHeight;
  const geometry = terrain.mesh?.geometry;
  const position = geometry?.attributes?.position;
  const index = geometry?.index;
  const sampler = (x, z) => sample(x, z);
  if (!position || !index) return sampler;
  const n = Math.round(Math.sqrt(position.count));
  if (n < 2 || n * n !== position.count) return sampler;
  const minX = position.getX(0);
  const minZ = position.getZ(0);
  const step = position.getX(1) - minX;
  const tolerance = 1e-3 * Math.abs(step);
  if (!(step > 0)
    || Math.abs(position.getZ(1) - minZ) > tolerance
    || Math.abs(position.getX(n) - minX) > tolerance
    || Math.abs(position.getZ(n) - minZ - step) > tolerance) return sampler;
  // Which way does the grid split each cell? If the second and third corners of the
  // first triangle are diagonal to each other, the diagonal joins (1,0) to (0,1).
  const gx = (v) => v % n;
  const gz = (v) => Math.floor(v / n);
  const t1 = index.getX(1);
  const t2 = index.getX(2);
  const diagonal = Math.abs(gx(t1) - gx(t2)) === 1 && Math.abs(gz(t1) - gz(t2)) === 1;
  const surface = (x, z) => {
    const fx = (x - minX) / step;
    const fz = (z - minZ) / step;
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    if (ix < 0 || iz < 0 || ix > n - 2 || iz > n - 2) return sample(x, z);
    const tx = fx - ix;
    const tz = fz - iz;
    const x0 = minX + ix * step;
    const z0 = minZ + iz * step;
    const h00 = sample(x0, z0);
    const h10 = sample(x0 + step, z0);
    const h01 = sample(x0, z0 + step);
    const h11 = sample(x0 + step, z0 + step);
    if (diagonal) {
      if (tx + tz <= 1) return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
      return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
    }
    if (tx >= tz) return h00 + (h10 - h00) * tx + (h11 - h10) * tz;
    return h00 + (h01 - h00) * tz + (h11 - h01) * tx;
  };
  // A wrong guess about the triangulation would be worse than the plain sampler, so
  // only trust the mesh when the two agree to within a plausible crease.
  let worst = 0;
  for (let i = 0; i < 24; i++) {
    const x = minX + (0.13 + i * 0.037) * n * step;
    const z = minZ + (0.71 - i * 0.029) * n * step;
    worst = Math.max(worst, Math.abs(surface(x, z) - sample(x, z)));
  }
  if (worst > 1.5) return sampler;
  surface.grid = { minX, minZ, step, n, diagonal };
  surface.normals = geometry.attributes.normal || null;
  return surface;
}

// Centre point and unit left normal of a curve at parameter t, in the ground plane.
export function curveFrame(curve) {
  const point = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  return (t) => {
    curve.getPointAt(t, point);
    curve.getTangentAt(t, tangent).normalize();
    return { x: point.x, z: point.z, nx: -tangent.z, nz: tangent.x };
  };
}

// A strip that follows the ground. u runs across the strip (0 = left edge), v tiles
// along it. Vertex alpha fades both ends so a strip never ends on a polygon edge.
export function createStripRibbon({ length, frame, width, lift, across = 3, uvLength, sampleHeight, tint, fade = 0, step = 3, vOffset = 0 }) {
  const segments = Math.max(2, Math.ceil(length / step));
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const { x: cx, z: cz, nx, nz } = frame(t);
    const endFade = fade > 0 ? Math.min(1, Math.min(i, segments - i) / fade) : 1;
    for (let j = 0; j < across; j++) {
      const u = j / (across - 1);
      const off = (0.5 - u) * width;
      const x = cx + nx * off;
      const z = cz + nz * off;
      positions.push(x, sampleHeight(x, z) + lift, z);
      uvs.push(u, vOffset + (t * length) / uvLength);
      const shade = tint ? tint(t * length, u) : 1;
      colors.push(shade, shade, shade, endFade);
    }
    if (i < segments) {
      for (let j = 0; j < across - 1; j++) {
        const a = i * across + j;
        const b = a + 1;
        const c = a + across;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }
  return finish(positions, uvs, colors, indices);
}

// A disc (or ring, when `inner` > 0) that follows the ground, with planar UVs.
export function createDisc({ x: cx, z: cz, inner = 0, radius, rings, segments, lift, sampleHeight, uvScale, alpha, tint }) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  for (let i = 0; i <= rings; i++) {
    const r = inner + ((radius - inner) * i) / rings;
    for (let j = 0; j <= segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      positions.push(x, sampleHeight(x, z) + lift, z);
      uvs.push(x * uvScale, z * uvScale);
      const shade = tint ? tint(r, x, z) : 1;
      colors.push(shade, shade, shade, alpha ? alpha(r, x, z) : 1);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * (segments + 1) + j;
      const b = a + 1;
      const c = a + segments + 1;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  return finish(positions, uvs, colors, indices);
}

function finish(positions, uvs, colors, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

// Gives a geometry the constant four-channel vertex colour the ground shader reads.
export function paintGeometry(geometry, r = 1, g = 1, b = 1, a = 1) {
  const count = geometry.attributes.position.count;
  const colors = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    colors[i * 4] = r;
    colors[i * 4 + 1] = g;
    colors[i * 4 + 2] = b;
    colors[i * 4 + 3] = a;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  return geometry;
}

// A lumpy heap of shovelled snow: a low cone whose skirt is buried, so it meets the
// ground along a soft line instead of a rim.
export function createMound({ radius = 1, height = 0.5, seed = 0, rings = 4, segments = 8, tint = [1, 1, 1] }) {
  const positions = [0, height, 0];
  const uvs = [0.5, 0.5];
  const colors = [tint[0], tint[1], tint[2], 1];
  const indices = [];
  for (let i = 1; i <= rings; i++) {
    const f = i / rings;
    for (let j = 0; j < segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      const edge = i === rings;
      const wobble = 0.8 + 0.4 * valueNoise(Math.cos(a) * 1.6 + seed * 3.7, Math.sin(a) * 1.6 + seed * 1.3);
      const r = radius * f * (edge ? 1 : wobble);
      const y = edge
        ? -0.12
        : height * (1 - Math.pow(f, 1.5)) * (0.8 + 0.4 * valueNoise(Math.cos(a) * 2.3 + f * 5 + seed, Math.sin(a) * 2.3 - seed * 2.1));
      positions.push(Math.cos(a) * r, y, Math.sin(a) * r);
      uvs.push(0.5 + Math.cos(a) * f * 0.5, 0.5 + Math.sin(a) * f * 0.5);
      colors.push(tint[0], tint[1], tint[2], 1);
    }
  }
  for (let j = 0; j < segments; j++) {
    const a = 1 + j;
    const b = 1 + ((j + 1) % segments);
    indices.push(0, b, a);
    for (let i = 0; i < rings - 1; i++) {
      const c = a + i * segments;
      const d = b + i * segments;
      const e = c + segments;
      const g = d + segments;
      indices.push(c, d, e, d, g, e);
    }
  }
  return finish(positions, uvs, colors, indices);
}

// Collects transformed geometries per material and merges each bucket into a mesh.
export function createBatcher() {
  const buckets = new Map();
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const euler = new THREE.Euler();
  const add = (geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    euler.set(rx, ry, rz);
    matrix.compose(position.set(x, y, z), quaternion.setFromEuler(euler), scale);
    geometry.applyMatrix4(matrix);
    if (!buckets.has(material)) buckets.set(material, []);
    buckets.get(material).push(geometry.index ? geometry.toNonIndexed() : geometry);
  };
  return {
    add,
    build(group, { cast = true, receive = true } = {}) {
      const meshes = [];
      for (const [material, list] of buckets) {
        const geometry = BufferGeometryUtils.mergeGeometries(list, false);
        if (!geometry) continue;
        for (const source of list) source.dispose();
        geometry.computeBoundingSphere();
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = cast;
        mesh.receiveShadow = receive;
        mesh.frustumCulled = true;
        group.add(mesh);
        meshes.push(mesh);
      }
      buckets.clear();
      return meshes;
    },
  };
}

// ── Snow that matches the terrain ─────────────────────────────────────────────
// The terrain is drawn by its own shader: no 1/pi in the sun term, a strong sky
// fill, its own snow textures, wind-drift relief and the baked canopy shade. A
// standard PBR material is visibly greyer than that, so anything of mine that has
// to read as the same snow (road edges, banks, heaps, the square) uses this instead:
// the same uniforms by reference, the same lighting equations. Fresh snow is
// sampled from the terrain's own textures in world space, so where a strip's alpha
// falls to zero there is nothing left to see.
const GROUND_VERTEX = /* glsl */ `
  #include <common>
  #include <shadowmap_pars_vertex>

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec4 vColor;

  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vUv = uv;
    vColor = color;
    vec3 objectNormal = normal;
    vec3 transformedNormal = normalMatrix * objectNormal;
    #include <shadowmap_vertex>
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const GROUND_FRAGMENT = /* glsl */ `
  precision highp float;
  #include <common>
  #include <packing>
  #include <shadowmap_pars_fragment>

  uniform bool receiveShadow;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyLight;
  uniform vec3 uGroundLight;
  uniform vec3 uSnowColor;
  uniform vec3 uSnowValleyColor;
  uniform sampler2D uCanopyShadow;
  uniform vec2 uShadowMin;
  uniform float uShadowSize;
  uniform vec3 uFogColor;
  uniform vec3 uFogSunColor;
  uniform float uFogDensity;
  uniform sampler2D uSnowAlbedo;
  uniform sampler2D uSnowNormal;
  uniform sampler2D uDriftTex;
  uniform float uSnowScale;
  uniform float uSnowDetailScale;
  uniform float uSunIntensity;
  uniform float uAmbientIntensity;

  uniform vec3 uTint;
  uniform float uAbsolute;
  uniform float uDetail;
  uniform float uRelief;
  uniform vec3 uPatch;
  uniform float uOpacity;
  #ifdef USE_STRIP
    uniform sampler2D map;
    uniform sampler2D normalMap;
    uniform sampler2D roughnessMap;
  #endif

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec4 vColor;

  // World-space bump of a tangent-space normal map sampled at uv (after three.js).
  vec3 bumpOffset(vec3 N, vec3 p, vec2 uv, vec3 mapN) {
    vec3 q0 = dFdx(p);
    vec3 q1 = dFdy(p);
    vec2 st0 = dFdx(uv);
    vec2 st1 = dFdy(uv);
    vec3 q1perp = cross(q1, N);
    vec3 q0perp = cross(N, q0);
    vec3 T = q1perp * st0.x + q0perp * st1.x;
    vec3 B = q1perp * st0.y + q0perp * st1.y;
    float det = max(dot(T, T), dot(B, B));
    float scale = det == 0.0 ? 0.0 : inversesqrt(det);
    return (T * mapN.x + B * mapN.y) * scale;
  }

  void main() {
    vec3 wp = vWorldPos;
    vec3 Ng = normalize(vNormal);
    vec3 toCam = cameraPosition - wp;
    float camDist = length(toCam);
    vec3 V = toCam / max(camDist, 0.001);
    vec3 L = normalize(uSunDir);

    // Canopy bake: R = light reaching the ground.
    vec2 canopyUv = (wp.xz - uShadowMin) / uShadowSize;
    float ground = clamp(texture2D(uCanopyShadow, canopyUv).r, 0.0, 1.0);
    float shade = mix(0.68, 1.0, ground);

    // Wind drifts: long along the prevailing wind, short across it.
    float driftFade = 1.0 - smoothstep(1600.0, 6000.0, camDist);
    vec2 w = vec2(wp.x * 0.82 + wp.z * 0.57, -wp.x * 0.57 + wp.z * 0.82);
    vec3 d1 = texture2D(uDriftTex, w * vec2(1.0 / 96.0, 1.0 / 17.0)).rgb;
    vec3 d2 = texture2D(uDriftTex, w * vec2(1.0 / 420.0, 1.0 / 75.0) + 0.37).rgb;
    vec2 ds = (d1.rg * 2.0 - 1.0) * 0.55 + (d2.rg * 2.0 - 1.0) * 0.75;
    vec3 relief = vec3(ds.x * 0.82 - ds.y * 0.57, 0.0, ds.x * 0.57 + ds.y * 0.82) * driftFade;

    // Fresh snow, exactly as the terrain draws it.
    vec3 snowColor = mix(
      texture2D(uSnowAlbedo, wp.xz * uSnowScale).rgb,
      texture2D(uSnowAlbedo, wp.xz * uSnowDetailScale).rgb,
      0.42);
    snowColor *= mix(uSnowValleyColor, uSnowColor, smoothstep(20.0, 520.0, wp.y));
    snowColor *= 0.965 + 0.07 * mix(d2.b, d1.b, 0.4);
    vec3 snowBump = bumpOffset(Ng, wp, wp.xz * uSnowDetailScale,
      texture2D(uSnowNormal, wp.xz * uSnowDetailScale).xyz * 2.0 - 1.0) * uDetail;

    float alpha = vColor.a * uOpacity;
    alpha *= mix(1.0, smoothstep(uPatch.x, uPatch.y, d1.b * 0.45 + d2.b * 0.55), uPatch.z);

    vec3 albedo = snowColor * vColor.rgb * uTint;
    float roughness = 0.62;
    float snowAmount = 1.0;
    vec3 N = normalize(Ng + snowBump + relief * uRelief);

    #ifdef USE_STRIP
      vec4 tex = texture2D(map, vUv);
      float cover = tex.a;
      albedo = mix(snowColor * tex.rgb, tex.rgb, uAbsolute) * vColor.rgb * uTint;
      roughness = texture2D(roughnessMap, vUv).g;
      snowAmount = cover * smoothstep(0.3, 0.75, roughness);
      vec3 bump = bumpOffset(Ng, wp, vUv, texture2D(normalMap, vUv).xyz * 2.0 - 1.0);
      N = normalize(Ng + mix(snowBump + relief * uRelief, bump, cover));
      alpha *= cover;
    #endif

    float sunShadow = 1.0;
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
      if (receiveShadow) {
        sunShadow = getShadow(
          directionalShadowMap[0],
          directionalLightShadows[0].shadowMapSize,
          directionalLightShadows[0].shadowIntensity,
          directionalLightShadows[0].shadowBias,
          directionalLightShadows[0].shadowRadius,
          vDirectionalShadowCoord[0]);
      }
    #endif
    float ndl = max(dot(N, L), 0.0);
    float sun = pow(ndl, 1.12) * sunShadow;
    float hemi = 0.5 + 0.5 * N.y;
    vec3 ambient = mix(uGroundLight, uSkyLight, hemi) * shade;
    vec3 color = albedo * shade * (ambient * uAmbientIntensity * 0.86 + uSunColor * uSunIntensity * sun);
    color += albedo * uSunColor * 0.16 * smoothstep(0.18, 0.7, sun) * snowAmount;
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    float back = pow(max(dot(-V, L), 0.0), 2.0);
    color += uSunColor * fresnel * snowAmount * back * 0.62;
    color += uSkyLight * snowAmount * (0.10 + 0.16 * smoothstep(0.2, 0.9, N.y));

    vec3 H = normalize(V + L);
    float specPower = mix(28.0, 130.0, 1.0 - roughness);
    float spec = pow(max(dot(N, H), 0.0), specPower);
    color += uSunColor * spec * (0.16 + 0.35 * (1.0 - roughness)) * sun;
    #ifdef USE_STRIP
      // Wet tracks and wet stone mirror the sky at grazing angles.
      float wet = 1.0 - roughness;
      wet *= wet;
      float grazing = pow(1.0 - max(dot(N, V), 0.0), 5.0);
      color += uSkyLight * wet * (0.03 + 0.45 * grazing);
    #endif

    float fog = 1.0 - exp(-camDist * uFogDensity);
    float heightHaze = exp(-max(wp.y, 0.0) / 460.0);
    fog = clamp(fog * (0.78 + heightHaze * 0.26), 0.0, 0.92);
    vec3 fogColor = mix(uFogColor, uFogSunColor, pow(max(dot(-V, L), 0.0), 5.0) * 0.45);
    color = mix(color, fogColor, fog);

    gl_FragColor = vec4(color, alpha);
  }
`;

function solidTexture(r, g, b) {
  const texture = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

// strip: { map, normalMap, roughnessMap, absolute } turns the material into a
// textured decal whose alpha is the strip's coverage of the snow. Without it the
// material is plain snow tinted by uTint and the vertex colour.
export function createGroundMaterial(terrain, {
  strip = null,
  tint = [1, 1, 1],
  opacity = 1,
  patch = null,
  detail = 0.41,
  relief = 1,
  ...rest
} = {}) {
  const source = terrain?.material?.uniforms || {};
  const share = (name, fallback) => source[name] || { value: fallback };
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.lights,
    {
      uTint: { value: new THREE.Color().setRGB(tint[0], tint[1], tint[2]) },
      uAbsolute: { value: strip?.absolute ? 1 : 0 },
      uDetail: { value: detail },
      uRelief: { value: relief },
      uPatch: { value: new THREE.Vector3(patch ? patch[0] : 0, patch ? patch[1] : 1, patch ? patch[2] : 0) },
      uOpacity: { value: opacity },
    },
  ]);
  uniforms.uSunDir = share('uSunDir', new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z));
  uniforms.uSunColor = share('uSunColor', new THREE.Color('#fff0d7'));
  uniforms.uSkyLight = share('uSkyLight', new THREE.Color('#8cb7e0'));
  uniforms.uGroundLight = share('uGroundLight', new THREE.Color('#73808a'));
  uniforms.uSnowColor = share('uSnowColor', new THREE.Color('#f7fbff'));
  uniforms.uSnowValleyColor = share('uSnowValleyColor', new THREE.Color('#e8f1f9'));
  uniforms.uCanopyShadow = share('uCanopyShadow', solidTexture(255, 255, 255));
  uniforms.uShadowMin = share('uShadowMin', new THREE.Vector2(0, 0));
  uniforms.uShadowSize = share('uShadowSize', 1);
  uniforms.uFogColor = share('uFogColor', new THREE.Color('#b2c7da'));
  uniforms.uFogSunColor = share('uFogSunColor', new THREE.Color('#eee2d4'));
  uniforms.uFogDensity = share('uFogDensity', 0.000072);
  uniforms.uSnowAlbedo = share('uSnowAlbedo', solidTexture(236, 242, 250));
  uniforms.uSnowNormal = share('uSnowNormal', solidTexture(128, 128, 255));
  uniforms.uDriftTex = share('uDriftTex', solidTexture(128, 128, 128));
  uniforms.uSnowScale = share('uSnowScale', 0.06);
  uniforms.uSnowDetailScale = share('uSnowDetailScale', 0.26);
  uniforms.uSunIntensity = share('uSunIntensity', 2.3);
  uniforms.uAmbientIntensity = share('uAmbientIntensity', 0.72);
  if (strip) {
    uniforms.map = { value: strip.map };
    uniforms.normalMap = { value: strip.normalMap };
    uniforms.roughnessMap = { value: strip.roughnessMap };
  }
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: GROUND_VERTEX,
    fragmentShader: GROUND_FRAGMENT,
    defines: strip ? { USE_STRIP: '' } : {},
    lights: true,
    vertexColors: true,
    ...rest,
  });
}
