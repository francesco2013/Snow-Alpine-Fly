import * as THREE from 'three';
import { terrainHeight, createHeightFieldSampler, SUN_DIR } from './mountains.js';
import { SKY_HAZE_LINEAR, SKY_HAZE_SUN_LINEAR } from './sky.js';
import { clamp, smoothstep } from './noise.js';

export const TERRAIN_SIZE = 6200;
export const TERRAIN_CENTER_Z = -200;
export const TERRAIN_SEGMENTS = typeof window !== 'undefined' && window.innerWidth < 760 ? 512 : 832;

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

const vertexShader = /* glsl */ `
  #include <common>
  #include <shadowmap_pars_vertex>

  attribute float aSun;
  attribute float aOcc;
  attribute vec2 aCurv;
  attribute float aFlow;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vSun;
  varying float vOcc;
  varying vec2 vCurv;
  varying float vFlow;

  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vSun = aSun;
    vOcc = aOcc;
    vCurv = aCurv;
    vFlow = aFlow;
    vec3 objectNormal = normal;
    vec3 transformedNormal = normalMatrix * objectNormal;
    #include <shadowmap_vertex>
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;
  #include <common>
  #include <packing>
  #include <shadowmap_pars_fragment>

  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyLight;
  uniform vec3 uGroundLight;
  uniform vec3 uSnowColor;
  uniform vec3 uSnowValleyColor;
  uniform vec3 uRockDark;
  uniform vec3 uRockLight;
  uniform vec3 uAlpenglow;
  uniform vec3 uForestColor;
  uniform vec3 uCanopyAlbedo;
  uniform sampler2D uCanopyShadow;
  uniform vec2 uShadowMin;
  uniform float uShadowSize;
  uniform vec3 uFogColor;
  uniform vec3 uFogSunColor;
  uniform vec3 uCameraPos;
  uniform float uTime;
  uniform sampler2D uSnowAlbedo;
  uniform sampler2D uSnowNormal;
  uniform sampler2D uSnowAO;
  uniform sampler2D uRockAlbedo;
  uniform sampler2D uRockAlbedo2;
  uniform sampler2D uRockNormal;
  uniform sampler2D uRockAO;
  uniform sampler2D uMacroSnow;
  uniform sampler2D uMacroRock;
  uniform sampler2D uMacroAlbedo;
  uniform sampler2D uClouds;
  uniform sampler2D uForestAlbedo;
  uniform sampler2D uDriftTex;
  uniform float uSnowScale;
  uniform float uSnowDetailScale;
  uniform float uRockScale;
  uniform float uNormalStrength;
  uniform float uDriftStrength;
  uniform float uSunIntensity;
  uniform float uAmbientIntensity;
  uniform float uFogDensity;
  uniform float uDetailStrength;
  uniform float uDebug;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vSun;
  varying float vOcc;
  varying vec2 vCurv;
  varying float vFlow;

  const vec3 ROCK_LUMA = vec3(0.30, 0.55, 0.15);

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm2(vec2 p) {
    float n = vnoise(p) * 0.58;
    p = p * 2.03 + 17.1;
    n += vnoise(p) * 0.28;
    p = p * 2.01 - 8.4;
    n += vnoise(p) * 0.14;
    return n;
  }

  float fbm3(vec2 p) {
    float n = vnoise(p) * 0.5;
    p = p * 2.02 + 9.2;
    n += vnoise(p) * 0.28;
    p = p * 2.04 - 3.7;
    n += vnoise(p) * 0.15;
    p = p * 2.01 + 12.9;
    n += vnoise(p) * 0.07;
    return n;
  }

  // Biplanar mapping: one projection on gentle ground, two on steep faces.
  // Explicit gradients keep the mip level right inside the branches.
  vec4 biSample(sampler2D tex, vec3 p, vec3 n, float scale) {
    vec3 an = abs(n);
    an *= an;
    an *= an;
    an *= an;
    vec2 uvx = p.zy * scale;
    vec2 uvy = p.xz * scale;
    vec2 uvz = p.xy * scale;
    vec2 ax = dFdx(uvx);
    vec2 bx = dFdy(uvx);
    vec2 ay = dFdx(uvy);
    vec2 by = dFdy(uvy);
    vec2 az = dFdx(uvz);
    vec2 bz = dFdy(uvz);
    if (an.y >= an.x && an.y >= an.z) {
      vec4 c = textureGrad(tex, uvy, ay, by);
      float sum = an.x + an.z;
      if (sum < 0.03 * an.y) return c;
      if (an.x > an.z) return mix(c, textureGrad(tex, uvx, ax, bx), an.x / sum);
      return mix(c, textureGrad(tex, uvz, az, bz), an.z / sum);
    }
    if (an.x >= an.z) {
      vec4 c = textureGrad(tex, uvx, ax, bx);
      if (an.y < 0.03 * an.x) return c;
      return mix(c, textureGrad(tex, uvy, ay, by), an.y / (an.x + an.y));
    }
    vec4 c = textureGrad(tex, uvz, az, bz);
    if (an.y < 0.03 * an.z) return c;
    return mix(c, textureGrad(tex, uvy, ay, by), an.y / (an.z + an.y));
  }

  // Same projection, but returns the tangent-space normal as a world-space
  // offset so cliffs get relief along the right axes.
  vec3 biNormal(sampler2D tex, vec3 p, vec3 n, float scale) {
    vec3 an = abs(n);
    an *= an;
    an *= an;
    an *= an;
    vec2 uvx = p.zy * scale;
    vec2 uvy = p.xz * scale;
    vec2 uvz = p.xy * scale;
    vec2 ax = dFdx(uvx);
    vec2 bx = dFdy(uvx);
    vec2 ay = dFdx(uvy);
    vec2 by = dFdy(uvy);
    vec2 az = dFdx(uvz);
    vec2 bz = dFdy(uvz);
    if (an.y >= an.x && an.y >= an.z) {
      vec2 ty = textureGrad(tex, uvy, ay, by).xy * 2.0 - 1.0;
      vec3 c = vec3(ty.x, 0.0, ty.y);
      float sum = an.x + an.z;
      if (sum < 0.03 * an.y) return c;
      if (an.x > an.z) {
        vec2 t = textureGrad(tex, uvx, ax, bx).xy * 2.0 - 1.0;
        return mix(c, vec3(0.0, t.y, t.x), an.x / sum);
      }
      vec2 t = textureGrad(tex, uvz, az, bz).xy * 2.0 - 1.0;
      return mix(c, vec3(t.x, t.y, 0.0), an.z / sum);
    }
    if (an.x >= an.z) {
      vec2 tx = textureGrad(tex, uvx, ax, bx).xy * 2.0 - 1.0;
      vec3 c = vec3(0.0, tx.y, tx.x);
      if (an.y < 0.03 * an.x) return c;
      vec2 t = textureGrad(tex, uvy, ay, by).xy * 2.0 - 1.0;
      return mix(c, vec3(t.x, 0.0, t.y), an.y / (an.x + an.y));
    }
    vec2 tz = textureGrad(tex, uvz, az, bz).xy * 2.0 - 1.0;
    vec3 c = vec3(tz.x, tz.y, 0.0);
    if (an.y < 0.03 * an.z) return c;
    vec2 t = textureGrad(tex, uvy, ay, by).xy * 2.0 - 1.0;
    return mix(c, vec3(t.x, 0.0, t.y), an.y / (an.z + an.y));
  }

  void main() {
    vec3 wp = vWorldPos;
    vec3 Ng = normalize(vNormal);
    vec3 toCam = uCameraPos - wp;
    float camDist = length(toCam);
    vec3 V = toCam / max(camDist, 0.001);
    vec3 L = normalize(uSunDir);

    float detailFade = 1.0 - smoothstep(380.0, 1900.0, camDist);
    float driftFade = 1.0 - smoothstep(1600.0, 6000.0, camDist);
    // Sub-20 m noise is beautiful underfoot and pure aliasing at 2 km. Fade it
    // before it turns the snow edge and the strata into moire.
    float nearDetail = 1.0 - smoothstep(220.0, 1500.0, camDist);

    float macro = fbm2(wp.xz * 0.0034 + vec2(wp.y * 0.0012, -3.2));
    float mid = fbm3(wp.xz * 0.021 + vec2(7.4, wp.y * 0.007));
    float fine = vnoise(wp.xz * 0.15 + vec2(-4.0, 8.0));
    float wall = smoothstep(0.45, 0.68, 1.0 - Ng.y);
    if (wall > 0.01) {
      // On a face, ground-plane noise smears into vertical streaks, so the
      // same fields are evaluated in the plane of the wall instead.
      vec2 wuv = vec2((wp.x - wp.z) * 0.7071, wp.y);
      float midWall = vnoise(wuv * 0.021 + vec2(7.4, 1.3)) * 0.62
        + vnoise(wuv * 0.047 + vec2(-3.1, 9.2)) * 0.38;
      float fineWall = vnoise(wuv * 0.15 + vec2(-4.0, 8.0));
      mid = mix(mid, midWall, wall);
      fine = mix(fine, fineWall, wall);
    }

    // Canopy bake: R = light reaching the ground, G = canopy openness.
    vec2 canopyUv = (wp.xz - uShadowMin) / uShadowSize;
    vec4 canopyTex = texture2D(uCanopyShadow, canopyUv);
    float ground = clamp(canopyTex.r, 0.0, 1.0);
    float cover = clamp((1.0 - canopyTex.g) / 0.42, 0.0, 1.0);

    // Snow holds on slopes up to about 50 degrees. Convex ribs and crests are
    // scoured by the wind, hollows and drainage lines collect the drift.
    float altitude = smoothstep(280.0, 780.0, wp.y);
    float convex = vCurv.x;
    float hollow = -vCurv.y;
    float gully = smoothstep(0.30, 0.75, vFlow);
    float hold = Ng.y
      + (macro - 0.5) * 0.10
      + (mid - 0.5) * 0.12
      - convex * 0.20 * smoothstep(120.0, 420.0, wp.y)
      + hollow * 0.24
      + gully * 0.14
      + altitude * 0.03;
    float steep = 1.0 - smoothstep(0.45, 0.75, Ng.y);
    // Bedding: snow settles on the ledges of bedded rock. The bands are
    // tilted, warped and broken up along their length, so they read as ledges
    // on the steepest faces and never as even stripes.
    if (wall > 0.01) {
      float bedCoord = wp.y + wp.x * 0.18 - wp.z * 0.07
        + (mid - 0.5) * 22.0 + (vnoise(wp.xz * 0.0045 + 3.1) - 0.5) * 60.0;
      float band = smoothstep(0.62, 0.98, sin(bedCoord * 0.42));
      float broken = smoothstep(0.38, 0.62, vnoise(vec2(bedCoord * 0.06, (wp.x - wp.z) * 0.021) + 11.0));
      hold += band * broken * 0.22 * wall;
    }

    // Rock scans, only where snow could possibly give way to rock: 0 = crack
    // or shadowed joint, 1 = weathered face. A gentle warp hides the lattice
    // of the tiling textures, and each scan is read at the scale that suits
    // the distance (22 m up close, 250 m across the valley), so the faces
    // never show a repeating grid.
    float ledge = 0.4;
    vec3 rockN = vec3(0.0);
    vec3 pw = wp;
    if (hold < 0.74) {
      pw = wp + vec3(vnoise(wp.zx * 0.011), 0.0, vnoise(wp.xz * 0.011 + 7.3)) * 9.0;
      float farMix = smoothstep(300.0, 1200.0, camDist);
      float lumA = 0.0;
      if (farMix < 0.99) {
        lumA = (dot(biSample(uRockAlbedo, pw, Ng, uRockScale).rgb, ROCK_LUMA) - 0.037) * 13.7;
      }
      if (farMix > 0.01) {
        float lumFar = (dot(biSample(uRockAlbedo, pw, Ng, uRockScale * 0.09).rgb, ROCK_LUMA) - 0.037) * 13.7;
        lumA = farMix > 0.99 ? lumFar : mix(lumA, lumFar, farMix);
      }
      float lumB = (dot(biSample(uRockAlbedo2, pw, Ng, uRockScale * 0.34).rgb, ROCK_LUMA) - 0.03) * 4.55;
      ledge = clamp(mix(lumA, lumB, 0.45), 0.0, 1.0);
    }

    // The snow edge is crisp: on steep ground the bedded rock scan and the
    // fine noise decide where it clings, so ledges and joints keep it.
    // Far snow edges come from the rock scan at a coarse mip; soften them so
// they do not staircase, while keeping the near edge crisp.
    float ledgeWeight = 0.30 * mix(0.55, 1.0, nearDetail);
    float edgeSoft = mix(0.075, 0.040, nearDetail);
    float snow = smoothstep(0.575 - edgeSoft, 0.575 + edgeSoft,
      hold + (fine - 0.5) * mix(0.018, 0.145, nearDetail) + (ledge - 0.4) * ledgeWeight * steep);
    float dust = smoothstep(0.64, 0.76, mid * 0.55 + mix(0.5, fine, nearDetail) * 0.45 + hollow * 0.3) * 0.5;
    snow = max(snow, dust);

    vec3 rockColor = uRockDark;
    float streak = 0.0;
    if (snow < 0.996) {
      // Cold gneiss: the downloads are rust and ochre, so only their structure
      // is kept and the colour comes from the rock palette.
      rockColor = mix(uRockDark, uRockLight, ledge);
      rockColor *= 0.82 + 0.44 * mix(0.5, mid, 0.35 + 0.65 * nearDetail);
      // Bedding bands: the geometry already steps into ledges, but the faces
      // need a colour change across each bed or they read as one grey sheet.
      float strata = 0.5 + 0.5 * sin(
        (wp.y + wp.x * 0.18 - wp.z * 0.07 + (mid - 0.5) * 22.0) * 0.42 + 1.1
      );
      rockColor *= 0.82 + 0.30 * strata * wall * nearDetail;
      // A little iron staining and lichen keeps the grey from going dead.
      rockColor = mix(rockColor, rockColor * vec3(1.10, 1.0, 0.86), smoothstep(0.45, 0.85, macro) * 0.6);
      streak = vnoise(vec2((wp.x + wp.z) * 0.11, wp.y * 0.012 + 3.7));
      rockColor *= 1.0 - 0.28 * steep * smoothstep(0.45, 0.85, streak);
      rockColor *= mix(0.84, 1.05, smoothstep(120.0, 700.0, wp.y));
      // Joints and cracks at three scales, cross-faded by distance.
      float wA = 1.0 - smoothstep(250.0, 800.0, camDist);
      float wC = smoothstep(900.0, 2600.0, camDist);
      if (wA > 0.01) rockN += biNormal(uRockNormal, pw, Ng, uRockScale) * wA;
      if (wA < 0.99) rockN += biNormal(uRockNormal, pw, Ng, uRockScale * 0.27) * ((1.0 - wA) * (1.0 - wC));
      if (wC > 0.01) rockN += biNormal(uRockNormal, pw, Ng, uRockScale * 0.09) * wC;
    }

    vec3 snowColor = uSnowColor;
    vec3 snowN = vec3(0.0);
    vec3 driftN = vec3(0.0);
    float snowAO = 1.0;
    float snowRough = 0.62;
    if (snow > 0.004) {
      vec3 sA = biSample(uSnowAlbedo, wp, Ng, uSnowScale).rgb;
      vec3 sB = biSample(uSnowAlbedo, wp, Ng, uSnowDetailScale).rgb;
      snowColor = mix(sA, sB, 0.42);
      // 4K macro albedo breaks up kilometres of white without touching the
      // near-field scan colour.
      vec3 macroAlbedo = biSample(uMacroAlbedo, wp, Ng, 1.0 / 420.0).rgb;
      snowColor *= mix(vec3(1.0), macroAlbedo * 1.04, 0.35);
      snowColor *= mix(uSnowValleyColor, uSnowColor, smoothstep(20.0, 520.0, wp.y));
      snowColor *= 0.95 + 0.10 * mix(0.5, mid, 0.3 + 0.7 * nearDetail);
      // Hollows hold colder, slightly bluer snow.
      snowColor *= mix(vec3(1.0), vec3(0.93, 0.97, 1.05), smoothstep(0.02, 0.4, hollow));
      snowN = biNormal(uSnowNormal, wp, Ng, uSnowDetailScale);

      // Wind relief at 420 m and 140 m. This is the layer that gives distant
      // snowfields their dunes and makes the massif read as snow, not paper.
      vec3 macroSnowN =
        biNormal(uMacroSnow, wp, Ng, 1.0 / 420.0) * 1.00
        + biNormal(uMacroSnow, wp + vec3(37.0, 11.0, -23.0), Ng, 1.0 / 137.0) * 0.55;
      snowN += macroSnowN * 1.95;

      vec4 macroPack = biSample(uMacroSnow, wp, Ng, 1.0 / 420.0);
      snowAO = mix(1.0, macroPack.b, 0.55);
      snowRough = mix(0.62, macroPack.a, 0.45);
      float scanAO = biSample(uSnowAO, wp, Ng, uSnowScale).r;
      snowAO *= mix(0.72, 1.0, scanAO);

      // Wind drifts: long along the prevailing wind, short across it.
      vec2 w = vec2(wp.x * 0.82 + wp.z * 0.57, -wp.x * 0.57 + wp.z * 0.82);
      vec3 d1 = texture2D(uDriftTex, w * vec2(1.0 / 96.0, 1.0 / 17.0)).rgb;
      vec3 d2 = texture2D(uDriftTex, w * vec2(1.0 / 420.0, 1.0 / 75.0) + 0.37).rgb;
      vec2 ds = (d1.rg * 2.0 - 1.0) * 0.55 + (d2.rg * 2.0 - 1.0) * 0.75;
      driftN = vec3(ds.x * 0.82 - ds.y * 0.57, 0.0, ds.x * 0.57 + ds.y * 0.82);
      snowColor *= 0.965 + 0.07 * mix(d2.b, d1.b, 0.4);
    }

    // Forest floor follows the trees that are really there.
    float clearing = vnoise(wp.xz * 0.0042 + vec2(17.0, 8.2));
    float belt = smoothstep(58.0, 102.0, wp.y)
      * (1.0 - smoothstep(500.0, 630.0, wp.y))
      * smoothstep(0.2, 0.44, Ng.y);
    float forestZone = belt * (0.14 * smoothstep(0.3, 0.7, clearing) + 0.86 * cover);
    vec3 forestFloor = uForestColor;
    if (forestZone > 0.004) {
      vec3 forestTex = biSample(uForestAlbedo, wp, Ng, 0.105).rgb;
      forestFloor = mix(uForestColor, forestTex * vec3(0.46, 0.7, 0.48), 0.72);
      forestFloor = mix(forestFloor, rockColor * vec3(0.22, 0.28, 0.22), 0.22);
      forestFloor = mix(forestFloor, snowColor * 0.52, 0.08 + 0.16 * smoothstep(0.52, 0.9, mid));
      forestFloor *= 0.62 + 0.38 * mid;
    }

    vec3 albedo = mix(rockColor, snowColor, snow);
    albedo = mix(albedo, forestFloor, clamp(forestZone * 1.04, 0.0, 0.95));
    albedo *= mix(0.68, 1.0, ground);

    // Rock relief has to survive across the valley; snow micro-relief is for
    // close range only.
    // Bedded/cracked rock at two macro scales. The 4K scan supplies the joint
    // detail; these add the ledges and buttresses a cliff shows at 100-500 m.
    if (snow < 0.996) {
      vec3 macroRockN =
        biNormal(uMacroRock, pw, Ng, 1.0 / 300.0) * 1.15
        + biNormal(uMacroRock, pw + vec3(-19.0, 7.0, 31.0), Ng, 1.0 / 97.0) * 0.55;
      rockN += macroRockN * 1.60;
    }
    float rockAO = 1.0;
    if (snow < 0.996) {
      vec4 rockPack = biSample(uMacroRock, pw, Ng, 1.0 / 300.0);
      float scanAO = biSample(uRockAO, pw, Ng, uRockScale).r;
      rockAO = mix(1.0, rockPack.b, 0.62) * mix(0.70, 1.0, scanAO);
    }

    float detail = uNormalStrength * (0.6 + 0.4 * uDetailStrength);
    float rockFade = 1.0 - smoothstep(2600.0, 7500.0, camDist);
    float snowFade = 1.0 - smoothstep(380.0, 1900.0, camDist);
    vec3 relief = driftN * (driftFade * snow * uDriftStrength);
    vec3 N = normalize(Ng + mix(rockN * rockFade, snowN * snowFade, snow) * detail + relief);
    vec3 Nd = normalize(Ng + mix(rockN * rockFade, snowN * (0.5 * snowFade), snow) * detail + relief);

    float ndl = max(dot(Nd, L), 0.0);
    float sun = pow(ndl, 1.12) * vSun;

    float sunShadow = 1.0;
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      sunShadow = getShadow(
        directionalShadowMap[0],
        directionalLightShadows[0].shadowMapSize,
        directionalLightShadows[0].shadowIntensity,
        directionalLightShadows[0].shadowBias,
        directionalLightShadows[0].shadowRadius,
        vDirectionalShadowCoord[0]
      );
    #endif
    sun *= sunShadow;
    // Cloud shadows: the same Blender cloud field, projected on the ground and
    // drifting slowly. Broad banks read as the valley passing in and out of sun.
    vec2 cloudUv = wp.xz * 0.000165 + vec2(uTime * 0.0000042, uTime * 0.0000014);
    float cloudBank = texture2D(uClouds, cloudUv).b;
    float cloudShade = mix(0.70, 1.0, smoothstep(0.30, 0.66, cloudBank));
    sun *= cloudShade;
    float hemi = 0.5 + 0.5 * N.y;
    vec3 ambient = mix(uGroundLight, uSkyLight, hemi) * vOcc * mix(rockAO, snowAO, snow);
    ambient *= mix(0.68, 1.0, ground);

    // Sunlit snowfields throw a lot of light back up at shaded walls.
    vec3 bounce = vec3(0.50, 0.52, 0.56) * ((1.0 - 0.5 * N.y) * uAmbientIntensity * vOcc);
    vec3 color = albedo * (ambient * uAmbientIntensity * 0.86 + bounce + uSunColor * uSunIntensity * sun);
    color += albedo * uSunColor * 0.16 * smoothstep(0.18, 0.7, sun) * snow;

    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    float back = pow(max(dot(-V, L), 0.0), 2.0);
    color += uSunColor * fresnel * snow * back * 0.62;
    color += uSkyLight * snow * (0.10 + 0.16 * smoothstep(0.2, 0.9, N.y));

    // Snow in shadow is lit by the sky, not black: a blue fill keeps tree and
    // cloud shadows readable instead of punching holes in the snow.
    color += albedo * uSkyLight * snow * (1.0 - sun) * 0.42;
    float shadowTint = (1.0 - sun) * (1.0 - ground) * 0.22;
    color += uSkyLight * snow * shadowTint;

    float roughness = mix(0.62, snowRough, snow);
    vec3 H = normalize(V + L);
    float specPower = mix(28.0, 130.0, 1.0 - roughness);
    float spec = pow(max(dot(N, H), 0.0), specPower);
    color += uSunColor * spec * snow * (0.16 + 0.35 * (1.0 - roughness)) * sun;

    float sparkleFade = 1.0 - smoothstep(40.0, 380.0, camDist);
    if (sparkleFade > 0.01 && snow > 0.3) {
      vec2 cell = floor(wp.xz * 2.3 + wp.y * 0.4);
      float rnd = hash21(cell + 21.4);
      float sparkle = step(0.993, rnd) * pow(max(dot(reflect(-L, N), V), 0.0), 18.0);
      sparkle *= 0.35 + 0.65 * sin(uTime * 2.1 + rnd * 38.0);
      color += uSunColor * sparkle * snow * 1.5 * sparkleFade * (0.4 + 0.6 * uDetailStrength);
    }

    // Beyond the range where crowns resolve, the forest itself is painted on
    // the ground, in the same colour the far tree billboards fade to.
    float farPaint = smoothstep(700.0, 1900.0, camDist) * smoothstep(0.15, 0.8, cover);
    if (farPaint > 0.003) {
      vec3 canopyLight = mix(uGroundLight, uSkyLight, 0.7) * (uAmbientIntensity * 0.86)
        + uSunColor * (uSunIntensity * 0.28 * vSun * sunShadow);
      color = mix(color, uCanopyAlbedo * canopyLight * (0.8 + 0.4 * mid), farPaint);
    }

    float fog = 1.0 - exp(-camDist * uFogDensity);
    float heightHaze = exp(-max(wp.y, 0.0) / 460.0);
    fog = clamp(fog * (0.78 + heightHaze * 0.26), 0.0, 0.92);
    vec3 fogDir = -V;
    vec3 fogColor = mix(uFogColor, uFogSunColor, pow(max(dot(fogDir, L), 0.0), 5.0) * 0.45);
    color = mix(color, fogColor, fog);

    if (uDebug > 0.5) {
      float dbg = 0.0;
      if (uDebug < 1.5) dbg = snow;
      else if (uDebug < 2.5) dbg = ledge;
      else if (uDebug < 3.5) dbg = streak;
      else if (uDebug < 4.5) dbg = Ng.y;
      else if (uDebug < 5.5) dbg = 0.5 + vCurv.x * 0.8;
      else if (uDebug < 6.5) dbg = 0.5 - vCurv.y * 0.8;
      else if (uDebug < 7.5) dbg = vOcc;
      else dbg = vSun;
      color = pow(vec3(dbg), vec3(2.6));
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;

function computeNormals(heights, n, step, normals) {
  for (let iz = 0; iz < n; iz++) {
    const izm = Math.max(0, iz - 1);
    const izp = Math.min(n - 1, iz + 1);
    const dzScale = izp === izm ? 1 : izp - izm;

    for (let ix = 0; ix < n; ix++) {
      const ixm = Math.max(0, ix - 1);
      const ixp = Math.min(n - 1, ix + 1);
      const dxScale = ixp === ixm ? 1 : ixp - ixm;

      const dhdx = (heights[iz * n + ixp] - heights[iz * n + ixm]) / (dxScale * step);
      const dhdz = (heights[izp * n + ix] - heights[izm * n + ix]) / (dzScale * step);

      const inv = 1 / Math.hypot(dhdx, 1, dhdz);
      const i3 = (iz * n + ix) * 3;
      normals[i3] = -dhdx * inv;
      normals[i3 + 1] = inv;
      normals[i3 + 2] = -dhdz * inv;
    }
  }
}

// Convexity at two scales, in units of rise over run: positive on ribs and
// crests (wind-scoured), negative in hollows and couloirs (snow traps).
function bakeCurvature(heights, n, step, out) {
  const offsets = [1, 0, -1, 0, 0, 1, 0, -1, 1, 1, -1, -1, 1, -1, -1, 1];
  const near = 2 * step;
  const far = 6 * step;
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      let sumNear = 0;
      let sumFar = 0;
      for (let k = 0; k < 16; k += 2) {
        const dx = offsets[k];
        const dz = offsets[k + 1];
        const xn = clamp(ix + dx * 2, 0, n - 1);
        const zn = clamp(iz + dz * 2, 0, n - 1);
        const xf = clamp(ix + dx * 6, 0, n - 1);
        const zf = clamp(iz + dz * 6, 0, n - 1);
        sumNear += heights[zn * n + xn];
        sumFar += heights[zf * n + xf];
      }
      const i = iz * n + ix;
      out[i * 2] = (heights[i] - sumNear / 8) / near;
      out[i * 2 + 1] = (heights[i] - sumFar / 8) / far;
    }
  }

  // The fine scale is only used to break up the snow edge, so take the
  // single-cell chatter out of it.
  const tmp = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) tmp[i] = out[i * 2];
  for (let iz = 0; iz < n; iz++) {
    const zm = Math.max(0, iz - 1) * n;
    const z0 = iz * n;
    const zp = Math.min(n - 1, iz + 1) * n;
    for (let ix = 0; ix < n; ix++) {
      const xm = Math.max(0, ix - 1);
      const xp = Math.min(n - 1, ix + 1);
      out[(z0 + ix) * 2] = (
        tmp[zm + xm] + tmp[zm + ix] + tmp[zm + xp] +
        tmp[z0 + xm] + tmp[z0 + ix] * 2 + tmp[z0 + xp] +
        tmp[zp + xm] + tmp[zp + ix] + tmp[zp + xp]
      ) / 10;
    }
  }
}

// D8 drainage accumulation: how much ground drains through each cell. Cells
// are visited from the top down with a bucket sort, so this stays linear.
function bakeFlow(heights, n, out) {
  const count = n * n;
  let minH = Infinity;
  let maxH = -Infinity;
  for (let i = 0; i < count; i++) {
    const h = heights[i];
    if (h < minH) minH = h;
    if (h > maxH) maxH = h;
  }

  const buckets = 4096;
  const scale = (buckets - 1) / Math.max(maxH - minH, 1);
  const bucket = new Uint16Array(count);
  const start = new Uint32Array(buckets + 1);
  for (let i = 0; i < count; i++) {
    const b = ((maxH - heights[i]) * scale) | 0;
    bucket[i] = b;
    start[b + 1]++;
  }
  for (let b = 0; b < buckets; b++) start[b + 1] += start[b];
  const cursor = start.slice(0, buckets);
  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) order[cursor[bucket[i]]++] = i;

  const acc = new Float32Array(count).fill(1);
  for (let k = 0; k < count; k++) {
    const i = order[k];
    const ix = i % n;
    const iz = (i - ix) / n;
    const h = heights[i];
    let best = -1;
    let bestDrop = 1e-5;
    for (let dz = -1; dz <= 1; dz++) {
      const z = iz + dz;
      if (z < 0 || z >= n) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const x = ix + dx;
        if (x < 0 || x >= n) continue;
        const j = z * n + x;
        const drop = (h - heights[j]) * (dx !== 0 && dz !== 0 ? 0.7071 : 1);
        if (drop > bestDrop) {
          bestDrop = drop;
          best = j;
        }
      }
    }
    if (best >= 0) acc[best] += acc[i];
  }

  // Log-scaled and widened so drainage lines read as snow-filled gullies.
  const tmp = new Float32Array(count);
  for (let i = 0; i < count; i++) tmp[i] = Math.min(1, Math.log2(1 + acc[i]) / 12);
  for (let iz = 0; iz < n; iz++) {
    const zm = Math.max(0, iz - 1) * n;
    const z0 = iz * n;
    const zp = Math.min(n - 1, iz + 1) * n;
    for (let ix = 0; ix < n; ix++) {
      const xm = Math.max(0, ix - 1);
      const xp = Math.min(n - 1, ix + 1);
      out[z0 + ix] = (
        tmp[zm + xm] + tmp[zm + ix] + tmp[zm + xp] +
        tmp[z0 + xm] + tmp[z0 + ix] * 2 + tmp[z0 + xp] +
        tmp[zp + xm] + tmp[zp + ix] + tmp[zp + xp]
      ) / 10;
    }
  }
}

async function bakeLighting(heights, n, step, minX, minZ, sampleHeight, sunOut, occOut, onProgress) {
  const sunHorizon = Math.hypot(SUN_DIR.x, SUN_DIR.z);
  const sunX = SUN_DIR.x / sunHorizon;
  const sunZ = SUN_DIR.z / sunHorizon;
  const tanAltitude = SUN_DIR.y / sunHorizon;

  const sunDistances = [22, 46, 82, 134, 206, 300, 416, 556, 720];
  const aoDirections = 8;
  const aoDistances = [54, 138, 310, 640];

  const aoCos = new Float32Array(aoDirections);
  const aoSin = new Float32Array(aoDirections);
  for (let a = 0; a < aoDirections; a++) {
    const angle = (a / aoDirections) * Math.PI * 2 + 0.27;
    aoCos[a] = Math.cos(angle);
    aoSin[a] = Math.sin(angle);
  }

  for (let iz = 0; iz < n; iz++) {
    const z = minZ + iz * step;
    const rowBase = iz * n;

    for (let ix = 0; ix < n; ix++) {
      const x = minX + ix * step;
      const y = heights[rowBase + ix];
      const idx = rowBase + ix;

      // Long, soft dawn shadows sampled across the heightfield.
      let blocked = 0;
      for (let s = 0; s < sunDistances.length; s++) {
        const d = sunDistances[s];
        const h = sampleHeight(x + sunX * d, z + sunZ * d);
        const rayHeight = y + tanAltitude * d + 3.0;
        blocked = Math.max(blocked, smoothstep(rayHeight - 9.0, rayHeight + 34.0, h));
        if (blocked > 0.995) break;
      }
      sunOut[idx] = 1.0 - blocked * 0.93;

      // Horizon-scan ambient occlusion.
      let horizon = 0;
      for (let a = 0; a < aoDirections; a++) {
        let maxTangent = 0;
        for (let d = 0; d < aoDistances.length; d++) {
          const dist = aoDistances[d];
          const h = sampleHeight(x + aoCos[a] * dist, z + aoSin[a] * dist);
          const tangent = (h - y) / dist;
          if (tangent > maxTangent) maxTangent = tangent;
        }
        horizon += clamp(maxTangent * 0.95, 0, 1.2);
      }
      horizon /= aoDirections;
      occOut[idx] = clamp(1.0 - horizon * 0.72, 0.28, 1.0);
    }

    if (iz % 32 === 31) {
      onProgress(0.58 + (iz / n) * 0.37);
      await nextFrame();
    }
  }
}

function makeWhiteTexture() {
  const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

// Tiling wind-drift relief: RG = slope along and across the wind, B = height.
// The tile is stretched 5.6 : 1 when it is mapped, so crests run with the wind.
function makeDriftTexture() {
  const size = 256;
  const height = new Float32Array(size * size);
  const lattice = (seed) => {
    const values = new Float32Array(32 * 32);
    let a = seed | 0;
    for (let i = 0; i < values.length; i++) {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      values[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967295;
    }
    return values;
  };
  const octaves = [
    { cells: 4, amp: 0.56, values: lattice(11) },
    { cells: 8, amp: 0.29, values: lattice(23) },
    { cells: 16, amp: 0.15, values: lattice(37) },
  ];
  for (const { cells, amp, values } of octaves) {
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * cells;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const x1 = (x0 + 1) % cells;
        const y1 = (y0 + 1) % cells;
        const a = values[y0 * 32 + x0];
        const b = values[y0 * 32 + x1];
        const c = values[y1 * 32 + x0];
        const d = values[y1 * 32 + x1];
        height[y * size + x] += amp * ((a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy);
      }
    }
  }

  // Metres per texel when the tile is mapped at 96 m along and 17 m across.
  const metresX = 96 / size;
  const metresY = 17 / size;
  const relief = 0.62;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y + size - 1) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x + size - 1) % size;
      const xp = (x + 1) % size;
      const dhx = (height[y * size + xp] - height[y * size + xm]) * relief / (2 * metresX);
      const dhy = (height[yp * size + x] - height[ym * size + x]) * relief / (2 * metresY);
      const i = (y * size + x) * 4;
      data[i] = clamp(0.5 - dhx * 1.6, 0, 1) * 255;
      data[i + 1] = clamp(0.5 - dhy * 1.6, 0, 1) * 255;
      data[i + 2] = clamp(height[y * size + x], 0, 1) * 255;
      data[i + 3] = 255;
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export async function createTerrain({ onProgress = () => {}, maps } = {}) {
  const n = TERRAIN_SEGMENTS + 1;
  const size = TERRAIN_SIZE;
  const step = size / (n - 1);
  const minX = -size * 0.5;
  const minZ = TERRAIN_CENTER_Z - size * 0.5;

  const heights = new Float32Array(n * n);
  const count = n * n;

  onProgress(0.04, 'Surveying the range');

  const rowsPerChunk = 48;
  for (let iz = 0; iz < n; iz += rowsPerChunk) {
    const end = Math.min(n, iz + rowsPerChunk);
    for (let r = iz; r < end; r++) {
      const z = minZ + r * step;
      for (let ix = 0; ix < n; ix++) {
        const x = minX + ix * step;
        heights[r * n + ix] = terrainHeight(x, z);
      }
    }
    onProgress(0.04 + (end / n) * 0.33, 'Sculpting the massif');
    await nextFrame();
  }

  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);

  for (let iz = 0; iz < n; iz++) {
    const z = minZ + iz * step;
    for (let ix = 0; ix < n; ix++) {
      const idx = iz * n + ix;
      const i3 = idx * 3;
      const i2 = idx * 2;
      positions[i3] = minX + ix * step;
      positions[i3 + 1] = heights[idx];
      positions[i3 + 2] = z;
      uvs[i2] = ix / (n - 1);
      uvs[i2 + 1] = iz / (n - 1);
    }
  }

  onProgress(0.4, 'Laying the snowfields');
  await nextFrame();

  computeNormals(heights, n, step, normals);
  onProgress(0.52, 'Carving the ridgelines');
  await nextFrame();

  const indices = new Uint32Array((n - 1) * (n - 1) * 6);
  let p = 0;
  for (let iz = 0; iz < n - 1; iz++) {
    for (let ix = 0; ix < n - 1; ix++) {
      const a = iz * n + ix;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      indices[p++] = a;
      indices[p++] = c;
      indices[p++] = b;
      indices[p++] = b;
      indices[p++] = c;
      indices[p++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();

  const sampleHeight = createHeightFieldSampler(heights, n, size, TERRAIN_CENTER_Z);
  const sun = new Float32Array(count);
  const occ = new Float32Array(count);
  const curvature = new Float32Array(count * 2);
  const flow = new Float32Array(count);

  onProgress(0.58, 'Chasing the last light');
  await nextFrame();

  await bakeLighting(heights, n, step, minX, minZ, sampleHeight, sun, occ, (f) => {
    onProgress(f, 'Chasing the last light');
  });

  onProgress(0.96, 'Tracing the snow gullies');
  await nextFrame();

  bakeCurvature(heights, n, step, curvature);
  bakeFlow(heights, n, flow);

  onProgress(0.98, 'Polishing the ice');
  await nextFrame();

  geometry.setAttribute('aSun', new THREE.BufferAttribute(sun, 1));
  geometry.setAttribute('aOcc', new THREE.BufferAttribute(occ, 1));
  geometry.setAttribute('aCurv', new THREE.BufferAttribute(curvature, 2));
  geometry.setAttribute('aFlow', new THREE.BufferAttribute(flow, 1));

  const uniforms = {
    uSunDir: { value: new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z) },
    uSunColor: { value: new THREE.Color('#fff0d7') },
    uSkyLight: { value: new THREE.Color('#8cb7e0') },
    uGroundLight: { value: new THREE.Color('#73808a') },
    uSnowColor: { value: new THREE.Color('#f7fbff') },
    uSnowValleyColor: { value: new THREE.Color('#e8f1f9') },
    uRockDark: { value: new THREE.Color('#4b5054') },
    uRockLight: { value: new THREE.Color('#a5a39d') },
    uAlpenglow: { value: new THREE.Color('#ffd3b1') },
    uForestColor: { value: new THREE.Color('#15231a') },
    uCanopyAlbedo: { value: new THREE.Vector3(0.085, 0.1, 0.088) },
    uCanopyShadow: { value: makeWhiteTexture() },
    uShadowMin: { value: new THREE.Vector2(-TERRAIN_SIZE * 0.5, TERRAIN_CENTER_Z - TERRAIN_SIZE * 0.5) },
    uShadowSize: { value: TERRAIN_SIZE },
    uFogColor: { value: new THREE.Color().setRGB(...SKY_HAZE_LINEAR) },
    uFogSunColor: { value: new THREE.Color().setRGB(...SKY_HAZE_SUN_LINEAR) },
    uCameraPos: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uSnowAlbedo: { value: maps.snow.primary.diffuse },
    uSnowNormal: { value: maps.snow.primary.normal },
    uSnowAO: { value: maps.snow.primary.ao },
    uRockAlbedo: { value: maps.rock.strata.diffuse },
    uRockAlbedo2: { value: maps.rock.cliff.diffuse },
    uRockNormal: { value: maps.rock.strata.normal },
    uRockAO: { value: maps.rock.strata.ao },
    uMacroSnow: { value: maps.macro.snow },
    uMacroRock: { value: maps.macro.rock },
    uMacroAlbedo: { value: maps.macro.snowAlbedo },
    uClouds: { value: maps.sky.clouds },
    uForestAlbedo: { value: maps.forest.diffuse },
    uDriftTex: { value: makeDriftTexture() },
    uSnowScale: { value: 0.06 },
    uSnowDetailScale: { value: 0.26 },
    uRockScale: { value: 0.045 },
    uNormalStrength: { value: 0.86 },
    uDriftStrength: { value: 1.0 },
    uSunIntensity: { value: 2.3 },
    uAmbientIntensity: { value: 0.72 },
    uFogDensity: { value: 0.000072 },
    uDetailStrength: { value: 0.48 },
    uDebug: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, uniforms]),
    vertexShader,
    fragmentShader,
    lights: true,
    side: THREE.FrontSide,
  });
  material.receiveShadow = true;

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Alpine massif';
  mesh.receiveShadow = true;
  mesh.frustumCulled = true;

  onProgress(1, 'Ready for takeoff');
  await nextFrame();

  return {
    mesh,
    material,
    sampleHeight,
    sunVisibility: sun,
    heights,
    size,
    centerZ: TERRAIN_CENTER_Z,
  };
}
