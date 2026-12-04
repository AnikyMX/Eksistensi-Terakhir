import { BufferGeometry, BufferAttribute, CatmullRomCurve3, TubeGeometry, Vector3, Shape, ShapeGeometry, Matrix4 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gradient, roundedBox } from './sdf.js';
import { polygonize, simplify } from './mesher.js';

// Dorong titik keluar dari permukaan `f` sampai berjarak `dist`.
function pushOut(f, p, dist, e) {
  const q = p.clone();
  for (let i = 0; i < 8; i++) {
    const d = f(q.x, q.y, q.z);
    if (Math.abs(d - dist) < e * 0.5) break;
    const [gx, gy, gz] = gradient(f, q.x, q.y, q.z, e);
    q.x += gx * (dist - d);
    q.y += gy * (dist - d);
    q.z += gz * (dist - d);
  }
  return q;
}

// Kacamata: dua bingkai superelips, jembatan, gagang ke telinga, lensa transparan. Kaku pada kepala.
export function buildGlasses(cfg, sk, headF) {
  const g = cfg.accessories.glasses;
  const { hh } = sk;
  const P = (x, y, z) => sk.headPoint([x, y, z]);
  // z bingkai: permukaan wajah di depan mata + jarak maju
  let zFace = sk.headOrigin.z + hh * 1.2;
  const eye = P(cfg.face.eye.center[0], g.y, 0);
  while (headF(eye.x, eye.y, zFace) > 0 && zFace > sk.headOrigin.z - hh) zFace -= hh * 0.002;
  const z = zFace + g.forward * hh;
  const frames = [];
  const lenses = [];
  const [w, h] = g.rim;
  const tubeR = (g.tube * hh) / 2;
  const n = 48;
  for (const s of [1, -1]) {
    const cx = cfg.face.eye.center[0] * s;
    const pts = [];
    const shape = new Shape();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const ex = 2 / g.superellipse;
      const px = Math.sign(ca) * Math.abs(ca) ** ex * (w / 2), py = Math.sign(sa) * Math.abs(sa) ** ex * (h / 2);
      const wp = P(cx + px, g.y + py, 0);
      wp.z = z;
      pts.push(wp);
      if (i === 0) shape.moveTo(wp.x, wp.y);
      else shape.lineTo(wp.x, wp.y);
    }
    frames.push(new TubeGeometry(new CatmullRomCurve3(pts, true), n, tubeR, 6, true));
    const lens = new ShapeGeometry(shape);
    lens.applyMatrix4(new Matrix4().makeTranslation(0, 0, z));
    lenses.push(lens);
    // gagang: dari tepi luar bingkai ke telinga, menjauhi kulit kepala
    const outer = P(cx + (w / 2) * s, g.y, 0);
    outer.z = z;
    const end = P(g.templeEnd[0] * s, g.templeEnd[1], g.templeEnd[2]);
    const ctrl = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const p = outer.clone().lerp(end, t);
      ctrl.push(headF(p.x, p.y, p.z) < g.margin * hh ? pushOut(headF, p, g.margin * hh, hh * 0.004) : p);
    }
    frames.push(new TubeGeometry(new CatmullRomCurve3(ctrl), 16, tubeR * 0.8, 5, false));
  }
  // jembatan
  const inner = [1, -1].map((s) => {
    const p = P((cfg.face.eye.center[0] - w / 2) * s, g.y + h * 0.15, 0);
    p.z = z;
    return p;
  });
  const mid = inner[0].clone().lerp(inner[1], 0.5);
  mid.y += g.bridgeLift * hh;
  frames.push(new TubeGeometry(new CatmullRomCurve3([inner[0], mid, inner[1]]), 8, tubeR * 0.8, 5, false));
  const strip = (geo) => {
    const out = new BufferGeometry();
    out.setAttribute('position', geo.attributes.position);
    out.setAttribute('normal', geo.attributes.normal);
    out.setIndex(geo.index);
    return out;
  };
  return { frame: mergeGeometries(frames.map(strip)), lens: mergeGeometries(lenses.map((l) => strip(l))) };
}

// Tas selempang: tali pita menyusuri permukaan luar tubuh/pakaian (bahu seberang -> depan/belakang -> tas),
// tas kotak membulat di pinggul sisi `side`.
export async function buildSlingBag(cfg, sk, item, outerF) {
  const a = cfg.accessories.slingBag;
  const { H } = sk;
  const W = sk.world;
  const s = item.side === 'right' ? -1 : 1;
  const bagCenter = new Vector3((W.leftUpperLeg.x + a.bag[0] * 0.6) * s / 1, W.hips.y - a.hangBelowHips * H, W.hips.z + a.bagForward * H);
  bagCenter.x = s * Math.abs(W.leftUpperLeg.x) + s * a.bag[0] * H * 0.9;
  const box = roundedBox({ name: 'tas', bone: 'hips', center: bagCenter, half: new Vector3(...a.bag).multiplyScalar(H / 2), round: a.bagRadius * H });
  const bagRaw = polygonize(box.eval, box.bounds, cfg.resolution.accessory, { projectIterations: cfg.surface.projectIterations });
  const bag = await simplify(bagRaw, cfg.simplifyError.accessory);

  const shoulder = new Vector3(-s * W.leftShoulder.x * 2.2, W.upperChest.y + 0.07 * H, W.neck.z);
  const top = bagCenter.clone().add(new Vector3(0, (a.bag[1] * H) / 2, 0));
  const path = [
    top.clone().add(new Vector3(0, 0, a.bag[2] * H * 0.6)),
    new Vector3(s * 0.05 * H, W.spine.y, W.spine.z + 0.2 * H),
    new Vector3(-s * 0.03 * H, W.chest.y + 0.03 * H, W.chest.z + 0.2 * H),
    shoulder,
    new Vector3(-s * 0.03 * H, W.chest.y + 0.03 * H, W.chest.z - 0.2 * H),
    new Vector3(s * 0.05 * H, W.spine.y, W.spine.z - 0.2 * H),
    top.clone().add(new Vector3(0, 0, -a.bag[2] * H * 0.6)),
  ];
  const curve = new CatmullRomCurve3(path);
  const off = a.offset * H;
  const e = H * 0.003;
  let pts = curve.getSpacedPoints(a.samples).map((p, i, arr) => (i === 0 || i === arr.length - 1 ? p : pushOut(outerF, p, off, e)));
  // Relaksasi: haluskan lintasan (rata-rata tetangga) lalu dorong lagi ke luar permukaan,
  // supaya tali tidak bergerigi di lekuk bahu/leher/dada.
  for (let it = 0; it < a.relax; it++) {
    pts = pts.map((p, i, arr) => (i === 0 || i === arr.length - 1 ? p : pushOut(outerF, p.clone().lerp(arr[i - 1].clone().add(arr[i + 1]).multiplyScalar(0.5), 0.6), off, e)));
  }
  // pita: lebar menyinggung permukaan, tebal searah normal
  const pos = [];
  const index = [];
  const [sw, st] = [a.strap[0] * H / 2, a.strap[1] * H / 2];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const tan = pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize();
    const [gx, gy, gz] = gradient(outerF, p.x, p.y, p.z, e);
    const nrm = new Vector3(gx, gy, gz);
    const side = new Vector3().crossVectors(tan, nrm).normalize();
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const q = p.clone().addScaledVector(side, u * sw).addScaledVector(nrm, v * st);
      pos.push(q.x, q.y, q.z);
    }
  }
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < 4; k++) {
      const a0 = i * 4 + k, a1 = i * 4 + ((k + 1) % 4), b0 = a0 + 4, b1 = a1 + 4;
      index.push(a0, a1, b1, a0, b1, b0);
    }
  }
  const strap = new BufferGeometry();
  strap.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  strap.setIndex(index);
  strap.computeVertexNormals();
  return { bag, strap, stats: { tas: `${bagRaw.index.count / 3} -> ${bag.index.count / 3}`, tali: index.length / 3 } };
}
