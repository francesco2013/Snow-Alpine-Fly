import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Final print look, applied in display space after the OutputPass:
// a touch of vibrance with a guard against neon colours, cool shade / warm
// light split toning, a gentle S-curve with a soft shoulder so snow keeps its
// texture, a light vignette and fine grain.
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uSpeed: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;

    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uSpeed;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(443.897, 441.423));
      p += dot(p, p + 19.19);
      return fract((p.x + p.y) * p.x);
    }

    vec3 toneCurve(vec3 x) {
      vec3 d = 2.0 * x - 1.0;
      vec3 y = x + 0.07 * (x - 0.5) * (1.0 - d * d);
      // Soft shoulder: the last few percent roll off instead of clipping.
      vec3 over = max(y - 0.965, 0.0);
      return min(y, 0.965 + 0.035 * (1.0 - exp(-over / 0.035)));
    }

    void main() {
      vec2 uv = vUv;
      vec2 centered = uv - 0.5;
      float radius2 = dot(centered, centered);

      // Barely-there lateral colour fringing at the edges of the frame.
      vec2 fringe = centered * radius2 * (0.0016 + uSpeed * 0.0018);
      float speedBlur = uSpeed * 0.0012 * smoothstep(0.15, 0.65, length(centered));
      vec3 color;
      color.r = texture2D(tDiffuse, uv + fringe + centered * speedBlur).r;
      color.g = texture2D(tDiffuse, uv).g;
      color.b = texture2D(tDiffuse, uv - fringe - centered * speedBlur).b;

      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));

      // Vibrance with a ceiling: strongly coloured pixels are eased back.
      float chroma = max(color.r, max(color.g, color.b)) - min(color.r, min(color.g, color.b));
      float saturation = 1.03 * (1.0 - 0.28 * smoothstep(0.58, 0.95, chroma));
      color = luma + (color - luma) * saturation;

      // Cool shade / warm light; the midtones stay neutral.
      float warm = luma * luma * 0.9;
      float cool = (1.0 - luma) * (1.0 - luma) * 0.9;
      color *= 1.0 + (vec3(0.965, 0.994, 1.042) - 1.0) * cool + (vec3(1.028, 1.004, 0.968) - 1.0) * warm;

      color = toneCurve(color);

      // Lens vignette, gentle enough to keep the snow luminous.
      vec2 vignetteUv = centered * vec2(1.0, 0.9);
      float vignette = smoothstep(0.86, 0.2, length(vignetteUv));
      color *= mix(0.9, 1.0, vignette);

      // Fine animated grain, strongest in the midtones.
      vec2 grainUv = gl_FragCoord.xy * 0.5;
      float grain = hash(grainUv + floor(uTime * 24.0) * 37.13) - 0.5;
      color += grain * (0.010 - luma * 0.006);
      color *= 1.0 - uSpeed * smoothstep(0.22, 0.72, length(centered)) * 0.06;

      gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
    }
  `,
};

export function createGradePass() {
  const pass = new ShaderPass(GradeShader);
  pass.uniforms.uResolution.value.set(1, 1);
  return pass;
}
