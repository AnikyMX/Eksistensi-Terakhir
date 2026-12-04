import { BufferGeometry, BufferAttribute, Vector3, Color, CanvasTexture, SRGBColorSpace } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ellipsoid, gradient, smin, smoothstep } from './sdf.js';
import { polygonize, simplify } from './mesher.js';
import { pick, vec, rng } from './params.js';
import { shadeColor } from './materials.js';

const DEG = Math.PI / 180;

// Rambut anime: volume (kulit kepala dipertebal, tebal di ubun-ubun, tipis di garis rambut) +
// gumpalan runcing yang mengalir mengikuti gravitasi dan bertumbukan dengan kepala/tubuh.
// UV: u melingkari penampang gumpalan (0..0.5 sisi luar, 0.5..1 sisi dalam), v = tinggi dunia
// (dinormalisasi) sehingga pita kilau (angel ring) berada pada ketinggian kepala yang sama.
export async function buildHair(cfg, sk, design, colliderF, seed) {
  const hc = cfg.hair;
  const style = hc.styles[design.hair.style];
  if (!style) throw new Error(`gaya rambut tidak dikenal: ${design.hair.style}`);
  const { hh, build } = sk;
  const o = sk.headOrigin;
  const cranDef = cfg.head.primitives.find((p) => p.name === 'cranium');
  const center = sk.headPoint(pick(cranDef.center, build));
  const radii = vec(pick(cranDef.radii, build)).multiplyScalar(hh);
  const cranium = ellipsoid({ name: 'cranium', bone: 'head', center, radii });

  // Garis rambut (satuan hh, dari dagu) sebagai fungsi sudut keliling kepala (0 = depan).
  const hl = hc.hairline;
  const hairlineY = (x, z) => {
    const c = Math.cos(Math.atan2(x - center.x, z - center.z));
    return c >= 0 ? hl.side + (hl.front - hl.side) * c : hl.side + (hl.back - hl.side) * -c;
  };
  const cap = { ...hc.cap, ...(style.cap ?? {}) };
  const thickAt = (x, y, z) => (cap.edge + (cap.crown - cap.edge) * smoothstep(0, cap.ramp, (y - o.y) / hh - hairlineY(x, z))) * hh;
  const volume = (x, y, z) => cranium.eval(x, y, z) - thickAt(x, y, z);
  const kEdge = cap.hairlineSmooth * hh;
  const capF = (x, y, z) => -smin(-volume(x, y, z), -((o.y + hairlineY(x, z) * hh) - y), kEdge);
  const capBounds = cranium.bounds.clone().expandByScalar(cap.crown * hh);
  const capRaw = polygonize(capF, capBounds, cfg.resolution.hairCap, { projectIterations: cfg.surface.projectIterations });
  const capGeo = await simplify(capRaw, cfg.simplifyError.hairCap);

  const random = rng(seed);
  const cl = hc.clump;
  const collide = (x, y, z) => Math.min(colliderF(x, y, z), volume(x, y, z));
  const clumps = [];
  for (const g of style.groups) {
    for (const mirror of g.mirror ? [1, -1] : [1]) {
      for (let i = 0; i < g.count; i++) {
        const theta = (g.theta[0] + (g.theta[1] - g.theta[0]) * ((i + 0.3 + random() * 0.4) / g.count)) * DEG * mirror;
        const phi = (g.phi[0] + (g.phi[1] - g.phi[0]) * random()) * DEG;
        const length = (g.length[0] + (g.length[1] - g.length[0]) * random()) * hh;
        const out = new Vector3(Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta));
        // akar: susuri dari pusat ke luar sampai permukaan volume rambut, lalu sedikit ke dalam (+ angkat)
        let r = 0;
        while (volume(center.x + out.x * r, center.y + out.y * r, center.z + out.z * r) < 0 && r < hh * 2) r += hh * 0.004;
        const root = center.clone().addScaledVector(out, r - cl.rootSink * hh + (g.lift ?? 0) * hh);
        const geo = clump(root, out, length, g, cl, hh, collide, (g.margin ?? hc.collisionMargin) * hh, center, random, mirror);
        geo.userData.vShift = (random() - 0.5) * 2 * hc.texture.band.jitter * hh;
        clumps.push(geo);
      }
    }
  }

  // v dari tinggi dunia; topi rambut memakai u = tengah sisi luar.
  const parts = [capGeo, ...clumps];
  let yMin = Infinity, yMax = -Infinity;
  for (const geo of parts) {
    const p = geo.attributes.position.array;
    for (let i = 1; i < p.length; i += 3) {
      yMin = Math.min(yMin, p[i]);
      yMax = Math.max(yMax, p[i]);
    }
  }
  const span = yMax - yMin || 1;
  for (const geo of parts) {
    const p = geo.attributes.position.array;
    const n = p.length / 3;
    const uv = new Float32Array(n * 2);
    const u = geo.userData.u;
    const shift = geo.userData.vShift ?? 0;
    for (let i = 0; i < n; i++) {
      uv[i * 2] = u ? u[i] : 0.25;
      uv[i * 2 + 1] = (p[i * 3 + 1] - yMin + shift) / span;
    }
    geo.setAttribute('uv', new BufferAttribute(uv, 2));
    geo.userData = {};
  }
  const geo = mergeGeometries(parts);
  const tex = hairTextures(design.hair.color, hc.texture, cfg.mtoon.shadeHair, { yMin, span, bandY: o.y + hc.texture.band.y * hh, bandLen: hc.texture.band.length * hh }, `${seed}:tekstur`);
  return { geo, ...tex, stats: { topi: `${capRaw.index.count / 3} -> ${capGeo.index.count / 3}`, gumpalan: clumps.length } };
}

function clump(root, out, length, g, cl, hh, collide, margin, center, random, mirror) {
  const n = cl.segments;
  const step = length / n;
  const down = new Vector3(0, -1, 0);
  const pts = [root.clone()];
  // arah awal: menyusuri permukaan kepala ke bawah (proyeksi gravitasi ke bidang singgung)
  let dir = down.clone().addScaledVector(out, -down.dot(out));
  if (dir.lengthSq() < 1e-4) dir.set(out.x, 0, out.z);
  if (dir.lengthSq() < 1e-8) dir.set(0, 0, -1);
  dir.normalize();
  if (g.sweep) dir.applyAxisAngle(out, g.sweep * DEG * mirror).normalize();
  const curl = (g.curl + (random() - 0.5) * g.curl) * DEG;
  const flick = (g.flick ?? 0) * DEG;
  const flickFrom = 1 - (g.flickLength ?? cl.flickLength);
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const p = pts[i - 1];
    const radial = p.clone().sub(center).normalize();
    const want = dir.clone().lerp(down, Math.min(1, g.droop * (0.3 + t * 1.4))).normalize();
    dir.lerp(want, 0.55).normalize();
    // lengkung: putar sedikit ke arah luar kepala; ujung dapat melentik (flick)
    const side = new Vector3().crossVectors(dir, radial).normalize();
    if (side.lengthSq() > 1e-6) {
      dir.applyAxisAngle(side, -curl / n);
      if (flick && t > flickFrom) dir.applyAxisAngle(side, -flick / (n * (1 - flickFrom)));
    }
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
  // tabung penampang lensa yang meruncing; cincin ring+1 (sambungan UV), ujung digandakan per kolom.
  const ring = cl.ring;
  const inner = g.layer === 'inner';
  const uOf = (k) => (inner ? 0.5 + (0.5 * k) / ring : k / ring);
  const pos = [], us = [], index = [];
  const taper = g.taper ?? cl.taper;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const p = pts[i];
    const tan = pts[i + 1].clone().sub(p).normalize();
    const radial = p.clone().sub(center).normalize();
    let sideV = new Vector3().crossVectors(tan, radial);
    if (sideV.lengthSq() < 1e-8) sideV = new Vector3(1, 0, 0);
    sideV.normalize();
    const normalV = new Vector3().crossVectors(sideV, tan).normalize();
    const prof = 1 - taper * Math.pow(t, cl.taperPower);
    const w = g.width * hh * 0.5 * prof;
    const th = g.thickness * hh * 0.5 * prof;
    for (let k = 0; k <= ring; k++) {
      const a = (k / ring) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const lens = 1 - cl.lens * Math.abs(ca) * Math.abs(ca);
      const v = p.clone().addScaledVector(sideV, ca * w).addScaledVector(normalV, sa * th * lens);
      pos.push(v.x, v.y, v.z);
      us.push(uOf(k));
    }
  }
  const R = ring + 1;
  const tip = pts[n];
  const tipBase = n * R;
  for (let k = 0; k < ring; k++) {
    pos.push(tip.x, tip.y, tip.z);
    us.push(uOf(k + 0.5));
  }
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < ring; k++) {
      const a = i * R + k, b = i * R + k + 1, c = (i + 1) * R + k + 1, d = (i + 1) * R + k;
      index.push(a, d, c, a, c, b);
    }
  }
  for (let k = 0; k < ring; k++) index.push((n - 1) * R + k, tipBase + k, (n - 1) * R + k + 1);
  // tutup pangkal
  const rootCenter = pos.length / 3;
  pos.push(root.x, root.y, root.z);
  us.push(uOf(ring / 4));
  for (let k = 0; k < ring; k++) index.push(rootCenter, k, k + 1);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setIndex(new BufferAttribute(new Uint32Array(index), 1));
  geo.computeVertexNormals();
  geo.userData.u = us;
  return geo;
}

// Tekstur rambut (warna dasar + tekstur bayangan): tepi helai gelap, sisi dalam gelap,
// garis helai acak, dan kilau berbentuk lensa runcing per helai pada pita ketinggian kepala.
function hairTextures(hex, t, shade, { yMin, span, bandY, bandLen }, seed) {
  const [W, H] = t.size;
  const base = new Color(hex);
  const tint = new Color(t.band.tint);
  const random = rng(seed);
  const streaks = Array.from({ length: t.streaks.count }, () => ({ u: 0.04 + random() * 0.42, w: t.streaks.width * (0.6 + random() * 0.8) }));
  const vb = (bandY - yMin) / span;
  const halfLen = bandLen / 2 / span;
  const paint = (shaded) => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    const img = g.createImageData(W, H);
    const col = new Color();
    const rgb = { r: 0, g: 0, b: 0 };
    const hsl = {};
    base.getHSL(hsl, SRGBColorSpace);
    const hi = new Color().setHSL(hsl.h, hsl.s * t.band.saturation, Math.min(1, hsl.l + t.band.lift), SRGBColorSpace).lerp(tint, t.band.tintMix);
    const baseS = shaded ? shadeColor(base, shade) : base;
    const hiS = shaded ? shadeColor(hi, shade) : hi;
    for (let py = 0; py < H; py++) {
      const v = 1 - (py + 0.5) / H;
      for (let px = 0; px < W; px++) {
        const u = (px + 0.5) / W;
        const outer = u < 0.5;
        let f = 1;
        const de = Math.min(u, Math.abs(u - 0.5), 1 - u);
        f *= 1 - (1 - t.edgeDark) * (1 - smoothstep(0, t.edgeWidth, de));
        if (!outer) f *= t.innerDark;
        else for (const s of streaks) f *= 1 - (1 - t.streaks.dark) * (1 - smoothstep(0, s.w, Math.abs(u - s.u)));
        col.copy(baseS).multiplyScalar(f);
        if (outer && halfLen > 0) {
          // lensa runcing di tengah sisi luar: |dv|/L + (|du|/Wd)^1.5 < 1
          const du = Math.abs(u / 0.5 - 0.5) / t.band.width;
          const dv = Math.abs(v - vb) / halfLen;
          const m = dv + Math.pow(du, 1.5);
          const h = 1 - smoothstep(0.85, 1.0, m);
          if (h > 0) col.lerp(hiS, h);
        }
        col.getRGB(rgb, SRGBColorSpace);
        const o = (py * W + px) * 4;
        img.data[o] = Math.round(rgb.r * 255);
        img.data[o + 1] = Math.round(rgb.g * 255);
        img.data[o + 2] = Math.round(rgb.b * 255);
        img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  };
  return { map: paint(false), shadeMap: paint(true) };
}
