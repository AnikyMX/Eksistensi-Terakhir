import { BufferGeometry, BufferAttribute, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ellipsoid, gradient, smin } from './sdf.js';
import { polygonize, simplify } from './mesher.js';
import { pick, vec, rng } from './params.js';

const DEG = Math.PI / 180;

// Rambut anime: topi rambut (SDF kranium dipertebal, dipotong garis rambut) + gumpalan runcing
// yang mengalir mengikuti gravitasi dan bertumbukan dengan kepala/tubuh.
export async function buildHair(cfg, sk, design, colliderF, seed) {
  const hc = cfg.hair;
  const style = hc.styles[design.hair.style];
  if (!style) throw new Error(`gaya rambut tidak dikenal: ${design.hair.style}`);
  const { hh, build } = sk;
  const cranDef = cfg.head.primitives.find((p) => p.name === 'cranium');
  const center = sk.headPoint(cranDef.center);
  const radii = vec(pick(cranDef.radii, build)).multiplyScalar(hh);
  const thick = hc.capThickness * hh;
  const cap = ellipsoid({ name: 'hairCap', bone: 'head', center, radii, dilate: thick });

  // Tinggi garis rambut (satuan hh, dari dagu) sebagai fungsi sudut keliling kepala (0 = depan).
  const hl = hc.hairline;
  const hairlineY = (x, z) => {
    const c = Math.cos(Math.atan2(x - center.x, z - center.z));
    return c >= 0 ? hl.side + (hl.front - hl.side) * c : hl.side + (hl.back - hl.side) * -c;
  };
  const kEdge = (hc.hairlineSmooth ?? 0) * hh;
  const capF = (x, y, z) => -smin(-cap.eval(x, y, z), -((sk.headOrigin.y + hairlineY(x, z) * hh) - y), kEdge);
  const capRaw = polygonize(capF, cap.bounds, cfg.resolution.hairCap, { projectIterations: cfg.surface.projectIterations });
  const capGeo = await simplify(capRaw, cfg.simplifyError.hairCap);

  const random = rng(seed);
  const clumps = [];
  const cl = hc.clump;
  const margin = hc.collisionMargin * hh;
  const collide = (x, y, z) => Math.min(colliderF(x, y, z), cap.eval(x, y, z) + thick * 0.5);
  for (const g of style.groups) {
    for (const mirror of g.mirror ? [1, -1] : [1]) {
      for (let i = 0; i < g.count; i++) {
        const theta = (g.theta[0] + (g.theta[1] - g.theta[0]) * ((i + 0.3 + random() * 0.4) / g.count)) * DEG * mirror;
        const phi = (g.phi[0] + (g.phi[1] - g.phi[0]) * random()) * DEG;
        const length = (g.length[0] + (g.length[1] - g.length[0]) * random()) * hh;
        const out = new Vector3(Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta));
        // akar: susuri dari pusat ke luar sampai permukaan topi, lalu sedikit ke dalam
        let r = 0;
        while (cap.eval(center.x + out.x * r, center.y + out.y * r, center.z + out.z * r) < 0 && r < hh * 2) r += hh * 0.005;
        const root = center.clone().addScaledVector(out, r - thick * 0.6);
        clumps.push(clump(root, out, length, g, cl, hh, collide, margin, center, random));
      }
    }
  }
  const geo = mergeGeometries([capGeo, ...clumps]);
  return { geo, stats: { topi: `${capRaw.index.count / 3} -> ${capGeo.index.count / 3}`, gumpalan: clumps.length } };
}

function clump(root, out, length, g, cl, hh, collide, margin, center, random) {
  const n = cl.segments;
  const step = length / n;
  const down = new Vector3(0, -1, 0);
  const pts = [root.clone()];
  // arah awal: menyusuri permukaan kepala ke bawah (proyeksi gravitasi ke bidang singgung)
  let dir = down.clone().addScaledVector(out, -down.dot(out));
  if (dir.lengthSq() < 1e-4) dir.set(out.x, 0, out.z);
  if (dir.lengthSq() < 1e-8) dir.set(0, 0, -1);
  dir.normalize();
  const curl = (g.curl + (random() - 0.5) * g.curl) * DEG;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const p = pts[i - 1];
    const radial = p.clone().sub(center).normalize();
    const want = dir.clone().lerp(down, Math.min(1, g.droop * (0.3 + t * 1.4))).normalize();
    dir.lerp(want, 0.55).normalize();
    // lengkung: putar sedikit ke arah luar kepala
    const side = new Vector3().crossVectors(dir, radial).normalize();
    if (side.lengthSq() > 1e-6) dir.applyAxisAngle(side, -curl / n);
    const q = p.clone().addScaledVector(dir, step);
    for (let it = 0; it < 4; it++) {
      const d = collide(q.x, q.y, q.z);
      if (d >= margin) break;
      const [gx, gy, gz] = gradient(collide, q.x, q.y, q.z, hh * 0.004);
      q.add(new Vector3(gx, gy, gz).multiplyScalar(margin - d));
    }
    dir = q.clone().sub(p).normalize();
    pts.push(q);
  }
  // tabung penampang lensa yang meruncing, ujung satu titik
  const pos = [];
  const index = [];
  const ring = cl.ring;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const p = pts[i];
    const tan = pts[i + 1].clone().sub(p).normalize();
    const radial = p.clone().sub(center).normalize();
    let sideV = new Vector3().crossVectors(tan, radial);
    if (sideV.lengthSq() < 1e-8) sideV = new Vector3(1, 0, 0);
    sideV.normalize();
    const normalV = new Vector3().crossVectors(sideV, tan).normalize();
    const prof = 1 - cl.taper * Math.pow(t, cl.taperPower);
    const w = g.width * hh * 0.5 * prof;
    const th = g.thickness * hh * 0.5 * prof;
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const lens = 1 - cl.lens * Math.abs(ca) * Math.abs(ca);
      const v = p.clone().addScaledVector(sideV, ca * w).addScaledVector(normalV, sa * th * lens);
      pos.push(v.x, v.y, v.z);
    }
  }
  const tip = pts[n];
  pos.push(tip.x, tip.y, tip.z);
  const tipIdx = n * ring;
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < ring; k++) {
      const a = i * ring + k, b = i * ring + ((k + 1) % ring), c = (i + 1) * ring + ((k + 1) % ring), d = (i + 1) * ring + k;
      index.push(a, d, c, a, c, b);
    }
  }
  for (let k = 0; k < ring; k++) index.push((n - 1) * ring + k, tipIdx, (n - 1) * ring + ((k + 1) % ring));
  // tutup pangkal
  const rootCenter = pos.length / 3;
  pos.push(root.x, root.y, root.z);
  for (let k = 0; k < ring; k++) index.push(rootCenter, k, (k + 1) % ring);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setIndex(new BufferAttribute(new Uint32Array(index), 1));
  geo.computeVertexNormals();
  return geo;
}
