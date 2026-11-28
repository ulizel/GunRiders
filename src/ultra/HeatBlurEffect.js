// Ultra-only screen effect: heat shimmer around explosions, fire and boost exhaust, plus a
// subtle radial motion blur while the player boosts. One pass; skips the blur loop when idle.

import { Uniform, Vector2, Vector4 } from 'three';
import { Effect, EffectAttribute } from 'postprocessing';

export const MAX_HEAT = 8;

const frag = /* glsl */ `
uniform vec4 uHeat[${MAX_HEAT}]; // xy: screen uv, z: radius (uv height units), w: strength
uniform int uCount;
uniform float uTime;
uniform float uAspect;
uniform vec2 uBlurCenter;
uniform float uBlur;

vec2 heatOffset(vec2 uv) {
  vec2 off = vec2(0.0);
  for (int i = 0; i < ${MAX_HEAT}; i++) {
    if (i >= uCount) break;
    vec4 h = uHeat[i];
    vec2 d = (uv - h.xy) * vec2(uAspect, 1.0);
    float f = (1.0 - smoothstep(0.0, h.z, length(d))) * h.w;
    // rising, wobbling shimmer
    off += f * vec2(sin(uv.y * 190.0 - uTime * 11.0 + float(i) * 1.7), cos(uv.x * 150.0 + uv.y * 60.0 - uTime * 8.0));
  }
  return off * 0.0016;
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 off = uCount > 0 ? heatOffset(uv) : vec2(0.0);
  vec4 base = (uCount > 0) ? texture2D(inputBuffer, uv + off) : inputColor;
  if (uBlur < 0.002) { outputColor = base; return; }
  vec2 dir = uv - uBlurCenter;
  // nothing near the car (keeps the target sharp), streaks grow toward the edges
  float k = uBlur * smoothstep(0.12, 0.6, length(dir * vec2(uAspect, 1.0)));
  vec4 acc = base;
  for (int i = 1; i < 6; i++) acc += texture2D(inputBuffer, uv + off - dir * k * float(i) * 0.01);
  outputColor = acc / 6.0;
}`;

export class HeatBlurEffect extends Effect {
  constructor() {
    super('HeatBlurEffect', frag, {
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map([
        ['uHeat', new Uniform(Array.from({ length: MAX_HEAT }, () => new Vector4()))],
        ['uCount', new Uniform(0)],
        ['uTime', new Uniform(0)],
        ['uAspect', new Uniform(1)],
        ['uBlurCenter', new Uniform(new Vector2(0.5, 0.5))],
        ['uBlur', new Uniform(0)],
      ]),
    });
  }
}
