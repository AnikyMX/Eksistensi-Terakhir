import { Vector3 } from 'three';
import { capsule, ellipsoid } from './sdf.js';
import { pick, vec } from './params.js';

const sideName = (name, side) => (side === 'right' ? name.replace(/^left/, 'right') : name);

// Primitif tubuh dari charagen.body. opts: dilate (m), only (nama dasar), cut {nama: 0..1}.
export function bodyPrims(cfg, sk, { dilate = 0, only = null, cut = {} } = {}) {
  const { H, build } = sk;
  const out = [];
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
      const bone = sideName(def.bone, side);
      const k = (def.k ?? cfg.smoothK.body) * H;
      if (def.type === 'ellipsoid') {
        const radii = vec(pick(def.radii, build)).multiplyScalar(H);
        if (Math.max(radii.x, radii.y, radii.z) < 1e-4) continue;
        out.push({ ...ellipsoid({ name: def.name, bone, center: J(def.at).clone().add(off(def.offset)), radii, dilate }), side, k });
      } else if (def.type === 'capsule') {
        const [ra, rb] = pick(def.r, build).map((r) => r * H);
        const a = J(def.a).clone().add(off(def.aOffset));
        const b = J(def.b).clone().add(off(def.bOffset));
        out.push({ ...capsule({ name: def.name, bone, a, b, ra, rb, cut: cut[def.name] ?? null, dilate }), side, k });
      } else throw new Error(`jenis primitif tubuh tidak dikenal: ${def.type}`);
    }
  }
  return out;
}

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
  const forearmDef = cfg.body.find((d) => d.name === 'forearm');
  const wristR = pick(forearmDef.r, build)[1] * H * cfg.hand.wrist.radiusScale;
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

// Primitif kepala (ruang kepala, satuan hh).
export function headPrims(cfg, sk, { dilate = 0, only = null } = {}) {
  const { hh, build } = sk;
  const out = [];
  for (const def of cfg.head.primitives) {
    if (only && !only.includes(def.name)) continue;
    for (const s of def.mirror ? [1, -1] : [1]) {
      const P = (a) => sk.headPoint([a[0] * s, a[1], a[2]]);
      const bone = def.bone ?? cfg.head.skinBone;
      const k = (def.k ?? cfg.smoothK.head) * hh;
      if (def.type === 'ellipsoid') {
        out.push({ ...ellipsoid({ name: def.name, bone, center: P(def.center), radii: vec(pick(def.radii, build)).multiplyScalar(hh), dilate }), k });
      } else if (def.type === 'capsule') {
        const [ra, rb] = pick(def.r, build).map((r) => r * hh);
        out.push({ ...capsule({ name: def.name, bone, a: P(def.a), b: P(def.b), ra, rb, dilate }), k });
      } else throw new Error(`jenis primitif kepala tidak dikenal: ${def.type}`);
    }
  }
  return out;
}
