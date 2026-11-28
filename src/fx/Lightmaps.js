// Fake lighting decals: headlight cones and lamp pools drawn as additive ground quads.
// They cost almost nothing (no real lights) and their strength follows the mood.

import * as THREE from 'three';

let poolTex = null, coneTex = null;

export function poolTexture() {
  if (poolTex) return poolTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  // alphaMaps read the green channel, so the falloff is painted as grayscale on black
  x.fillStyle = '#000'; x.fillRect(0, 0, 128, 128);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 63);
  g.addColorStop(0, '#fff'); g.addColorStop(0.25, '#999'); g.addColorStop(0.6, '#2e2e2e'); g.addColorStop(1, '#000');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  poolTex = new THREE.CanvasTexture(c);
  return poolTex;
}

function coneTexture() {
  if (coneTex) return coneTex;
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const x = c.getContext('2d');
  const img = x.createImageData(64, 128);
  for (let v = 0; v < 128; v++) {
    for (let u = 0; u < 64; u++) {
      const along = v / 127;                       // 0 at lamp, 1 at far end
      const across = Math.abs(u / 63 - 0.5) * 2;   // 0 center, 1 edge
      const a = Math.pow(1 - along, 1.6) * Math.pow(1 - across, 1.5) * Math.min(1, along * 12);
      const i = (v * 64 + u) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = a * 255; img.data[i + 3] = 255; // grayscale: alphaMap reads green
    }
  }
  x.putImageData(img, 0, 0);
  coneTex = new THREE.CanvasTexture(c);
  return coneTex;
}

export const HEADLIGHT_MATERIAL = new THREE.MeshBasicMaterial({
  color: 0xffe6b8, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false,
  polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true,
});

/** Trapezoid beam on the ground, from the bumper forward. */
export function makeHeadlightCone(start = 2.1, length = 15, near = 1.8, far = 10) {
  if (!HEADLIGHT_MATERIAL.alphaMap) HEADLIGHT_MATERIAL.alphaMap = coneTexture();
  const g = new THREE.BufferGeometry();
  const z0 = start, z1 = start + length;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-near / 2, 0, z0, near / 2, 0, z0, far / 2, 0, z1, -far / 2, 0, z1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  const m = new THREE.Mesh(g, HEADLIGHT_MATERIAL);
  m.position.y = 0.06;
  m.renderOrder = 2;
  m.frustumCulled = false;
  return m;
}
