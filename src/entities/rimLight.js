// Fresnel rim light for vehicle materials (native Three.js shader hook). Lights the
// silhouette edges so cars separate from the ground in every mood. One shared uniform
// set, recolored per mood; patched materials share a program via customProgramCacheKey.

import { Color, Uniform } from 'three';

export const RIM = {
  color: new Uniform(new Color(0xffe0c0)),
  strength: new Uniform(0.5),
};

export function setRim(hex, strength) {
  RIM.color.value.set(hex);
  RIM.strength.value = strength;
}

export function applyRim(material) {
  if (material.userData.glow || material.userData.rim) return;
  material.userData.rim = true;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = RIM.color;
    shader.uniforms.uRimStrength = RIM.strength;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRimStrength;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rimF = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
        totalEmissiveRadiance += uRimColor * (pow(rimF, 2.5) * uRimStrength);`);
  };
  material.customProgramCacheKey = () => 'rim';
}
