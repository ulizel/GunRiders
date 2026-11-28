// Low-poly building blocks for procedural vehicle models. Everything is generated
// from primitives so vehicles ship with zero asset files.

import * as THREE from 'three';

export function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.25, flatShading: true, ...opts });
}

export function glow(color, intensity = 2.5) {
  const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: intensity, roughness: 1, metalness: 0 });
  m.userData.glow = true;
  return m;
}

/**
 * Box whose top face is shrunk/shifted — makes hoods, cabins and wedges.
 * topW / topD are scale factors of the top face; shiftZ moves the top face along Z.
 */
export function taperBox(w, h, d, topW = 1, topD = 1, shiftZ = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0) {
      p.setX(i, p.getX(i) * topW);
      p.setZ(i, p.getZ(i) * topD + shiftZ);
    }
  }
  g.computeVertexNormals();
  return g;
}

export function part(parent, geo, material, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = false;
  parent.add(m);
  return m;
}

export function box(parent, w, h, d, material, x, y, z, shadow = true) {
  return part(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z, shadow);
}

/** Cylinder lying along Z (barrels, pipes). */
export function tubeZ(parent, r, len, material, x, y, z, seg = 8, shadow = false) {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateX(Math.PI / 2);
  return part(parent, g, material, x, y, z, shadow);
}

/** A wheel: chunky tire + hub, spinning around its local X axis. */
export function wheel(radius, width, tireMat, hubMat) {
  const g = new THREE.Group();
  const tire = new THREE.CylinderGeometry(radius, radius, width, 10);
  tire.rotateZ(Math.PI / 2);
  const t = new THREE.Mesh(tire, tireMat);
  t.castShadow = true;
  g.add(t);
  const hub = new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, width + 0.04, 6);
  hub.rotateZ(Math.PI / 2);
  g.add(new THREE.Mesh(hub, hubMat));
  // tread blocks make rotation readable
  const tread = new THREE.BoxGeometry(width * 1.02, radius * 0.22, radius * 0.3);
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(tread, tireMat);
    const a = (i / 5) * Math.PI * 2;
    m.position.set(0, Math.cos(a) * radius * 0.93, Math.sin(a) * radius * 0.93);
    m.rotation.x = -a;
    g.add(m);
  }
  return g;
}
