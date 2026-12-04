  precision highp float;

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
  uniform sampler2D uCanopyShadow;
  uniform vec2 uShadowMin;
  uniform float uShadowSize;
  uniform vec3 uFogColor;
  uniform vec3 uFogSunColor;
  uniform vec3 uCameraPos;
  uniform float uTime;
  uniform sampler2D uSnowAlbedo;
  uniform sampler2D uSnowAlbedo2;
  uniform sampler2D uSnowNormal;
  uniform sampler2D uSnowNormal2;
  uniform sampler2D uSnowRough;
  uniform sampler2D uSnowDisp;
  uniform sampler2D uRockAlbedo;
  uniform sampler2D uRockAlbedo2;
  uniform sampler2D uRockNormal;
  uniform sampler2D uRockRough;
  uniform float uSnowScale;
  uniform float uSnowDetailScale;
  uniform float uRockScale;
  uniform float uNormalStrength;
  uniform float uSunIntensity;
  uniform float uAmbientIntensity;
  uniform float uFogDensity;
  uniform float uDetailStrength;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vSun;
  varying float vOcc;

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

  vec3 triSample(sampler2D tex, vec3 p, vec3 w, float s) {
    vec3 x = texture2D(tex, p.zy * s).rgb;
    vec3 y = texture2D(tex, p.xz * s).rgb;
    vec3 z = texture2D(tex, p.xy * s).rgb;
    return x * w.x + y * w.y + z * w.z;
  }

  vec2 triNormal(sampler2D tex, vec3 p, vec3 w, float s) {
    vec2 x = texture2D(tex, p.zy * s).xy * 2.0 - 1.0;
    vec2 y = texture2D(tex, p.xz * s).xy * 2.0 - 1.0;
    vec2 z = texture2D(tex, p.xy * s).xy * 2.0 - 1.0;
    return x * w.x + y * w.y + z * w.z;
  }

  void main() {
    vec3 wp = vWorldPos;
    vec3 Ng = normalize(vNormal);
    vec3 V = normalize(uCameraPos - wp);
    vec3 L = normalize(uSunDir);

    float cameraDistance = length(uCameraPos - wp);
    float detailFade = 1.0 - smoothstep(420.0, 1900.0, cameraDistance);

    float macro = fbm2(wp.xz * 0.0034 + vec2(wp.y * 0.0012, -3.2));
    float mid = fbm3(wp.xz * 0.021 + vec2(7.4, wp.y * 0.007));
    float fine = vnoise(wp.xz * 0.15 + vec2(-4.0, 8.0));

    float altitude = smoothstep(280.0, 780.0, wp.y);
    float snowBias = (macro - 0.5) * 0.18;
    float snow = smoothstep(0.31, 0.62, Ng.y + snowBias + altitude * 0.07);
    snow = max(snow, smoothstep(0.70, 0.92, mid) * smoothstep(0.22, 0.52, Ng.y) * 0.55);
    snow *= 0.94 + 0.06 * smoothstep(0.2, 0.8, mid);

    vec3 tri = pow(abs(Ng), vec3(4.0));
    tri /= max(tri.x + tri.y + tri.z, 0.0001);

    vec3 snowA = triSample(uSnowAlbedo, wp, tri, uSnowScale);
    vec3 snowB = triSample(uSnowAlbedo2, wp, tri, uSnowDetailScale);
    vec3 snowColor = mix(snowA, snowB, 0.42);
    snowColor *= mix(uSnowValleyColor, uSnowColor, smoothstep(20.0, 520.0, wp.y));
    snowColor *= 0.94 + 0.12 * mid;
    snowColor = mix(snowColor, snowColor * vec3(0.92, 0.97, 1.04), smoothstep(0.35, 0.85, snow) * 0.18);

    vec3 rockA = triSample(uRockAlbedo, wp, tri, uRockScale);
    vec3 rockB = triSample(uRockAlbedo2, wp, tri, uRockScale * 0.34);
    vec3 rockColor = mix(rockA, rockB, 0.34);
    rockColor *= mix(uRockDark * 2.2, uRockLight * 1.15, smoothstep(0.22, 0.8, mid));
    rockColor *= 0.78 + 0.34 * fine;
    rockColor = mix(rockColor, uRockDark, smoothstep(0.55, 0.86, fbm3(wp.xz * 0.07 + 4.0)) * 0.25);

    float forestNoise = fbm3(wp.xz * 0.014 + vec2(5.2, -1.1));
    float clearing = fbm3(wp.xz * 0.0042 + vec2(17.0, 8.2));
    float forestZone = smoothstep(58.0, 102.0, wp.y) * (1.0 - smoothstep(500.0, 630.0, wp.y));
    forestZone *= smoothstep(0.2, 0.44, Ng.y);
    forestZone *= 0.45 + 0.55 * smoothstep(0.12, 0.5, clearing);
    forestZone *= 0.72 + 0.28 * smoothstep(0.2, 0.64, forestNoise);
    vec3 forestFloor = mix(uForestColor, rockColor * vec3(0.25, 0.31, 0.24), 0.35);
    forestFloor = mix(forestFloor, snowColor * 0.72, 0.12 + 0.18 * smoothstep(0.55, 0.9, mid));
    forestFloor *= 0.82 + 0.3 * forestNoise;

    vec3 albedo = mix(rockColor, snowColor, snow);
    albedo = mix(albedo, forestFloor, clamp(forestZone * 0.94, 0.0, 0.9));

    vec2 canopyUv = (wp.xz - uShadowMin) / uShadowSize;
    float canopy = clamp(texture2D(uCanopyShadow, canopyUv).r, 0.0, 1.0);
    albedo *= mix(0.68, 1.0, canopy);

    vec2 snowN = triNormal(uSnowNormal, wp, tri, uSnowScale) * 0.72;
    vec2 snowN2 = triNormal(uSnowNormal2, wp, tri, uSnowDetailScale) * 0.56;
    vec2 rockN = triNormal(uRockNormal, wp, tri, uRockScale) * 0.62;
    vec2 detailN = mix(rockN, snowN + snowN2, snow);

    float hA = texture2D(uSnowDisp, wp.xz * uSnowScale).r;
    float hB = texture2D(uSnowDisp, wp.xz * uSnowDetailScale).r;
    float h = hA * 0.6 + hB * 0.4;

    vec3 N = normalize(Ng + vec3(detailN.x, 0.0, detailN.y) * (uNormalStrength * detailFade));
    N = normalize(N + vec3(dFdx(h), 0.0, dFdy(h)) * 0.20 * detailFade);

    float snowRough = triSample(uSnowRough, wp, tri, uSnowScale).g;
    float rockRough = triSample(uRockRough, wp, tri, uRockScale).g;
    float roughness = clamp(mix(rockRough, snowRough, snow), 0.18, 1.0);

    float ndl = max(dot(Ng, L), 0.0);
    float sun = pow(ndl, 1.12);
    float hemi = 0.5 + 0.5 * N.y;
    vec3 ambient = mix(uGroundLight, uSkyLight, hemi);
    ambient *= mix(0.7, 1.0, canopy);

    vec3 color = albedo * (ambient * uAmbientIntensity * 0.86 + uSunColor * uSunIntensity * sun);
    color += albedo * uSunColor * 0.16 * smoothstep(0.18, 0.7, sun) * snow;

    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    float back = pow(max(dot(-V, L), 0.0), 2.0);
    color += uSunColor * fresnel * snow * back * 0.62;
    color += uSkyLight * snow * (0.10 + 0.16 * smoothstep(0.2, 0.9, N.y));

    float shadowTint = (1.0 - sun) * (1.0 - canopy) * 0.22;
    color += uSkyLight * snow * shadowTint;

    vec3 H = normalize(V + L);
    float specPower = mix(28.0, 130.0, 1.0 - roughness);
    float spec = pow(max(dot(N, H), 0.0), specPower);
    color += uSunColor * spec * snow * (0.16 + 0.35 * (1.0 - roughness)) * sun;

    vec2 cell = floor(wp.xz * 2.3 + wp.y * 0.4);
    float rnd = hash21(cell + 21.4);
    float sparkle = step(0.993, rnd) * pow(max(dot(reflect(-L, N), V), 0.0), 18.0);
    sparkle *= (0.35 + 0.65 * sin(uTime * 2.1 + rnd * 38.0));
    color += uSunColor * sparkle * snow * (0.4 + 0.6 * (1.0 - roughness)) * 1.5 * detailFade;

    float fog = 1.0 - exp(-cameraDistance * uFogDensity);
    float heightHaze = exp(-max(wp.y, 0.0) / 460.0);
    fog = clamp(fog * (0.78 + heightHaze * 0.26), 0.0, 0.92);
    vec3 fogDir = normalize(wp - uCameraPos);
    vec3 fogColor = mix(uFogColor, uFogSunColor, pow(max(dot(fogDir, L), 0.0), 5.0) * 0.45);
    color = mix(color, fogColor, fog);

    gl_FragColor = vec4(color, 1.0);
  }
