import { BufferGeometry, BufferAttribute, CanvasTexture, SRGBColorSpace, Vector3, Color } from 'three';
import { gradient } from './sdf.js';

// Fitur wajah anime sebagai "patch" bertekstur kanvas yang diproyeksikan ke permukaan kepala.
// Mata kiri/kanan digabung dalam satu mesh dengan morph blinkLeft/blinkRight.

// Cari titik permukaan kepala di (x, y) dunia dengan menyusur dari depan ke belakang (-Z).
function surfacePoint(f, x, y, zStart, minStep) {
  let z = zStart;
  for (let i = 0; i < 400; i++) {
    const d = f(x, y, z);
    if (d < 1e-5) break;
    z -= Math.max(d, minStep);
  }
  // perhalus: bisection balik ke luar
  let lo = z, hi = z + minStep * 2;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (f(x, y, mid) < 0) lo = mid;
    else hi = mid;
  }
  return new Vector3(x, y, hi);
}

// Satu patch: grid (seg+1)^2 pada bidang wajah, diproyeksikan lalu diangkat sejauh `offset` sepanjang normal.
function patch(f, sk, spec, side, offset, local = null) {
  const { hh } = sk;
  const s = side === 'right' ? -1 : 1;
  const [nu, nv] = spec.segments;
  const [cx, cy] = spec.center;
  const [w, h] = spec.size;
  const tilt = (spec.tilt * Math.PI) / 180 * s;
  const cos = Math.cos(tilt), sin = Math.sin(tilt);
  const zStart = sk.headOrigin.z + hh * 1.2;
  const pos = [], uv = [];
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
  return { pos, uv, index };
}

function merge(patches) {
  const pos = [], uv = [], index = [];
  for (const p of patches) {
    const base = pos.length / 3;
    pos.push(...p.pos);
    uv.push(...p.uv);
    index.push(...p.index.map((i) => i + base));
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function texture(c) {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const css = (hex) => `#${new Color(hex).getHexString(SRGBColorSpace)}`;

// Mata anime: sklera, iris bergradasi, pupil, kilau, bulu mata atas tebal + bawah tipis.
function drawEye(size, eyeColor, d) {
  const c = canvas(size);
  const g = c.getContext('2d');
  const X = (u) => u * size, Y = (v) => (1 - v) * size;
  const outline = () => {
    g.beginPath();
    g.moveTo(X(0.08), Y(0.46));
    g.quadraticCurveTo(X(0.42), Y(1.04), X(0.93), Y(0.62));
    g.quadraticCurveTo(X(0.6), Y(-0.02), X(0.08), Y(0.46));
    g.closePath();
  };
  outline();
  g.fillStyle = d.scleraColor;
  g.fill();
  g.save();
  outline();
  g.clip();
  const [ix, iy] = d.irisCenter;
  const ir = d.irisRadius * size;
  const base = new Color(eyeColor);
  const dark = base.clone().multiplyScalar(d.irisDarken);
  const grad = g.createLinearGradient(0, Y(iy) - ir, 0, Y(iy) + ir);
  grad.addColorStop(0, css(dark));
  grad.addColorStop(1, css(base.clone().lerp(new Color(d.irisLightenTo), d.irisLighten)));
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(X(ix), Y(iy), ir * 0.86, ir, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = css(dark.clone().multiplyScalar(0.5));
  g.beginPath();
  g.ellipse(X(ix), Y(iy), d.pupilRadius * size * 0.86, d.pupilRadius * size, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = d.highlightColor;
  g.beginPath();
  g.ellipse(X(ix - 0.1), Y(iy + 0.14), size * 0.085, size * 0.1, -0.4, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(X(ix + 0.12), Y(iy - 0.15), size * 0.04, 0, Math.PI * 2);
  g.fill();
  g.restore();
  // bulu mata atas (tebal, ujung luar melentik) dan bawah (tipis, separuh luar)
  g.strokeStyle = d.lashColor;
  g.lineCap = 'round';
  g.lineWidth = d.lashWidth * size;
  g.beginPath();
  g.moveTo(X(0.1), Y(0.5));
  g.quadraticCurveTo(X(0.42), Y(1.0), X(0.92), Y(0.64));
  g.lineTo(X(1.0), Y(0.56));
  g.stroke();
  g.lineWidth = d.lowerLash * size;
  g.beginPath();
  g.moveTo(X(0.5), Y(0.12));
  g.quadraticCurveTo(X(0.78), Y(0.2), X(0.9), Y(0.5));
  g.stroke();
  return texture(c);
}

function drawBrow(size, color, d) {
  const c = canvas(size);
  const g = c.getContext('2d');
  const X = (u) => u * size, Y = (v) => (1 - v) * size;
  g.fillStyle = css(new Color(color));
  g.beginPath();
  g.moveTo(X(0.04), Y(0.3));
  g.quadraticCurveTo(X(0.45), Y(0.5 + d.width), X(0.97), Y(0.42));
  g.quadraticCurveTo(X(0.5), Y(0.55), X(0.04), Y(0.3));
  g.fill();
  return texture(c);
}

function drawMouth(size, d) {
  const c = canvas(size);
  const g = c.getContext('2d');
  const X = (u) => u * size, Y = (v) => (1 - v) * size;
  g.strokeStyle = d.color;
  g.lineCap = 'round';
  g.lineWidth = d.width * size;
  g.beginPath();
  g.moveTo(X(0.18), Y(0.55));
  g.quadraticCurveTo(X(0.5), Y(0.5 - d.curve * 2), X(0.82), Y(0.55));
  g.stroke();
  return texture(c);
}

export function buildFace(cfg, sk, headF, design) {
  const fc = cfg.face;
  const off = fc.surfaceOffset * sk.hh;
  const size = fc.textureSize;
  const eyes = ['left', 'right'].map((side) => patch(headF, sk, fc.eye, side, off));
  const eyeGeo = merge(eyes);
  // Morph kedip: tiap mata dipipihkan ke garis tertutup; mata lain tidak bergerak.
  const nPer = eyes[0].pos.length / 3;
  const squash = fc.blink.squash;
  const closedAt = 0.35;
  const closed = ['left', 'right'].map((side) => patch(headF, sk, fc.eye, side, off, (u, v) => closedAt + (v - closedAt) * squash));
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
  const browGeo = merge(['left', 'right'].map((side) => patch(headF, sk, fc.brow, side, off)));
  const mouthGeo = merge([patch(headF, sk, fc.mouth, 'left', off)]);
  return {
    eyes: { geo: eyeGeo, map: drawEye(size, design.face.eyeColor, fc.eyeDraw), morphs: ['blinkLeft', 'blinkRight'] },
    brows: { geo: browGeo, map: drawBrow(size, design.face.browColor ?? design.hair.color, fc.browDraw) },
    mouth: { geo: mouthGeo, map: drawMouth(size, fc.mouthDraw) },
  };
}
