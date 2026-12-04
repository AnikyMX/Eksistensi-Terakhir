import { Vector3, Quaternion, Euler, Box3 } from 'three';
import { unionOf, boundsOf, smin, torus, frustum, capsule, smoothstep } from './sdf.js';
import { bodyPrims, shapePrims } from './shapes.js';

const DEG = Math.PI / 180;

// Medan SDF satu pakaian: primitif tubuh dipertebal + potongan (keliman, pinggang, leher,
// bukaan depan, pergelangan kaki) + tambahan (kerah, rok, juntai dada). Potongan ber-`band`
// {width, thickness} (H) menebalkan tepinya (keliman/ban pinggang/kerah rajut/plaket).
// `sole` {height, extra, color} memisahkan sol sepatu menjadi medan tersendiri.
export function garmentField(cfg, sk, item) {
  const def = cfg.garments[item.type];
  if (!def) throw new Error(`jenis pakaian tidak dikenal: ${item.type}`);
  const { H } = sk;
  const W = sk.world;
  const prims = shapePrims(bodyPrims(cfg, sk, { only: def.parts, dilate: def.thickness * H, cut: def.cut ?? {}, ease: def.ease ?? {}, cutBand: def.cutBand ?? null }));
  const extras = [];
  const box = boundsOf(prims);
  if (def.drape) {
    // Kain menjuntai dari puncak dada ke perut (tidak masuk ke lipatan bawah dada).
    const dr = def.drape;
    for (const p of prims.filter((q) => q.name === dr.from)) {
      const { x: rx, y: ry, z: rz } = p.radii;
      const b = p.center.clone().add(new Vector3(0, -ry * dr.down, -rz * dr.back));
      const cap = capsule({ name: 'juntai', bone: p.bone, a: p.center, b, ra: rz * dr.radius[0], rb: rz * dr.radius[1] });
      extras.push({ prim: cap, k: dr.k * H });
      box.union(cap.bounds);
      void rx;
    }
  }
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
      folds: fl.folds ? { count: fl.folds.count, depth: fl.folds.depth * H, power: fl.folds.power } : null,
    });
    extras.push({ prim: fr, k: cfg.smoothK.garment * H });
    box.union(fr.bounds);
  }
  const base = unionOf(prims, cfg.smoothK.garment * H);
  const clips = [];
  const clip = (spec, c) => clips.push({ c, band: spec.band ? { w: spec.band.width * H, t: spec.band.thickness * H } : null });
  if (def.hem) clip(def.hem, (x, y) => W[def.hem.joint].y + def.hem.offset * H - y);
  if (def.waist) clip(def.waist, (x, y) => y - (W[def.waist.joint].y + def.waist.offset * H));
  if (def.ankle) clip(def.ankle, (x, y) => y - (W[def.ankle.joint].y + def.ankle.offset * H));
  if (def.slot === 'shoes') clip({}, (x, y) => -y);
  if (def.neckHole) {
    const r = def.neckHole.radius * H;
    clip(def.neckHole, (x, y, z) => r - Math.hypot(x - W.neck.x, z - W.neck.z));
  }
  if (def.openFront) {
    const half = (def.openFront.gap * H) / 2;
    const z0 = W.spine.z;
    clip(def.openFront, (x, y, z) => -Math.max(Math.abs(x) - half, z0 - z));
  }
  const kClip = (cfg.clipSmooth ?? 0) * H;
  const raw = (x, y, z) => {
    let d = base(x, y, z);
    for (const e of extras) d = smin(d, e.prim.eval(x, y, z), e.k);
    return d;
  };
  const finish = (d, x, y, z) => {
    for (const { c, band } of clips) if (band) d -= band.t * smoothstep(-band.w * 1.3, -band.w * 0.7, c(x, y, z));
    for (const { c } of clips) d = -smin(-d, -c(x, y, z), kClip);
    return d;
  };
  const bounds = new Box3().copy(box).expandByScalar(H * 0.02);
  if (!def.sole) return { f: (x, y, z) => finish(raw(x, y, z), x, y, z), bounds, def, item };
  // Sepatu: bagian atas di atas sol (sedikit bertumpuk), sol = bentuk sepatu dilebarkan di bawah tinggi sol.
  const so = def.sole;
  const top = so.height * H, extra = so.extra * H;
  const upper = (x, y, z) => finish(Math.max(raw(x, y, z), top * 0.6 - y), x, y, z);
  const sole = (x, y, z) => Math.max(raw(x, y, z) - extra, y - top, -y);
  return { f: upper, bounds, def, item, sole: { f: sole, bounds: bounds.clone().expandByScalar(extra), color: item.sole?.color ?? so.color } };
}
