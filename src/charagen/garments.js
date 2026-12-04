import { Vector3, Quaternion, Euler, Box3 } from 'three';
import { unionOf, boundsOf, smin, torus, frustum } from './sdf.js';
import { bodyPrims } from './shapes.js';

const DEG = Math.PI / 180;

// Medan SDF satu pakaian: primitif tubuh dipertebal + potongan (keliman, pinggang, leher,
// bukaan depan, pergelangan kaki) + tambahan (kerah, rok).
export function garmentField(cfg, sk, item) {
  const def = cfg.garments[item.type];
  if (!def) throw new Error(`jenis pakaian tidak dikenal: ${item.type}`);
  const { H } = sk;
  const W = sk.world;
  const prims = bodyPrims(cfg, sk, { only: def.parts, dilate: def.thickness * H, cut: def.cut ?? {} });
  const extras = [];
  const box = boundsOf(prims);
  if (def.collar) {
    const c = def.collar;
    const t = torus({
      name: 'kerah', bone: 'upperChest', center: W.neck.clone().add(new Vector3(0, c.height * H, 0)),
      major: c.radius * H, minor: c.tube * H, rotation: new Quaternion().setFromEuler(new Euler(c.tilt * DEG, 0, 0)),
    });
    extras.push({ prim: t, k: c.k * H });
    box.union(t.bounds);
  }
  if (def.flare) {
    const fl = def.flare;
    const y0 = W.hips.y + def.waist.offset * H;
    const fr = frustum({
      name: 'rok', bone: 'hips', center: W.hips, y0, y1: y0 - fl.length * H,
      r0: fl.radiusTop * H, r1: fl.radiusBottom * H, depthScale: fl.depthScale,
    });
    extras.push({ prim: fr, k: cfg.smoothK.garment * H });
    box.union(fr.bounds);
  }
  const base = unionOf(prims, cfg.smoothK.garment * H);
  const clips = [];
  if (def.hem) clips.push((x, y) => W[def.hem.joint].y + def.hem.offset * H - y);
  if (def.waist) clips.push((x, y) => y - (W[def.waist.joint].y + def.waist.offset * H));
  if (def.ankle) clips.push((x, y) => y - (W[def.ankle.joint].y + def.ankle.offset * H));
  if (def.slot === 'shoes') clips.push((x, y) => -y);
  if (def.neckHole) {
    const r = def.neckHole.radius * H;
    clips.push((x, y, z) => r - Math.hypot(x - W.neck.x, z - W.neck.z));
  }
  if (def.openFront) {
    const half = (def.openFront.gap * H) / 2;
    const z0 = W.spine.z;
    clips.push((x, y, z) => -Math.max(Math.abs(x) - half, z0 - z));
  }
  const kClip = (cfg.clipSmooth ?? 0) * H;
  const f = (x, y, z) => {
    let d = base(x, y, z);
    for (const e of extras) d = smin(d, e.prim.eval(x, y, z), e.k);
    for (const c of clips) d = -smin(-d, -c(x, y, z), kClip);
    return d;
  };
  return { f, bounds: new Box3().copy(box).expandByScalar(H * 0.02), def, item };
}
