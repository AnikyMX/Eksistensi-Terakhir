import { Vector3 } from 'three';

// Ambil nilai config [maskulin, feminin] dan interpolasi dengan build (0..1).
export function pick(pair, build) {
  if (!Array.isArray(pair) || pair.length !== 2 || !Array.isArray(pair[0]) && typeof pair[0] !== 'number') return pair;
  if (typeof pair[0] === 'number') return pair[0] + (pair[1] - pair[0]) * build;
  return pair[0].map((a, i) => (Array.isArray(a) ? a.map((x, j) => x + (pair[1][i][j] - x) * build) : a + (pair[1][i] - a) * build));
}

export const vec = (a) => new Vector3(a[0], a[1], a[2]);

export function mirrorName(name) {
  return name.replace(/^left/, 'right');
}

// PRNG deterministik (mulberry32) dari string, agar model selalu sama untuk desain yang sama.
export function rng(seedText) {
  let h = 1779033703 ^ seedText.length;
  for (let i = 0; i < seedText.length; i++) {
    h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
