// Heightfield terrain: a height function sampled once into a grid, then read back with
// bilinear interpolation. Physics (Arena.heightAt), the ground mesh, prop/pickup placement
// and line-of-sight all use the same grid, so they always agree. O(1) per lookup.

export class Terrain {
  /** opts = { size: world width covered, res: grid cells per side, height(x, z) } */
  constructor({ size, res = 256, height }) {
    this.size = size;
    this.res = res;
    this.cell = size / res;
    this.half = size / 2;
    const n = res + 1;
    this.h = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) this.h[j * n + i] = height(-this.half + i * this.cell, -this.half + j * this.cell);
    }
  }

  at(x, z) {
    const res = this.res, n = res + 1;
    let fx = (x + this.half) / this.cell, fz = (z + this.half) / this.cell;
    fx = fx < 0 ? 0 : fx > res - 0.001 ? res - 0.001 : fx;
    fz = fz < 0 ? 0 : fz > res - 0.001 ? res - 0.001 : fz;
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j;
    const a = this.h[j * n + i], b = this.h[j * n + i + 1];
    const c = this.h[(j + 1) * n + i], d = this.h[(j + 1) * n + i + 1];
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  }
}

// ---------- small noise kit for terrain generators ----------
function hash(x, z, seed) {
  let h = (x * 374761393 + z * 668265263 + seed * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1]. */
export function valueNoise(x, z, seed = 1) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const tx = x - xi, tz = z - zi;
  const sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz);
  const a = hash(xi, zi, seed), b = hash(xi + 1, zi, seed), c = hash(xi, zi + 1, seed), d = hash(xi + 1, zi + 1, seed);
  return (a + (b - a) * sx) * (1 - sz) + (c + (d - c) * sx) * sz;
}

/** Fractal noise: a few octaves of value noise, roughly in [0, 1]. */
export function fbm(x, z, octaves = 3, seed = 1) {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(x * freq, z * freq, seed + o * 17) * amp;
    norm += amp; amp *= 0.5; freq *= 2.03;
  }
  return sum / norm;
}

export const smoothstep = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
