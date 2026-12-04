import { BufferAttribute } from 'three';

// Bobot skin dari primitif: w_i = exp(-(d_i - d_min) / tau_i), dikumpulkan per tulang,
// diambil `max` terbesar lalu dinormalisasi. tau_i = prim.tau (bila ada) atau tau umum.
// Indeks tulang mengikuti urutan `boneOrder`.
export function skinWeights(geo, prims, boneOrder, { tau, maxInfluences }) {
  const pos = geo.attributes.position.array;
  const n = pos.length / 3;
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  const boneIdx = new Map(boneOrder.map((b, i) => [b, i]));
  for (const p of prims) if (!boneIdx.has(p.bone)) throw new Error(`tulang skin tidak dikenal: ${p.bone}`);
  const d = new Float64Array(prims.length);
  for (let v = 0; v < n; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    let dmin = Infinity;
    for (let i = 0; i < prims.length; i++) {
      d[i] = prims[i].eval(x, y, z);
      if (d[i] < dmin) dmin = d[i];
    }
    const acc = new Map();
    for (let i = 0; i < prims.length; i++) {
      const w = Math.exp(-(d[i] - dmin) / (prims[i].tau ?? tau));
      if (w < 1e-4) continue;
      acc.set(prims[i].bone, (acc.get(prims[i].bone) ?? 0) + w);
    }
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, maxInfluences);
    const sum = top.reduce((s, [, w]) => s + w, 0);
    top.forEach(([bone, w], k) => {
      skinIndex[v * 4 + k] = boneIdx.get(bone);
      skinWeight[v * 4 + k] = w / sum;
    });
  }
  geo.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
  return geo;
}

// Seluruh vertex terikat penuh pada satu tulang (kepala, aksesori kaku).
export function rigidSkin(geo, boneOrder, bone) {
  const n = geo.attributes.position.count;
  const idx = boneOrder.indexOf(bone);
  if (idx < 0) throw new Error(`tulang tidak dikenal: ${bone}`);
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) {
    skinIndex[v * 4] = idx;
    skinWeight[v * 4] = 1;
  }
  geo.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
  return geo;
}
