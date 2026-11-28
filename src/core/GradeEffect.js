// Color grade as a pmndrs Effect, so it merges into the same full-screen pass as bloom,
// tilt-shift, vignette and tone mapping. Works in linear HDR, before tone mapping.

import { Uniform, Vector3 } from 'three';
import { Effect } from 'postprocessing';

const FRAG = /* glsl */ `
  uniform vec3 lift;
  uniform vec3 gain;
  uniform float saturation;
  uniform float contrast;
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec3 c = inputColor.rgb * gain + lift;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, saturation);
    c = (c - 0.18) * contrast + 0.18;
    outputColor = vec4(max(c, 0.0), inputColor.a);
  }`;

export class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', FRAG, {
      uniforms: new Map([
        ['lift', new Uniform(new Vector3())],
        ['gain', new Uniform(new Vector3(1, 1, 1))],
        ['saturation', new Uniform(1)],
        ['contrast', new Uniform(1)],
      ]),
    });
  }

  set(g = {}) {
    const u = this.uniforms;
    u.get('lift').value.fromArray(g.lift || [0, 0, 0]);
    u.get('gain').value.fromArray(g.gain || [1, 1, 1]);
    u.get('saturation').value = g.saturation ?? 1;
    u.get('contrast').value = g.contrast ?? 1;
  }
}
