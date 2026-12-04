import { BufferGeometry, BufferAttribute, CanvasTexture, SRGBColorSpace, Vector3, Color } from 'three';
import { gradient, unionOf, smoothstep, profile } from './sdf.js';
import { headPrims } from './shapes.js';

// Wajah anime: fitur (mata, alis, mulut, hidung) sebagai "patch" bertekstur kanvas yang
// diproyeksikan ke permukaan kepala. Mata kiri/kanan satu mesh dengan morph blinkLeft/blinkRight.
// Normal kulit wajah dan patch dicampur dengan normal "proxy" halus agar bayangan toon bersih.

// Pilih nilai per build: pasangan string [maskulin, feminin] diambil yang terdekat.
const byBuild = (pair, build) => (Array.isArray(pair) ? pair[build < 0.5 ? 0 : 1] : pair);

// ---------- normal wajah halus ----------
export function faceShading(cfg, sk, headShape) {
  const sp = cfg.face.shadingProxy;
  const { hh, headOrigin: o } = sk;
  const proxy = unionOf(headPrims(cfg, sk, { list: sp.primitives }), sp.k * hh);
  const excl = unionOf(headShape.filter((p) => sp.exclude.includes(p.name)), 0);
  const e = hh * 0.004;
  const weight = (x, y, z) => {
    const zh = (z - o.z) / hh, yh = (y - o.y) / hh;
    let w = sp.max * smoothstep(sp.zFrom, sp.zTo, zh) * smoothstep(sp.yFrom, sp.yTo, yh);
    if (w > 0 && sp.exclude.length) w *= smoothstep(0, sp.excludeFade * hh, excl(x, y, z));
    return w;
  };
  const normalAt = (x, y, z, n) => {
    const w = weight(x, y, z);
    if (w <= 0) return n;
    const g = gradient(proxy, x, y, z, e);
    const v = [n[0] + (g[0] - n[0]) * w, n[1] + (g[1] - n[1]) * w, n[2] + (g[2] - n[2]) * w];
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const apply = (geo) => {
    const p = geo.attributes.position.array, n = geo.attributes.normal.array;
    for (let i = 0; i < p.length; i += 3) {
      const m = normalAt(p[i], p[i + 1], p[i + 2], [n[i], n[i + 1], n[i + 2]]);
      n[i] = m[0];
      n[i + 1] = m[1];
      n[i + 2] = m[2];
    }
    return geo;
  };
  return { normalAt, apply };
}

// ---------- proyeksi patch ----------
// Titik permukaan kepala di (x, y) dunia: susuri dari depan ke belakang (-Z).
function surfacePoint(f, x, y, zStart, minStep) {
  let z = zStart;
  for (let i = 0; i < 400; i++) {
    const d = f(x, y, z);
    if (d < 1e-5) break;
    z -= Math.max(d, minStep);
  }
  let lo = z, hi = z + minStep * 2;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (f(x, y, mid) < 0) lo = mid;
    else hi = mid;
  }
  return new Vector3(x, y, hi);
}

// Satu patch: grid pada bidang wajah, diproyeksikan lalu diangkat sejauh `offset` sepanjang normal.
function patch(f, sk, spec, side, offset, shading, local = null) {
  const { hh } = sk;
  const s = side === 'right' ? -1 : 1;
  const [nu, nv] = spec.segments;
  const [cx, cy] = spec.center;
  const [w, h] = spec.size;
  const tilt = (spec.tilt * Math.PI) / 180 * s;
  const cos = Math.cos(tilt), sin = Math.sin(tilt);
  const zStart = sk.headOrigin.z + hh * 1.2;
  const pos = [], uv = [], nrm = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      let v = j / nv;
      if (local) v = local(u, v);
      const lx = (u - 0.5) * w * s, ly = (v - 0.5) * h;
      const hx = cx * s + lx * cos - ly * sin, hy = cy + lx * sin + ly * cos;
      const p = surfacePoint(f, sk.headOrigin.x + hx * hh, sk.headOrigin.y + hy * hh, zStart, hh * 0.002);
      const g = gradient(f, p.x, p.y, p.z, hh * 0.002);
      pos.push(p.x + g[0] * offset, p.y + g[1] * offset, p.z + g[2] * offset);
      nrm.push(...shading.normalAt(p.x, p.y, p.z, g));
      uv.push(side === 'right' ? 1 - u : u, j / nv);
    }
  }
  const index = [];
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 2, d = a + nu + 1;
      if (side === 'right') index.push(a, c, b, a, d, c);
      else index.push(a, b, c, a, c, d);
    }
  }
  return { pos, uv, nrm, index };
}

function merge(patches) {
  const pos = [], uv = [], nrm = [], index = [];
  for (const p of patches) {
    const base = pos.length / 3;
    pos.push(...p.pos);
    uv.push(...p.uv);
    nrm.push(...p.nrm);
    index.push(...p.index.map((i) => i + base));
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.setIndex(index);
  return geo;
}

// ---------- menggambar di kanvas (koordinat u ke kanan, v ke atas; lebar dalam satuan u) ----------
function painter(width, aspect) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = Math.round(width * aspect);
  const g = c.getContext('2d');
  return { c, g, W: c.width, H: c.height, X: (u) => u * c.width, Y: (v) => (1 - v) * c.height };
}

function texture(P) {
  const t = new CanvasTexture(P.c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const css = (color, alpha = 1) => {
  const c = new Color(color);
  const hex = c.getHexString(SRGBColorSpace);
  if (alpha >= 1) return `#${hex}`;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${alpha})`;
};

// Rangkaian Bezier kubik [p0, c1, c2, p1, c3, c4, p2, ...] -> titik sampel.
function curve(pts, perSeg = 24) {
  const out = [];
  for (let s = 0; s + 3 < pts.length; s += 3) {
    const [p0, p1, p2, p3] = pts.slice(s, s + 4);
    for (let i = s === 0 ? 0 : 1; i <= perSeg; i++) {
      const t = i / perSeg, mt = 1 - t;
      const a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, d = t * t * t;
      out.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
    }
  }
  return out;
}

// Goresan kuas: lebar mengikuti profil sepanjang kurva (meruncing bila profil -> 0).
function brush(P, pts, widths, style, shift = [0, 0]) {
  const prof = profile(widths);
  const px = pts.map(([u, v]) => [P.X(u + shift[0]), P.Y(v + shift[1])]);
  const len = [0];
  for (let i = 1; i < px.length; i++) len.push(len[i - 1] + Math.hypot(px[i][0] - px[i - 1][0], px[i][1] - px[i - 1][1]));
  const total = len[len.length - 1] || 1;
  const left = [], right = [];
  for (let i = 0; i < px.length; i++) {
    const a = px[Math.max(0, i - 1)], b = px[Math.min(px.length - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    const w = (Math.max(0, prof(len[i] / total)) * P.W) / 2;
    left.push([px[i][0] - ty * w, px[i][1] + tx * w]);
    right.push([px[i][0] + ty * w, px[i][1] - tx * w]);
  }
  const g = P.g;
  g.beginPath();
  g.moveTo(left[0][0], left[0][1]);
  for (const p of left.slice(1)) g.lineTo(p[0], p[1]);
  for (const p of right.reverse()) g.lineTo(p[0], p[1]);
  g.closePath();
  g.fillStyle = style;
  g.fill();
}

function polygon(P, pts) {
  const g = P.g;
  g.beginPath();
  pts.forEach(([u, v], i) => (i ? g.lineTo(P.X(u), P.Y(v)) : g.moveTo(P.X(u), P.Y(v))));
  g.closePath();
}

function ellipse(P, [cx, cy], [rx, ry], rot = 0) {
  P.g.beginPath();
  P.g.ellipse(P.X(cx), P.Y(cy), rx * P.W, ry * P.H, (-rot * Math.PI) / 180, 0, Math.PI * 2);
}

// Mata: sklera, iris bergradasi + cincin, pupil, pantulan bawah, bayangan kelopak, kilau,
// garis kelopak atas tebal (kuas), kelopak bawah, lipatan kelopak, bulu mata tambahan.
function drawEye(px, aspect, shape, eyeColor, d) {
  const P = texturePainter(px, aspect);
  const { g } = P;
  const upper = curve(shape.upper);
  const lower = curve(shape.lower);
  const sclera = [...upper.slice(0, Math.round(upper.length * shape.scleraUpperEnd)), ...lower.slice().reverse()];
  polygon(P, sclera);
  g.fillStyle = d.scleraColor;
  g.fill();
  g.save();
  polygon(P, sclera);
  g.clip();
  const base = new Color(eyeColor);
  const ir = shape.iris;
  const top = ir.center[1] + ir.radius[1], bottom = ir.center[1] - ir.radius[1];
  const grad = g.createLinearGradient(0, P.Y(top), 0, P.Y(bottom));
  grad.addColorStop(0, css(base.clone().multiplyScalar(d.irisDark)));
  grad.addColorStop(d.irisMid, css(base));
  grad.addColorStop(1, css(base.clone().lerp(new Color(d.irisLightTo), d.irisLight)));
  ellipse(P, ir.center, ir.radius);
  g.fillStyle = grad;
  g.fill();
  g.lineWidth = d.ringWidth * P.W;
  g.strokeStyle = css(base.clone().multiplyScalar(d.ringDark));
  ellipse(P, ir.center, ir.radius);
  g.stroke();
  g.fillStyle = css(base.clone().multiplyScalar(d.pupilDark));
  ellipse(P, shape.pupil.center, shape.pupil.radius);
  g.fill();
  g.fillStyle = css(base.clone().lerp(new Color(d.irisLightTo), d.reflectLight), d.reflectAlpha);
  ellipse(P, [ir.center[0], bottom + ir.radius[1] * d.reflectAt], [ir.radius[0] * d.reflectSize[0], ir.radius[1] * d.reflectSize[1]]);
  g.fill();
  brush(P, upper, d.lidShadow.width, css(d.lidShadow.color, d.lidShadow.alpha), [0, -d.lidShadow.offset]);
  g.fillStyle = d.highlightColor;
  for (const hl of shape.highlights) {
    ellipse(P, [ir.center[0] + hl.at[0] * ir.radius[0], ir.center[1] + hl.at[1] * ir.radius[1]], hl.radius, hl.rotation ?? 0);
    g.fill();
  }
  g.restore();
  brush(P, upper, shape.upperWidth, d.lashColor);
  brush(P, lower, shape.lowerWidth, d.lashColor);
  if (shape.fold) brush(P, curve(shape.fold), shape.foldWidth, css(d.lashColor, d.foldAlpha));
  for (const l of shape.lashes ?? []) brush(P, curve(l.points), l.width, d.lashColor);
  return texture(P);
}

const texturePainter = (px, aspect) => painter(px, aspect);

function drawStrokes(px, aspect, strokes, color) {
  const P = texturePainter(px, aspect);
  for (const s of strokes) brush(P, curve(s.points), s.width, css(color, s.alpha ?? 1));
  return texture(P);
}

export function buildFace(cfg, sk, headF, design, shading) {
  const fc = cfg.face;
  const build = sk.build;
  const off = fc.surfaceOffset * sk.hh;
  const px = fc.textureSize;
  const aspect = (spec) => spec.size[1] / spec.size[0];
  const eyeShapeName = design.face.eyeShape ?? byBuild(fc.defaults.eyeShape, build);
  const browShapeName = design.face.browShape ?? byBuild(fc.defaults.browShape, build);
  const eyeShape = fc.eyeShapes[eyeShapeName];
  const browShape = fc.browShapes[browShapeName];
  if (!eyeShape) throw new Error(`bentuk mata tidak dikenal: ${eyeShapeName}`);
  if (!browShape) throw new Error(`bentuk alis tidak dikenal: ${browShapeName}`);

  const eyes = ['left', 'right'].map((side) => patch(headF, sk, fc.eye, side, off, shading));
  const eyeGeo = merge(eyes);
  // Morph kedip: tiap mata dipipihkan ke garis tertutup; mata lain tidak bergerak.
  const nPer = eyes[0].pos.length / 3;
  const { squash, closedAt } = fc.blink;
  const closed = ['left', 'right'].map((side) => patch(headF, sk, fc.eye, side, off, shading, (u, v) => closedAt + (v - closedAt) * squash));
  const base = eyeGeo.attributes.position.array;
  const morphs = closed.map((cl, k) => {
    const delta = new Float32Array(base.length);
    for (let i = 0; i < nPer * 3; i++) delta[k * nPer * 3 + i] = cl.pos[i] - base[k * nPer * 3 + i];
    return new BufferAttribute(delta, 3);
  });
  morphs[0].name = 'blinkLeft';
  morphs[1].name = 'blinkRight';
  eyeGeo.morphAttributes.position = morphs;
  eyeGeo.morphTargetsRelative = true;
  const browGeo = merge(['left', 'right'].map((side) => patch(headF, sk, fc.brow, side, off, shading)));
  const mouthGeo = merge([patch(headF, sk, fc.mouth, 'left', off, shading)]);
  const noseGeo = merge([patch(headF, sk, fc.nose, 'left', off, shading)]);
  const mouthColor = byBuild(fc.mouthDraw.color, build);
  return {
    eyes: { geo: eyeGeo, map: drawEye(px, aspect(fc.eye), eyeShape, design.face.eyeColor, fc.eyeDraw), morphs: ['blinkLeft', 'blinkRight'] },
    brows: { geo: browGeo, map: drawStrokes(px, aspect(fc.brow), browShape.strokes, design.face.browColor ?? design.hair.color) },
    mouth: { geo: mouthGeo, map: drawStrokes(px, aspect(fc.mouth), fc.mouthDraw.strokes, mouthColor) },
    nose: { geo: noseGeo, map: drawStrokes(px, aspect(fc.nose), fc.noseDraw.strokes, design.skin ? new Color(design.skin).multiplyScalar(fc.noseDraw.darken) : '#000000') },
  };
}
