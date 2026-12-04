import { BufferGeometry, BufferAttribute } from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { gradient } from './sdf.js';

// Poligonisasi SDF dengan "surface nets": satu vertex per sel yang dilintasi permukaan,
// satu quad per rusuk grid yang berganti tanda. Vertex lalu diproyeksikan ke permukaan
// (langkah Newton) dan normal diambil dari gradien SDF. Orientasi segitiga disamakan dengan gradien.
export function polygonize(f, bounds, h, { projectIterations = 2 } = {}) {
  const min = bounds.min.clone().subScalar(2 * h);
  const max = bounds.max.clone().addScalar(2 * h);
  const nx = Math.ceil((max.x - min.x) / h) + 1;
  const ny = Math.ceil((max.y - min.y) / h) + 1;
  const nz = Math.ceil((max.z - min.z) / h) + 1;
  const field = new Float32Array(nx * ny * nz);
  const id = (i, j, k) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) {
    const z = min.z + k * h;
    for (let j = 0; j < ny; j++) {
      const y = min.y + j * h;
      for (let i = 0; i < nx; i++) field[id(i, j, k)] = f(min.x + i * h, y, z);
    }
  }

  const cx = nx - 1, cy = ny - 1, cz = nz - 1;
  const cellVert = new Int32Array(cx * cy * cz).fill(-1);
  const cid = (i, j, k) => i + cx * (j + cy * k);
  const pos = [];
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float32Array(8);
  for (let k = 0; k < cz; k++) {
    for (let j = 0; j < cy; j++) {
      for (let i = 0; i < cx; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const [a, b, d] = corners[c];
          v[c] = field[id(i + a, j + b, k + d)];
          if (v[c] < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (const [e0, e1] of edges) {
          if ((v[e0] < 0) === (v[e1] < 0)) continue;
          const t = v[e0] / (v[e0] - v[e1]);
          const c0 = corners[e0], c1 = corners[e1];
          sx += c0[0] + (c1[0] - c0[0]) * t;
          sy += c0[1] + (c1[1] - c0[1]) * t;
          sz += c0[2] + (c1[2] - c0[2]) * t;
          n++;
        }
        cellVert[cid(i, j, k)] = pos.length / 3;
        pos.push(min.x + (i + sx / n) * h, min.y + (j + sy / n) * h, min.z + (k + sz / n) * h);
      }
    }
  }

  const tris = [];
  const quad = (a, b, c, d) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    tris.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < cz; k++) {
    for (let j = 1; j < cy; j++) {
      for (let i = 0; i < cx; i++) {
        if ((field[id(i, j, k)] < 0) !== (field[id(i + 1, j, k)] < 0))
          quad(cellVert[cid(i, j - 1, k - 1)], cellVert[cid(i, j, k - 1)], cellVert[cid(i, j, k)], cellVert[cid(i, j - 1, k)]);
      }
    }
  }
  for (let k = 1; k < cz; k++) {
    for (let j = 0; j < cy; j++) {
      for (let i = 1; i < cx; i++) {
        if ((field[id(i, j, k)] < 0) !== (field[id(i, j + 1, k)] < 0))
          quad(cellVert[cid(i - 1, j, k - 1)], cellVert[cid(i, j, k - 1)], cellVert[cid(i, j, k)], cellVert[cid(i - 1, j, k)]);
      }
    }
  }
  for (let k = 0; k < cz; k++) {
    for (let j = 1; j < cy; j++) {
      for (let i = 1; i < cx; i++) {
        if ((field[id(i, j, k)] < 0) !== (field[id(i, j, k + 1)] < 0))
          quad(cellVert[cid(i - 1, j - 1, k)], cellVert[cid(i, j - 1, k)], cellVert[cid(i, j, k)], cellVert[cid(i - 1, j, k)]);
      }
    }
  }

  // Proyeksi ke permukaan dan normal dari gradien.
  const position = new Float32Array(pos);
  const normal = new Float32Array(pos.length);
  const e = h * 0.25;
  for (let p = 0; p < position.length; p += 3) {
    let x = position[p], y = position[p + 1], z = position[p + 2];
    for (let it = 0; it < projectIterations; it++) {
      const d = f(x, y, z);
      const [gx, gy, gz] = gradient(f, x, y, z, e);
      x -= d * gx;
      y -= d * gy;
      z -= d * gz;
    }
    position[p] = x;
    position[p + 1] = y;
    position[p + 2] = z;
    const g = gradient(f, x, y, z, e);
    normal[p] = g[0];
    normal[p + 1] = g[1];
    normal[p + 2] = g[2];
  }

  // Samakan orientasi segitiga dengan normal (gradien keluar).
  const index = new Uint32Array(tris);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2];
    const vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const nxs = normal[a] + normal[b] + normal[c], nys = normal[a + 1] + normal[b + 1] + normal[c + 1], nzs = normal[a + 2] + normal[b + 2] + normal[c + 2];
    if (fx * nxs + fy * nys + fz * nzs < 0) {
      const tmp = index[t + 1];
      index[t + 1] = index[t + 2];
      index[t + 2] = tmp;
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(position, 3));
  geo.setAttribute('normal', new BufferAttribute(normal, 3));
  geo.setIndex(new BufferAttribute(index, 1));
  return geo;
}

// Buang segitiga yang ketiga vertex-nya memenuhi `drop(x, y, z)`; vertex yatim dibersihkan.
export function dropTriangles(geo, drop) {
  const pos = geo.attributes.position.array;
  const idx = geo.index.array;
  const keep = [];
  const hidden = new Uint8Array(pos.length / 3);
  for (let v = 0; v < hidden.length; v++) hidden[v] = drop(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]) ? 1 : 0;
  for (let t = 0; t < idx.length; t += 3) {
    if (!(hidden[idx[t]] && hidden[idx[t + 1]] && hidden[idx[t + 2]])) keep.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  return compact(geo, keep);
}

export function compact(geo, tris) {
  const remap = new Map();
  const attrs = Object.entries(geo.attributes);
  const out = attrs.map(([, a]) => []);
  const index = [];
  for (const v of tris) {
    if (!remap.has(v)) {
      remap.set(v, remap.size);
      attrs.forEach(([, a], i) => {
        for (let c = 0; c < a.itemSize; c++) out[i].push(a.array[v * a.itemSize + c]);
      });
    }
    index.push(remap.get(v));
  }
  const g = new BufferGeometry();
  attrs.forEach(([name, a], i) => g.setAttribute(name, new BufferAttribute(new a.array.constructor(out[i]), a.itemSize, a.normalized)));
  g.setIndex(new BufferAttribute(new Uint32Array(index), 1));
  return g;
}

// Sederhanakan mesh (meshoptimizer) sampai batas error absolut (meter). Vertex yang tersisa adalah
// vertex asli sehingga tetap di permukaan SDF dan normalnya tetap valid.
export async function simplify(geo, errorAbs) {
  await MeshoptSimplifier.ready;
  const pos = geo.attributes.position.array;
  const [idx] = MeshoptSimplifier.simplify(geo.index.array, pos, 3, 0, errorAbs, ['ErrorAbsolute']);
  return compact(geo, idx);
}
