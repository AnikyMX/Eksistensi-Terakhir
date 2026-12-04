import { Vector3, Quaternion, Euler } from 'three';
import { capsule, ellipsoid, limb } from './sdf.js';
import { pick, vec } from './params.js';

const DEG = Math.PI / 180;
const sideName = (name, side) => (side === 'right' ? name.replace(/^left/, 'right') : name);
const mul = (x, f) => (Array.isArray(x) ? x.map((v) => v * f) : x * f);

// Besaran bentuk tubuh (0..1) untuk kunci charagen.bodyShape (mis. dada, bokong):
// dari desain (angka 0..1 atau nama tingkat) atau default per build.
export function shapeAmount(cfg, design, key) {
  const bs = cfg.bodyShape;
  const v = design.body?.[key];
  if (v === undefined || v === null) return pick(bs[key].default, design.body.build);
  if (typeof v === 'number') return Math.min(1, Math.max(0, v));
  if (!(v in bs.levels)) throw new Error(`tingkat ${key} tidak dikenal: ${v}`);
  return bs.levels[v];
}

export const shapeKeys = (cfg) => Object.keys(cfg.bodyShape).filter((k) => k !== 'levels' && k !== 'note');

// Elipsoid berparameter bentuk: radii/offset/rotasi diinterpolasi dari at0 (besaran 0) ke at1 (besaran 1).
export function shapedEllipsoid(cfg, key, amount, build) {
  const s = cfg.bodyShape[key];
  const lerp3 = (p, q) => p.map((x, i) => x + (q[i] - x) * amount);
  const get = (at, field, fallback) => pick(at[field] ?? fallback, build);
  return {
    radii: lerp3(get(s.at0, 'radii'), get(s.at1, 'radii')),
    offset: lerp3(get(s.at0, 'offset'), get(s.at1, 'offset')),
    rotation: lerp3(get(s.at0, 'rotation', [0, 0, 0]), get(s.at1, 'rotation', [0, 0, 0])),
  };
}

// Rotasi Euler (derajat) dicerminkan terhadap bidang X = 0 untuk sisi kanan (s = -1).
export function mirroredQuat(deg, s) {
  return new Quaternion().setFromEuler(new Euler(deg[0] * DEG, deg[1] * DEG * s, deg[2] * DEG * s));
}

// Primitif tubuh dari charagen.body.
// opts: dilate (m), only (nama dasar), cut {nama: 0..1}, ease {nama: profil H}, cutBand {width, thickness} (H).
// Primitif ber-`weights` dipecah: satu untuk bentuk (role 'shape') + ruas per tulang untuk bobot skin (role 'weight').
export function bodyPrims(cfg, sk, { dilate = 0, only = null, cut = {}, ease = {}, cutBand = null } = {}) {
  const { H, build } = sk;
  const out = [];
  const scale = (x) => (Array.isArray(x) ? x.map((r) => r * H) : x * H);
  for (const def of cfg.body) {
    if (only && !only.includes(def.name)) continue;
    for (const side of def.mirror ? ['left', 'right'] : [null]) {
      const s = side === 'right' ? -1 : 1;
      const J = (n) => {
        const p = sk.world[sideName(n, side)];
        if (!p) throw new Error(`sendi tidak dikenal: ${n}`);
        return p;
      };
      const off = (o) => (o ? new Vector3(o[0] * s, o[1], o[2]).multiplyScalar(H) : new Vector3());
      let bone = sideName(def.bone, side);
      if (def.extraBone && sk.bones[sideName(def.extraBone, side)]) bone = sideName(def.extraBone, side);
      const k = (def.k ?? cfg.smoothK.body) * H;
      const extra = { side, k, tau: def.weightTau ?? null };
      const dil = ease[def.name] ? ease[def.name].map((e) => dilate + e * H) : dilate;
      if (def.type === 'ellipsoid') {
        let { radii, offset, rotation } = def;
        if (def.shape) ({ radii, offset, rotation } = shapedEllipsoid(cfg, def.shape, sk.shape[def.shape], build));
        else [radii, rotation] = [pick(radii, build), rotation ? pick(rotation, build) : null];
        const r = vec(radii).multiplyScalar(H);
        if (Math.max(r.x, r.y, r.z) < 1e-4) continue;
        const rot = rotation && rotation.some((x) => x !== 0) ? mirroredQuat(rotation, s) : null;
        out.push({ ...ellipsoid({ name: def.name, bone, center: J(def.at).clone().add(off(offset)), radii: r, dilate: Array.isArray(dil) ? dil[0] : dil, rotation: rot }), ...extra });
      } else if (def.type === 'capsule') {
        const [ra, rb] = pick(def.r, build).map((r) => r * H);
        const a = J(def.a).clone().add(off(def.aOffset));
        const b = J(def.b).clone().add(off(def.bOffset));
        out.push({ ...capsule({ name: def.name, bone, a, b, ra, rb, cut: cut[def.name] ?? null, dilate: Array.isArray(dil) ? dil[0] : dil }), ...extra });
      } else if (def.type === 'limb') {
        const a = J(def.a).clone().add(off(def.aOffset));
        const b = J(def.b).clone().add(off(def.bOffset));
        const opts = {
          name: def.name, a, b,
          radius: scale(pick(def.radius, build)),
          aspect: def.aspect === undefined ? 1 : pick(def.aspect, build),
          shiftFront: def.shiftFront === undefined ? 0 : scale(pick(def.shiftFront, build)),
          shiftSide: def.shiftSide === undefined ? 0 : mul(scale(pick(def.shiftSide, build)), s),
          front: def.front ? vec(def.front) : null,
          caps: def.caps ?? [1, 1],
          cut: cut[def.name] ?? null,
          cutBand: cut[def.name] !== undefined && cutBand ? { width: cutBand.width * H, thickness: cutBand.thickness * H } : null,
          dilate: dil,
        };
        if (!def.weights) {
          out.push({ ...limb({ ...opts, bone }), ...extra });
          continue;
        }
        // Bentuk utuh + ruas bobot per tulang (batas ruas = proyeksi sendi tulang ke poros).
        const shape = limb({ ...opts, bone });
        out.push({ ...shape, ...extra, role: 'shape' });
        const ts = def.weights.map((n, i) => (i === 0 ? 0 : Math.min(1, Math.max(0, J(n).clone().sub(a).dot(shape.axis) / shape.length))));
        def.weights.forEach((n, i) => {
          const range = [ts[i], i + 1 < ts.length ? ts[i + 1] : 1];
          out.push({ ...limb({ ...opts, bone: sideName(n, side), range }), ...extra, name: `${def.name}:${n}`, role: 'weight' });
        });
      } else throw new Error(`jenis primitif tubuh tidak dikenal: ${def.type}`);
    }
  }
  return out;
}

export const shapePrims = (prims) => prims.filter((p) => p.role !== 'weight');
export const weightPrims = (prims) => prims.filter((p) => p.role !== 'shape');

// Primitif tangan satu sisi: telapak, pergelangan, dan ruas jari (tulang = sendi pangkal ruas).
export function handPrims(cfg, sk, side) {
  const { H, build } = sk;
  const s = side === 'left' ? 1 : -1;
  const hs = pick(cfg.skeleton.handScale, build) * H;
  const hand = sk.world[`${side}Hand`];
  const k = cfg.smoothK.hand * H;
  const out = [];
  const palm = cfg.hand.palm;
  out.push({
    ...ellipsoid({
      name: 'palm', bone: `${side}Hand`,
      center: hand.clone().add(new Vector3(palm.offset[0] * s, palm.offset[1], palm.offset[2]).multiplyScalar(hs)),
      radii: vec(palm.radii).multiplyScalar(hs),
    }), side, k,
  });
  const forearm = pick(cfg.body.find((d) => d.name === 'forearm').radius, build);
  const wristR = forearm[forearm.length - 1] * H * cfg.hand.wrist.radiusScale;
  const wf = cfg.hand.wrist.from;
  out.push({
    ...capsule({ name: 'wrist', bone: `${side}Hand`, a: hand.clone().add(new Vector3(wf[0] * s, wf[1], wf[2]).multiplyScalar(hs)), b: hand.clone(), ra: wristR, rb: wristR }),
    side, k,
  });
  for (const [finger, f] of Object.entries(cfg.skeleton.fingers)) {
    const joints = f.names.map((n) => sk.world[`${side}${finger}${n}`]);
    joints.push(sk.fingerTips[`${side}${finger}`]);
    for (let i = 0; i < f.names.length; i++) {
      const t0 = i / f.names.length, t1 = (i + 1) / f.names.length;
      const r = (t) => (f.radius[0] + (f.radius[1] - f.radius[0]) * t) * hs;
      out.push({
        ...capsule({ name: `${finger}${i}`, bone: `${side}${finger}${f.names[i]}`, a: joints[i], b: joints[i + 1], ra: r(t0), rb: r(t1) }),
        side, k: cfg.hand.fingerK * H,
      });
    }
  }
  return out;
}

// Primitif kepala (ruang kepala, satuan hh). `rotation` (derajat) dicerminkan untuk sisi kanan.
export function headPrims(cfg, sk, { dilate = 0, only = null, list = cfg.head.primitives } = {}) {
  const { hh, build } = sk;
  const out = [];
  for (const def of list) {
    if (only && !only.includes(def.name)) continue;
    for (const s of def.mirror ? [1, -1] : [1]) {
      const P = (a) => sk.headPoint([a[0] * s, a[1], a[2]]);
      const bone = def.bone ?? cfg.head.skinBone;
      const k = (def.k ?? cfg.smoothK.head) * hh;
      if (def.type === 'ellipsoid') {
        const rot = def.rotation ? mirroredQuat(pick(def.rotation, build), s) : null;
        out.push({ ...ellipsoid({ name: def.name, bone, center: P(pick(def.center, build)), radii: vec(pick(def.radii, build)).multiplyScalar(hh), dilate, rotation: rot }), k });
      } else if (def.type === 'capsule') {
        const [ra, rb] = pick(def.r, build).map((r) => r * hh);
        out.push({ ...capsule({ name: def.name, bone, a: P(pick(def.a, build)), b: P(pick(def.b, build)), ra, rb, dilate }), k });
      } else throw new Error(`jenis primitif kepala tidak dikenal: ${def.type}`);
    }
  }
  return out;
}
