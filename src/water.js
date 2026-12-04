import * as THREE from 'three';
import { LAKE, riverCenterX, riverWaterY } from './valley-config.js';
import { SUN_DIR } from './mountains.js';
import { SKY_HAZE_LINEAR, SKY_HAZE_SUN_LINEAR } from './sky.js';
import { Noise, clamp, smoothstep } from './noise.js';

// The lake and river surfaces are single low-poly sheets. Everything that makes
// them read as ice, snow and water is evaluated per pixel from two small baked
// maps (lake detail + river shelf field) and the terrain height field, so the
// shoreline follows the real 29 m contour and fades into the snow instead of
// ending on a polygon edge.
const DEPTH_RANGE = 6.4;

let lastDetail = null;
let lastTerrain = null;

// The baked lake maps, available to the prop builders that run after createWater.
export function getLakeDetail() {
  return lastDetail;
}

export function getTerrain() {
  return lastTerrain;
}

export function createExactSampler(terrain) {
  const heights = terrain?.heights;
  const size = terrain?.size;
  if (!heights || !size || !terrain.sampleHeight) return (x, z) => terrain.sampleHeight(x, z);
  const n = Math.round(Math.sqrt(heights.length));
  const step = size / (n - 1);
  const minX = -size * 0.5;
  const minZ = terrain.centerZ - size * 0.5;
  const limit = n - 1.000001;
  // Same triangle split as the terrain mesh, so depth tests against the ground.
  return function sample(x, z) {
    let fx = (x - minX) / step;
    let fz = (z - minZ) / step;
    fx = fx < 0 ? 0 : fx > limit ? limit : fx;
    fz = fz < 0 ? 0 : fz > limit ? limit : fz;
    const ix = fx | 0;
    const iz = fz | 0;
    const tx = fx - ix;
    const tz = fz - iz;
    const i = iz * n + ix;
    const a = heights[i];
    const b = heights[i + 1];
    const c = heights[i + n];
    const d = heights[i + n + 1];
    return tx + tz <= 1 ? a + (b - a) * tx + (c - a) * tz : d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  };
}

// The terrain's baked long-range sun visibility, so shore meshes go dark
// together with the ground when a mountain shades them.
export function createSunSampler(terrain) {
  const sun = terrain?.sunVisibility;
  const size = terrain?.size;
  if (!sun || !size) return () => 1;
  const n = Math.round(Math.sqrt(sun.length));
  const step = size / (n - 1);
  const minX = -size * 0.5;
  const minZ = terrain.centerZ - size * 0.5;
  const limit = n - 1.000001;
  return function sample(x, z) {
    let fx = (x - minX) / step;
    let fz = (z - minZ) / step;
    fx = fx < 0 ? 0 : fx > limit ? limit : fx;
    fz = fz < 0 ? 0 : fz > limit ? limit : fz;
    const ix = fx | 0;
    const iz = fz | 0;
    const tx = fx - ix;
    const tz = fz - iz;
    const i = iz * n + ix;
    const a = sun[i] * (1 - tx) + sun[i + 1] * tx;
    const b = sun[i + n] * (1 - tx) + sun[i + n + 1] * tx;
    return a * (1 - tz) + b * tz;
  };
}

function whiteTexture() {
  const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

function flatNormalTexture() {
  const texture = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

// Share the terrain's live lighting uniforms where they exist, so shore snow,
// bank snow and cliffs change brightness together with the ground.
export function terrainUniforms(terrain) {
  const source = terrain?.material?.uniforms || {};
  const pick = (name, fallback) => (source[name] && 'value' in source[name] ? source[name] : { value: fallback });
  return {
    uSunIntensity: pick('uSunIntensity', 2.3),
    uAmbientIntensity: pick('uAmbientIntensity', 0.72),
    uSunColor: pick('uSunColor', new THREE.Color('#fff0d7')),
    uSkyLight: pick('uSkyLight', new THREE.Color('#8cb7e0')),
    uGroundLight: pick('uGroundLight', new THREE.Color('#73808a')),
    uSnowValleyColor: pick('uSnowValleyColor', new THREE.Color('#e8f1f9')),
    uSnowColor: pick('uSnowColor', new THREE.Color('#f7fbff')),
    uRockDark: pick('uRockDark', new THREE.Color('#3b4045')),
    uRockLight: pick('uRockLight', new THREE.Color('#8e897f')),
    uFogColor: pick('uFogColor', new THREE.Color().setRGB(...SKY_HAZE_LINEAR)),
    uFogSunColor: pick('uFogSunColor', new THREE.Color().setRGB(...SKY_HAZE_SUN_LINEAR)),
    uFogDensity: pick('uFogDensity', 0.000072),
    uSnowAlbedo: pick('uSnowAlbedo', whiteTexture()),
    uSnowNormal: pick('uSnowNormal', flatNormalTexture()),
    uRockAlbedo: pick('uRockAlbedo', whiteTexture()),
    uRockAlbedo2: pick('uRockAlbedo2', whiteTexture()),
    uRockNormal: pick('uRockNormal', flatNormalTexture()),
    uRockRough: pick('uRockRough', whiteTexture()),
    uDriftTex: pick('uDriftTex', flatNormalTexture()),
    uDriftStrength: pick('uDriftStrength', 0),
    uNormalStrength: pick('uNormalStrength', 0.52),
    uDetailStrength: pick('uDetailStrength', 0.48),
    uCanopyShadow: pick('uCanopyShadow', whiteTexture()),
    uShadowMin: pick('uShadowMin', new THREE.Vector2(-3100, -3300)),
    uShadowSize: pick('uShadowSize', 6200),
  };
}

export const SHORE_NOISE_GLSL = /* glsl */ `
  float hash21( vec2 p ) {
    p = fract( p * vec2( 123.34, 456.21 ) );
    p += dot( p, p + 45.32 );
    return fract( p.x * p.y );
  }

  vec2 hash22( vec2 p ) {
    vec3 p3 = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) );
    p3 += dot( p3, p3.yzx + 33.33 );
    return fract( ( p3.xx + p3.yz ) * p3.zy );
  }

  float vnoise( vec2 p ) {
    vec2 i = floor( p );
    vec2 f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    float a = hash21( i );
    float b = hash21( i + vec2( 1.0, 0.0 ) );
    float c = hash21( i + vec2( 0.0, 1.0 ) );
    float d = hash21( i + vec2( 1.0, 1.0 ) );
    return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
  }

  float fbm3( vec2 p ) {
    float n = vnoise( p ) * 0.5;
    p = p * 2.02 + 9.2;
    n += vnoise( p ) * 0.28;
    p = p * 2.04 - 3.7;
    n += vnoise( p ) * 0.15;
    p = p * 2.01 + 12.9;
    n += vnoise( p ) * 0.07;
    return n;
  }

  vec3 triSample( sampler2D tex, vec3 p, vec3 w, float s ) {
    vec3 x = texture2D( tex, p.zy * s ).rgb;
    vec3 y = texture2D( tex, p.xz * s ).rgb;
    vec3 z = texture2D( tex, p.xy * s ).rgb;
    return x * w.x + y * w.y + z * w.z;
  }

  vec2 triNormal( sampler2D tex, vec3 p, vec3 w, float s ) {
    vec2 x = texture2D( tex, p.zy * s ).xy * 2.0 - 1.0;
    vec2 y = texture2D( tex, p.xz * s ).xy * 2.0 - 1.0;
    vec2 z = texture2D( tex, p.xy * s ).xy * 2.0 - 1.0;
    return x * w.x + y * w.y + z * w.z;
  }

`;

export const SHORE_LIGHT_GLSL = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyLight;
  uniform vec3 uGroundLight;
  uniform vec3 uSnowValleyColor;
  uniform vec3 uSnowColor;
  uniform vec3 uFogColor;
  uniform vec3 uFogSunColor;
  uniform float uSunIntensity;
  uniform float uAmbientIntensity;
  uniform float uFogDensity;
  uniform sampler2D uDriftTex;
  uniform float uDriftStrength;
  uniform sampler2D uCanopyShadow;
  uniform vec2 uShadowMin;
  uniform float uShadowSize;

  float shoreShadow() {
    float s = 1.0;
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
      s = getShadow(
        directionalShadowMap[ 0 ],
        directionalLightShadows[ 0 ].shadowMapSize,
        directionalLightShadows[ 0 ].shadowIntensity,
        directionalLightShadows[ 0 ].shadowBias,
        directionalLightShadows[ 0 ].shadowRadius,
        vDirectionalShadowCoord[ 0 ]
      );
    #endif
    return s;
  }

  // Light reaching the ground through the tree canopy, from the terrain bake.
  float shoreGround( vec3 wp ) {
    return clamp( texture2D( uCanopyShadow, ( wp.xz - uShadowMin ) / uShadowSize ).r, 0.0, 1.0 );
  }

  // Wind-sculpted drift relief: the same field the terrain snow uses.
  vec3 shoreDrift( vec2 p, out float tone ) {
    vec2 w = vec2( p.x * 0.82 + p.y * 0.57, - p.x * 0.57 + p.y * 0.82 );
    vec3 d1 = texture2D( uDriftTex, w * vec2( 1.0 / 96.0, 1.0 / 17.0 ) ).rgb;
    vec3 d2 = texture2D( uDriftTex, w * vec2( 1.0 / 420.0, 1.0 / 75.0 ) + 0.37 ).rgb;
    vec2 ds = ( d1.rg * 2.0 - 1.0 ) * 0.55 + ( d2.rg * 2.0 - 1.0 ) * 0.75;
    tone = mix( d2.b, d1.b, 0.4 );
    return vec3( ds.x * 0.82 - ds.y * 0.57, 0.0, ds.x * 0.57 + ds.y * 0.82 );
  }

  // Mirrors the terrain shader's lighting so shore snow and rock match the ground.
  vec3 shoreDiffuse( vec3 albedo, vec3 N, vec3 L, vec3 V, float shadow, float sunVis, float ground, float snowAmount, float occ ) {
    float ndl = max( dot( N, L ), 0.0 );
    float sun = pow( ndl, 1.12 ) * shadow * sunVis;
    vec3 ambient = mix( uGroundLight, uSkyLight, 0.5 + 0.5 * N.y ) * occ * mix( 0.68, 1.0, ground );
    vec3 color = albedo * mix( 0.68, 1.0, ground ) * ( ambient * uAmbientIntensity * 0.86 + uSunColor * uSunIntensity * sun );
    color += albedo * uSunColor * 0.16 * smoothstep( 0.18, 0.7, sun ) * snowAmount;
    float fresnel = pow( 1.0 - max( dot( N, V ), 0.0 ), 4.0 );
    float back = pow( max( dot( - V, L ), 0.0 ), 2.0 );
    color += uSunColor * fresnel * snowAmount * back * 0.62;
    color += uSkyLight * snowAmount * ( 0.10 + 0.16 * smoothstep( 0.2, 0.9, N.y ) );
    color += uSkyLight * snowAmount * ( 1.0 - sun ) * ( 1.0 - ground ) * 0.22;
    float spec = pow( max( dot( N, normalize( V + L ) ), 0.0 ), 66.8 );
    color += uSunColor * spec * snowAmount * 0.293 * sun;
    return color;
  }

  vec3 shoreFog( vec3 color, vec3 wp, vec3 camPos, vec3 L ) {
    float dist = distance( camPos, wp );
    float fog = 1.0 - exp( - dist * uFogDensity );
    float heightHaze = exp( - max( wp.y, 0.0 ) / 460.0 );
    fog = clamp( fog * ( 0.78 + heightHaze * 0.26 ), 0.0, 0.92 );
    vec3 fogDir = normalize( wp - camPos );
    vec3 fogColor = mix( uFogColor, uFogSunColor, pow( max( dot( fogDir, L ), 0.0 ), 5.0 ) * 0.45 );
    return mix( color, fogColor, fog );
  }

  // The terrain's snow recipe: one map at two scales, valley-to-altitude tint,
  // and a tone from the drift field.
  vec3 snowAlbedoFlat( sampler2D tex, vec2 p, float tone ) {
    vec3 a = texture2D( tex, p * 0.06 ).rgb;
    vec3 b = texture2D( tex, p * 0.26 ).rgb;
    return mix( a, b, 0.42 ) * uSnowValleyColor * ( 0.965 + 0.07 * tone );
  }

  vec3 snowAlbedo( sampler2D tex, vec3 wp, vec3 tri, float tone ) {
    vec3 a = triSample( tex, wp, tri, 0.06 );
    vec3 b = triSample( tex, wp, tri, 0.26 );
    return mix( a, b, 0.42 ) * mix( uSnowValleyColor, uSnowColor, smoothstep( 20.0, 520.0, wp.y ) ) * ( 0.965 + 0.07 * tone );
  }
`;

const surfaceVertex = /* glsl */ `
  #include <common>
  #include <shadowmap_pars_vertex>

  attribute float aLat;
  attribute float aSun;

  varying vec3 vWorldPos;
  varying float vLat;
  varying float vSun;

  void main() {
    vec4 worldPosition = modelMatrix * vec4( position, 1.0 );
    vWorldPos = worldPosition.xyz;
    vLat = aLat;
    vSun = aSun;
    vec3 transformedNormal = normalMatrix * vec3( 0.0, 1.0, 0.0 );
    #include <shadowmap_vertex>
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const lakeFragment = /* glsl */ `
  precision highp float;
  #include <common>
  #include <packing>
  #include <shadowmap_pars_fragment>
  ${SHORE_NOISE_GLSL}
  ${SHORE_LIGHT_GLSL}

  uniform sampler2D uDetail;
  uniform vec4 uDetailRect;
  uniform vec2 uDetailTexel;
  uniform samplerCube uEnvMap;
  uniform sampler2D uNormalMap;
  uniform sampler2D uFracture;
  uniform sampler2D uIceAlbedo;
  uniform sampler2D uIceNormal;
  uniform sampler2D uSnowAlbedo;
  uniform sampler2D uSnowNormal;
  uniform float uTime;

  varying vec3 vWorldPos;
  varying float vLat;
  varying float vSun;

  vec2 rot( vec2 p, float a ) {
    float c = cos( a );
    float s = sin( a );
    return vec2( c * p.x - s * p.y, s * p.x + c * p.y );
  }

  float snowField( vec2 p, float fine ) {
    vec2 uv = ( p - uDetailRect.xy ) * uDetailRect.zw;
    return texture2D( uDetail, uv ).r + ( fine - 0.5 ) * 0.10;
  }

  void main() {
    vec2 p = vWorldPos.xz;
    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length( toCam );
    vec3 V = toCam / dist;
    vec3 L = normalize( uSunDir );

    vec2 duv = ( p - uDetailRect.xy ) * uDetailRect.zw;
    vec4 det = texture2D( uDetail, duv );
    float depth = det.a * ${DEPTH_RANGE.toFixed(1)};
    if ( depth < -0.06 ) discard;

    float near = 1.0 - smoothstep( 240.0, 900.0, dist );
    float fine = fbm3( p * 0.085 );
    float micro = vnoise( p * 0.83 );
    float shadow = shoreShadow();
    float sunVis = vSun;
    float ground = shoreGround( vWorldPos );

    // Open water where the river runs into the lake.
    float rcx = -175.0 + 52.0 * sin( p.y * 0.00195 + 0.4 ) + 20.0 * sin( p.y * 0.00072 - 1.1 );
    float mouth = ( 1.0 - smoothstep( 4.0, 9.5, abs( p.x - rcx ) + ( fine - 0.5 ) * 5.0 ) )
      * ( 1.0 - smoothstep( 915.0, 985.0, p.y ) );

    // Wind-swept snow: long drifts from the baked field with soft edges, a thin
    // dusting around them and a snow fringe wherever the ice meets the shore.
    float field = snowField( p, fine ) + ( micro - 0.5 ) * 0.02;
    float cover = smoothstep( 0.55, 0.645, field );
    float dust = smoothstep( 0.40, 0.56, field ) * 0.55;
    float fringe = 1.0 - smoothstep( 0.25, 2.6, depth + ( fine - 0.5 ) * 1.3 );
    float snow = max( max( cover, dust ), fringe ) * ( 1.0 - mouth );

    // Drift edges stand a few centimetres proud of the ice.
    float e = 1.2;
    float hx = smoothstep( 0.55, 0.645, snowField( p + vec2( e, 0.0 ), fine ) );
    float hz = smoothstep( 0.55, 0.645, snowField( p + vec2( 0.0, e ), fine ) );
    vec2 grad = vec2( hx - cover, hz - cover ) / e;
    vec3 Ns = normalize( vec3( - grad.x * 0.45, 1.0, - grad.y * 0.45 ) );
    vec2 sn2 = texture2D( uSnowNormal, p * 0.26 ).xy * 2.0 - 1.0;
    float driftTone;
    vec3 driftN = shoreDrift( p, driftTone );
    Ns = normalize( Ns + vec3( sn2.x, 0.0, sn2.y ) * 0.14 * near
      + driftN * ( uDriftStrength * 1.5 * ( 1.0 - smoothstep( 900.0, 3600.0, dist ) ) ) );

    // Pressure ridges: broken, snow-capped rubble along the compression lines.
    // The jagged edge is fine detail, so it fades out with distance and the
    // ridge stays one unbroken line from the air.
    float ridgeDetail = 1.0 - smoothstep( 60.0, 260.0, dist );
    float ridge = smoothstep( 0.50, 0.80, det.g
      + ( ( micro - 0.5 ) * 0.26 + ( vnoise( p * 2.1 ) - 0.5 ) * 0.22 ) * ridgeDetail ) * ( 1.0 - mouth );
    float rgx = texture2D( uDetail, duv + vec2( uDetailTexel.x, 0.0 ) ).g - det.g;
    float rgz = texture2D( uDetail, duv + vec2( 0.0, uDetailTexel.y ) ).g - det.g;
    // Lumpy relief: the rubble pile is broken into facets.
    float lump = vnoise( p * 1.7 );
    float lx = vnoise( ( p + vec2( 0.35, 0.0 ) ) * 1.7 ) - lump;
    float lz = vnoise( ( p + vec2( 0.0, 0.35 ) ) * 1.7 ) - lump;
    vec3 Nr = normalize( vec3( - rgx / uDetailTexel.x - lx * 1.6, 0.0, - rgz / uDetailTexel.y - lz * 1.6 ) * 0.9 + vec3( 0.0, 1.0, 0.0 ) );

    // Ice surface: blue-grey, a little wavy, and lighter where it is bubbly.
    vec2 iceUv = p * 0.021;
    vec3 iceTex = texture2D( uIceAlbedo, iceUv ).rgb;
    vec3 iceN = texture2D( uIceNormal, iceUv * 1.9 ).xyz * 2.0 - 1.0;
    vec3 Ni = normalize( vec3( iceN.x * 0.030, 1.0, iceN.y * 0.030 ) );
    if ( mouth > 0.001 ) {
      vec3 mn = texture2D( uNormalMap, vec2( ( p.x - rcx ) * 0.06, ( p.y - uTime * 1.2 ) * 0.03 ) ).xyz * 2.0 - 1.0;
      Ni = normalize( mix( Ni, vec3( mn.x * 0.10, 1.0, mn.y * 0.10 ), mouth ) );
    }
    float ndv = max( dot( Ni, V ), 0.0 );
    float fres = 0.03 + 0.97 * pow( 1.0 - ndv, 4.2 );
    vec3 env = textureCube( uEnvMap, reflect( - V, Ni ) ).rgb;
    env = mix( vec3( dot( env, vec3( 0.3333 ) ) ), env, 0.62 );

    float mott = dot( iceTex, vec3( 0.3333 ) );
    vec3 body = mix( vec3( 0.070, 0.112, 0.140 ), vec3( 0.145, 0.200, 0.232 ), smoothstep( 0.18, 0.62, mott ) );
    body *= 0.86 + 0.28 * smoothstep( 0.3, 0.7, fine );
    body = mix( body, vec3( 0.004, 0.016, 0.024 ), mouth );

    // Fracture network at three plate sizes; the deeper planes are offset by
    // the view ray so they read as lying inside the ice.
    vec2 par = V.xz / max( V.y, 0.16 );
    vec3 fr1 = texture2D( uFracture, rot( p + par * 0.35, 0.35 ) * 0.0075 + 0.37 ).rgb;
    vec3 fr2 = texture2D( uFracture, rot( p + par * 0.90, 1.20 ) * 0.0220 + 0.71 ).rgb;
    float w1 = fwidth( fr1.r );
    float w2 = fwidth( fr2.r );
    // Line half-width is held just above one texel, so the bilinear distance
    // field never breaks a line into dots.
    // Each border is shown or hidden as a whole, so plates merge into
    // irregular sheets instead of a tidy mosaic.
    // (the sum of the two plate tones is the same on both sides of a border,
    // so filtering cannot make the test flicker along the line)
    float v1 = step( 0.40, fract( ( fr1.g + fr1.b ) * 9.7 ) );
    float v2 = step( 0.58, fract( ( fr2.g + fr2.b ) * 7.3 ) );
    float f1 = ( 1.0 - smoothstep( 0.030, 0.042 + w1, fr1.r ) ) * ( 1.0 - smoothstep( 0.05, 0.16, w1 ) ) * v1;
    float f2 = ( 1.0 - smoothstep( 0.030, 0.042 + w2, fr2.r ) ) * ( 1.0 - smoothstep( 0.05, 0.16, w2 ) ) * v2 * near;
    body *= 0.90 + 0.20 * fr1.g;
    vec3 iceCol = body * ( 1.0 - fres ) + env * fres;

    vec3 flatLight = uSkyLight * uAmbientIntensity * 0.86 * mix( 0.68, 1.0, ground )
      + uSunColor * uSunIntensity * pow( max( L.y, 0.0 ), 1.12 ) * shadow * sunVis;
    // White fracture lines glow through the ice.
    float lines = clamp( f1 * 0.55 + f2 * 0.40, 0.0, 1.0 ) * ( 1.0 - mouth );
    iceCol = mix( iceCol, vec3( 0.60, 0.69, 0.74 ) * flatLight, lines * ( 0.46 + 0.22 * near ) );
    // Frosted, wind-polished ice along the shore and under the dusting.
    float frost = clamp( ( 1.0 - smoothstep( 0.4, 3.6, depth ) ) * 0.6 + dust * 0.6, 0.0, 0.85 ) * ( 1.0 - mouth );
    iceCol = mix( iceCol, vec3( 0.50, 0.60, 0.66 ) * flatLight, frost );
    // Through-going cracks: long, slightly wandering lines, snow packed in.
    float wiggle = ( fbm3( p * 0.011 + 40.1 ) - 0.5 ) * 16.0;
    float dl = abs( dot( p - vec2( -330.0, 980.0 ), vec2( -0.497, 0.868 ) ) + wiggle );
    dl = min( dl, abs( dot( p - vec2( -160.0, 1290.0 ), vec2( 0.371, 0.929 ) ) + wiggle ) );
    dl = min( dl, abs( dot( p - vec2( -40.0, 1040.0 ), vec2( -0.958, 0.287 ) ) + wiggle ) );
    float cw = fwidth( dl );
    float crack = ( 1.0 - smoothstep( 0.10, 0.30 + cw, dl ) ) * ( 1.0 - smoothstep( 1.5, 4.0, cw ) ) * ( 1.0 - mouth );
    iceCol = mix( iceCol, vec3( 0.66, 0.74, 0.78 ) * flatLight, crack * 0.85 );
    // Dark waterline under the ridge rubble.
    iceCol *= 1.0 - 0.30 * smoothstep( 0.10, 0.50, det.g ) * ( 1.0 - ridge );

    vec3 snowCol = shoreDiffuse( snowAlbedoFlat( uSnowAlbedo, p, driftTone ), Ns, L, V, shadow, sunVis, ground, 1.0, 1.0 );
    // The rubble line casts a soft shadow onto the snow around it.
    snowCol *= 1.0 - 0.20 * smoothstep( 0.08, 0.42, det.g ) * ( 1.0 - ridge );
    vec2 cell = floor( p * 2.3 );
    float rnd = hash21( cell + 21.4 );
    float sparkle = step( 0.993, rnd ) * pow( max( dot( reflect( - L, Ns ), V ), 0.0 ), 18.0 );
    sparkle *= 0.35 + 0.65 * sin( uTime * 2.1 + rnd * 38.0 );
    snowCol += uSunColor * sparkle * 0.9 * near * shadow * sunVis;

    float cap = smoothstep( 0.35, 0.85, Nr.y );
    vec3 ridgeCol = shoreDiffuse( mix( vec3( 0.40, 0.54, 0.63 ), vec3( 0.84, 0.89, 0.92 ), cap ), Nr, L, V, shadow, sunVis, ground, cap, 1.0 );

    vec3 col = mix( iceCol, snowCol, snow );
    col = mix( col, ridgeCol, ridge );

    // Sun glint on bare ice.
    vec3 H = normalize( V + L );
    float ndh = max( dot( Ni, H ), 0.0 );
    float bare = ( 1.0 - snow ) * ( 1.0 - ridge );
    col += uSunColor * ( pow( ndh, 420.0 ) * 3.2 + pow( ndh, 48.0 ) * 0.22 ) * bare * shadow * sunVis;

    col = shoreFog( col, vWorldPos, cameraPosition, L );
    float alpha = smoothstep( 0.0, 0.45, depth );
    gl_FragColor = vec4( col, alpha );
  }
`;

const riverFragment = /* glsl */ `
  precision highp float;
  #include <common>
  #include <packing>
  #include <shadowmap_pars_fragment>
  ${SHORE_NOISE_GLSL}
  ${SHORE_LIGHT_GLSL}

  uniform samplerCube uEnvMap;
  uniform sampler2D uNormalMap;
  uniform sampler2D uIceAlbedo;
  uniform sampler2D uSnowAlbedo;
  uniform sampler2D uSnowNormal;
  uniform float uTime;

  varying vec3 vWorldPos;
  varying float vLat;
  varying float vSun;

  void main() {
    vec2 p = vWorldPos.xz;
    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length( toCam );
    vec3 V = toCam / dist;
    vec3 L = normalize( uSunDir );
    float lat = vLat;
    float d = abs( lat );
    float z = p.y;
    float side = lat < 0.0 ? -1.0 : 1.0;
    float shadow = shoreShadow();
    float sunVis = vSun;
    float ground = shoreGround( vWorldPos );
    float near = 1.0 - smoothstep( 200.0, 700.0, dist );

    // Border ice: shelves that grow out from both banks, with a ragged edge.
    float shelfNoise = fbm3( vec2( z * 0.021 + side * 3.7, lat * 0.11 ) );
    float jag = vnoise( vec2( lat * 0.45 + side * 9.0, z * 0.16 ) ) - 0.5;
    float edge = 8.6 - shelfNoise * 5.6 + jag * 2.2;
    float shelf = smoothstep( edge - 0.3, edge + 0.3, d );
    float rim = smoothstep( edge + 1.5, edge + 0.1, d ) * shelf;

    // Open water, advected downstream.
    float flow = 1.7;
    vec3 n1 = texture2D( uNormalMap, vec2( lat * 0.055, ( z - uTime * flow ) * 0.021 ) ).xyz * 2.0 - 1.0;
    vec3 n2 = texture2D( uNormalMap, vec2( lat * 0.14 + 0.37, ( z - uTime * flow * 1.35 ) * 0.058 ) ).xyz * 2.0 - 1.0;
    vec3 n3 = texture2D( uNormalMap, vec2( lat * 0.37 + 0.11, ( z - uTime * flow * 1.6 ) * 0.15 ) ).xyz * 2.0 - 1.0;
    vec2 rip = n1.xy * 0.17 + n2.xy * 0.10 + n3.xy * 0.05;
    vec3 Nw = normalize( vec3( rip.x, 1.0, rip.y ) );
    float ndv = max( dot( Nw, V ), 0.0 );
    float fres = 0.02 + 0.98 * pow( 1.0 - ndv, 5.0 );
    vec3 env = textureCube( uEnvMap, reflect( - V, Nw ) ).rgb;
    vec3 body = mix( vec3( 0.004, 0.018, 0.024 ), vec3( 0.012, 0.040, 0.044 ), smoothstep( 0.0, 0.7, 1.0 - d / 12.0 ) );
    vec3 waterCol = body * ( 1.0 - fres ) + env * fres * 0.9;

    vec3 flatLight = uSkyLight * uAmbientIntensity * 0.86 * mix( 0.68, 1.0, ground )
      + uSunColor * uSunIntensity * pow( max( L.y, 0.0 ), 1.12 ) * shadow * sunVis;
    float pan = 0.0;
    // Current streaks: pale, flow-aligned lines in the fast water.
    float streak = smoothstep( 0.52, 0.80, fbm3( vec2( lat * 0.55 + 3.0, ( z - uTime * flow ) * 0.022 ) ) ) * ( 1.0 - shelf );
    waterCol = mix( waterCol, vec3( 0.20, 0.30, 0.36 ) * flatLight, streak * 0.09 );
    // Riffles where the current shears along the shelf edge.
    float riffle = smoothstep( 0.58, 0.78, fbm3( vec2( lat * 0.35, ( z - uTime * flow * 1.1 ) * 0.09 ) ) )
      * smoothstep( edge - 3.6, edge - 0.5, d ) * ( 1.0 - shelf ) * ( 1.0 - pan );
    waterCol = mix( waterCol, vec3( 0.50, 0.58, 0.62 ) * flatLight, riffle * 0.42 );
    // The water darkens in the shadow of the shelf.
    waterCol *= 1.0 - 0.4 * smoothstep( edge - 1.1, edge - 0.1, d ) * ( 1.0 - shelf );
    float rdh = max( dot( Nw, normalize( V + L ) ), 0.0 );
    waterCol += uSunColor * ( pow( rdh, 260.0 ) * 2.6 + pow( rdh, 26.0 ) * 0.2 ) * shadow * sunVis * ( 1.0 - shelf );

    // Shelf ice: grey-blue, snow-loaded further from the water.
    float snowOn = smoothstep( edge + 0.6, edge + 3.4, d + ( fbm3( vec2( lat * 0.3, z * 0.07 ) ) - 0.5 ) * 2.4 );
    vec3 iceAlb = texture2D( uIceAlbedo, p * 0.03 ).rgb;
    iceAlb = mix( vec3( 0.40, 0.50, 0.56 ), iceAlb * vec3( 0.75, 0.95, 1.0 ), 0.45 );
    float driftTone;
    vec3 driftN = shoreDrift( p, driftTone );
    vec3 snowAlb = snowAlbedoFlat( uSnowAlbedo, p, driftTone );
    vec3 Ns = normalize( vec3( 0.0, 1.0, 0.0 ) + driftN * uDriftStrength * snowOn );
    vec3 shelfCol = shoreDiffuse( mix( iceAlb, snowAlb, snowOn ), Ns, L, V, shadow, sunVis, ground, snowOn, 1.0 );
    shelfCol = mix( shelfCol, shelfCol * 1.10 + 0.02, rim );
    // Broken plates along the shelf edge.
    float plate = smoothstep( 0.52, 0.56, vnoise( vec2( lat * 0.9 + side * 4.0, z * 0.33 ) ) ) * ( 1.0 - smoothstep( edge + 0.2, edge + 2.2, d ) );
    shelfCol *= 1.0 - 0.22 * plate * ( 1.0 - snowOn );

    vec3 col = mix( waterCol, shelfCol, shelf );
    col = shoreFog( col, vWorldPos, cameraPosition, L );

    float alpha = ( 1.0 - smoothstep( 15.0, 19.5, d ) )
      * smoothstep( -900.0, -862.0, z )
      * ( 1.0 - smoothstep( 866.0, 905.0, z ) );
    gl_FragColor = vec4( col, alpha );
  }
`;

function makeRippleNormalTexture(size = 256) {
  const period = 8;
  const heights = new Float32Array(size * size);
  const hash = (x, y, seed) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const tile = (x, y, cells, seed) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const x0 = ((xi % cells) + cells) % cells;
    const y0 = ((yi % cells) + cells) % cells;
    const x1 = (x0 + 1) % cells;
    const y1 = (y0 + 1) % cells;
    const a = hash(x0, y0, seed);
    const b = hash(x1, y0, seed);
    const c = hash(x0, y1, seed);
    const d = hash(x1, y1, seed);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      let h = 0;
      let amp = 0.5;
      let cells = period;
      for (let o = 0; o < 4; o++) {
        h += tile(u * cells, v * cells, cells, 17 + o * 7) * amp;
        amp *= 0.5;
        cells *= 2;
      }
      heights[y * size + x] = h;
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heights[y * size + xp] - heights[y * size + xm]) * 3.2;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * 3.2;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      data[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function makeFractureTexture(size = 256, cells = 8) {
  // Tileable fracture network: R = distance to the nearest plate border
  // (in cell units, x2), G = a random tone for the plate, B = the tone of the
  // plate across that border (so each edge can be shown or hidden as a whole).
  const hash = (x, y, seed) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const px = new Float32Array(cells * cells);
  const py = new Float32Array(cells * cells);
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      px[y * cells + x] = 0.12 + 0.76 * hash(x, y, 3);
      py[y * cells + x] = 0.12 + 0.76 * hash(x, y, 7);
    }
  }
  const wrap = (v) => ((v % cells) + cells) % cells;
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    const fy = ((j + 0.5) / size) * cells;
    const ny = Math.floor(fy);
    for (let i = 0; i < size; i++) {
      const fx = ((i + 0.5) / size) * cells;
      const nx = Math.floor(fx);
      let md = 8;
      let mrx = 0;
      let mry = 0;
      let mgx = 0;
      let mgy = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const c = wrap(ny + oy) * cells + wrap(nx + ox);
          const rx = ox + px[c] - (fx - nx);
          const ry = oy + py[c] - (fy - ny);
          const d = rx * rx + ry * ry;
          if (d < md) { md = d; mrx = rx; mry = ry; mgx = ox; mgy = oy; }
        }
      }
      const tone = hash(wrap(nx + mgx), wrap(ny + mgy), 13);
      md = 8;
      let other = 0;
      for (let oy = -2; oy <= 2; oy++) {
        for (let ox = -2; ox <= 2; ox++) {
          const cx = wrap(nx + mgx + ox);
          const cy = wrap(ny + mgy + oy);
          const c = cy * cells + cx;
          const rx = mgx + ox + px[c] - (fx - nx);
          const ry = mgy + oy + py[c] - (fy - ny);
          const dx = rx - mrx;
          const dy = ry - mry;
          const dd = dx * dx + dy * dy;
          if (dd > 1e-6) {
            const dist = (0.5 * (mrx + rx) * dx + 0.5 * (mry + ry) * dy) / Math.sqrt(dd);
            if (dist < md) {
              md = dist;
              other = hash(cx, cy, 29);
            }
          }
        }
      }
      const k = (j * size + i) * 4;
      data[k] = Math.round(clamp(md * 2) * 255);
      data[k + 1] = Math.round(tone * 255);
      data[k + 2] = Math.round(other * 255);
      data[k + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

// R: wind-blown snow field, G: pressure ridges, B: unused, A: water depth over
// the lake bed (0..DEPTH_RANGE metres). Cracks are drawn analytically in the
// shader: the map is too coarse to hold thin lines.
function bakeLakeDetail(sample) {
  const W = 384;
  const H = 384;
  const minX = LAKE.x - LAKE.rx * 1.2;
  const minZ = LAKE.z - LAKE.rz * 1.2;
  const sx = LAKE.rx * 2.4;
  const sz = LAKE.rz * 2.4;
  const noise = new Noise(4471);
  const windX = 0.83;
  const windZ = 0.56;
  const count = W * H;
  const cover = new Float32Array(count);
  const ridge = new Float32Array(count);
  const crack = new Float32Array(count);
  const depth = new Float32Array(count);

  const warpX = (x, z) => x + (noise.fbm(x * 0.004 + 3.1, z * 0.004 - 7.7, 2) - 0.5) * 90;
  const warpZ = (x, z) => z + (noise.fbm(x * 0.004 - 9.3, z * 0.004 + 2.9, 2) - 0.5) * 90;
  const fRidge = (x, z) => noise.fbm(x * 0.0036 + 71.3, z * 0.0036 - 43.1, 3);
  const e = 1.5;

  for (let j = 0; j < H; j++) {
    const z = minZ + ((j + 0.5) / H) * sz;
    for (let i = 0; i < W; i++) {
      const x = minX + ((i + 0.5) / W) * sx;
      const k = j * W + i;
      const d = LAKE.waterLevel - sample(x, z);
      depth[k] = d;

      const wx = warpX(x, z);
      const wz = warpZ(x, z);
      const along = wx * windX + wz * windZ;
      const across = -wx * windZ + wz * windX;
      cover[k] = noise.fbm(along * 0.0034 + 11.3, across * 0.030 - 5.1, 4) * 0.52
        + noise.fbm(along * 0.0120 + 3.3, across * 0.110 + 8.7, 3) * 0.26
        + noise.fbm(wx * 0.0085 + 31.7, wz * 0.0085 + 17.9, 3) * 0.22;

      const fr = fRidge(x, z);
      const gr = Math.hypot(fRidge(x + e, z) - fRidge(x - e, z), fRidge(x, z + e) - fRidge(x, z - e)) / (2 * e);
      const region = smoothstep(0.5, 0.58, noise.fbm(x * 0.0021 - 17.3, z * 0.0021 + 9.1, 2));
      ridge[k] = (1 - smoothstep(0.0, 2.6, Math.abs(fr - 0.5) / Math.max(gr, 1e-5))) * region * smoothstep(2.5, 5.0, d);

      const c = 0;
      crack[k] = c * smoothstep(0.6, 2.2, d);
    }
  }

  // Normalise the snow field so the shader threshold gives a fixed coverage.
  const sorted = Array.from(cover.filter((_, index) => index % 7 === 0)).sort((a, b) => a - b);
  const p5 = sorted[Math.floor(sorted.length * 0.05)];
  const p50 = sorted[Math.floor(sorted.length * 0.5)];
  const p95 = sorted[Math.floor(sorted.length * 0.95)];
  const span = Math.max(p95 - p5, 1e-4);

  const data = new Uint8Array(count * 4);
  for (let k = 0; k < count; k++) {
    data[k * 4] = Math.round(clamp(0.5 + ((cover[k] - p50) / span) * 0.9) * 255);
    data[k * 4 + 1] = Math.round(clamp(ridge[k]) * 255);
    data[k * 4 + 2] = Math.round(clamp(crack[k]) * 255);
    data[k * 4 + 3] = Math.round(clamp(depth[k] / DEPTH_RANGE) * 255);
  }
  const texture = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return { texture, rect: new THREE.Vector4(minX, minZ, 1 / sx, 1 / sz), texel: new THREE.Vector2(sx / W, sz / H) };
}

export function lakePoint(r, angle, out = new THREE.Vector3()) {
  const dx = Math.cos(angle) * LAKE.rx * r;
  const dz = Math.sin(angle) * LAKE.rz * r;
  const cos = Math.cos(LAKE.rot);
  const sin = Math.sin(LAKE.rot);
  return out.set(LAKE.x + dx * cos + dz * sin, LAKE.waterLevel, LAKE.z - dx * sin + dz * cos);
}

function buildLake(sunAt) {
  const segments = 96;
  const positions = [LAKE.x, LAKE.waterLevel, LAKE.z];
  const lats = [0];
  const suns = [sunAt(LAKE.x, LAKE.z)];
  const normals = [0, 1, 0];
  const indices = [];
  const point = new THREE.Vector3();
  for (let i = 0; i < segments; i++) {
    lakePoint(1.05, (i / segments) * Math.PI * 2, point);
    positions.push(point.x, LAKE.waterLevel, point.z);
    lats.push(0);
    suns.push(sunAt(point.x, point.z));
    normals.push(0, 1, 0);
    indices.push(0, i + 1, ((i + 1) % segments) + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('aLat', new THREE.Float32BufferAttribute(lats, 1));
  geo.setAttribute('aSun', new THREE.Float32BufferAttribute(suns, 1));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

function buildRiver(sunAt) {
  const start = -900;
  const end = 905;
  const step = 5;
  const cols = [-26, -13, 0, 13, 26];
  const count = Math.floor((end - start) / step) + 1;
  const positions = [];
  const lats = [];
  const suns = [];
  const normals = [];
  const indices = [];
  for (let i = 0; i < count; i++) {
    const z = start + i * step;
    const x = riverCenterX(z);
    const y = riverWaterY(z);
    const dx = riverCenterX(z + 4) - riverCenterX(z - 4);
    const len = Math.hypot(dx, 8);
    const nx = 8 / len;
    const nz = -dx / len;
    for (let c = 0; c < cols.length; c++) {
      positions.push(x + nx * cols[c], y, z + nz * cols[c]);
      lats.push(cols[c]);
      suns.push(sunAt(x + nx * cols[c], z + nz * cols[c]));
      normals.push(0, 1, 0);
    }
    if (i < count - 1) {
      const a = i * cols.length;
      const b = a + cols.length;
      for (let c = 0; c < cols.length - 1; c++) {
        indices.push(a + c, b + c, a + c + 1, b + c, b + c + 1, a + c + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('aLat', new THREE.Float32BufferAttribute(lats, 1));
  geo.setAttribute('aSun', new THREE.Float32BufferAttribute(suns, 1));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

function createSurfaceMaterial(fragmentShader, uniforms) {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, {}]),
    vertexShader: surfaceVertex,
    fragmentShader,
    lights: true,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
}

export function createWater(terrain, { anisotropy = 4, ice = null } = {}) {
  const group = new THREE.Group();
  group.name = 'River and lake';
  const sample = createExactSampler(terrain);
  const sunAt = createSunSampler(terrain);
  const shared = terrainUniforms(terrain);
  const rippleMap = makeRippleNormalTexture(256);
  const fractureMap = makeFractureTexture(512);
  const detail = bakeLakeDetail(sample);
  lastDetail = detail;
  lastTerrain = terrain;
  for (const texture of [rippleMap, fractureMap, detail.texture]) texture.anisotropy = anisotropy;
  if (ice) {
    for (const texture of [ice.diffuse, ice.normal, ice.roughness]) {
      if (texture) texture.anisotropy = anisotropy;
    }
  }

  const common = {
    uEnvMap: { value: null },
    uNormalMap: { value: rippleMap },
    uFracture: { value: fractureMap },
    uIceAlbedo: { value: ice?.diffuse || whiteTexture() },
    uIceNormal: { value: ice?.normal || flatNormalTexture() },
    uSnowAlbedo: shared.uSnowAlbedo,
    uSnowNormal: shared.uSnowNormal,
    uDriftTex: shared.uDriftTex,
    uDriftStrength: shared.uDriftStrength,
    uCanopyShadow: shared.uCanopyShadow,
    uShadowMin: shared.uShadowMin,
    uShadowSize: shared.uShadowSize,
    uSunDir: { value: new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z) },
    uSunColor: shared.uSunColor,
    uSkyLight: shared.uSkyLight,
    uGroundLight: shared.uGroundLight,
    uSnowValleyColor: shared.uSnowValleyColor,
    uSnowColor: shared.uSnowColor,
    uFogColor: shared.uFogColor,
    uFogSunColor: shared.uFogSunColor,
    uSunIntensity: shared.uSunIntensity,
    uAmbientIntensity: shared.uAmbientIntensity,
    uFogDensity: shared.uFogDensity,
    uTime: { value: 0 },
  };

  const lakeMaterial = createSurfaceMaterial(lakeFragment);
  const riverMaterial = createSurfaceMaterial(riverFragment);
  for (const material of [lakeMaterial, riverMaterial]) {
    Object.assign(material.uniforms, common);
  }
  lakeMaterial.uniforms.uDetail = { value: detail.texture };
  lakeMaterial.uniforms.uDetailRect = { value: detail.rect };
  lakeMaterial.uniforms.uDetailTexel = { value: detail.texel };

  const lake = new THREE.Mesh(buildLake(sunAt), lakeMaterial);
  lake.name = 'Frozen lake';
  lake.renderOrder = 1;
  lake.receiveShadow = true;
  const river = new THREE.Mesh(buildRiver(sunAt), riverMaterial);
  river.name = 'River';
  river.renderOrder = 1;
  river.receiveShadow = true;
  group.add(lake, river);

  return {
    group,
    lake,
    river,
    materials: [lakeMaterial, riverMaterial],
    detail,
    update(time) {
      lakeMaterial.uniforms.uTime.value = time;
      riverMaterial.uniforms.uTime.value = time;
    },
    captureEnvironment(renderer, scene, sky) {
      const rt = new THREE.WebGLCubeRenderTarget(256, {
        type: THREE.HalfFloatType,
        generateMipmaps: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      });
      const cubeCamera = new THREE.CubeCamera(1, 15000, rt);
      cubeCamera.position.set(LAKE.x, LAKE.waterLevel + 3, LAKE.z);
      const skyPos = sky.mesh.position.clone();
      sky.mesh.position.copy(cubeCamera.position);
      group.visible = false;
      const oldToneMapping = renderer.toneMapping;
      renderer.toneMapping = THREE.NoToneMapping;
      cubeCamera.update(renderer, scene);
      renderer.toneMapping = oldToneMapping;
      sky.mesh.position.copy(skyPos);
      group.visible = true;
      for (const material of this.materials) material.uniforms.uEnvMap.value = rt.texture;
      this.envRT = rt;
    },
  };
}
