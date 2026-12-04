import { Vector3, Box3, Quaternion } from 'three';

// Signed distance function (SDF) primitif dalam koordinat dunia (meter).
// Setiap primitif: { name, bone, eval(x, y, z) -> jarak, bounds: Box3 }.

export function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

// Kapsul meruncing: jarak ke ruas a-b dikurangi jari-jari yang diinterpolasi linear.
// Opsi `cut` (0..1) memotong kapsul secara datar pada titik lerp(a, b, cut).
export function capsule({ name, bone, a, b, ra, rb = ra, cut = null, dilate = 0 }) {
  const ax = a.x, ay = a.y, az = a.z;
  const bx = b.x - ax, by = b.y - ay, bz = b.z - az;
  const len2 = bx * bx + by * by + bz * bz || 1e-12;
  const len = Math.sqrt(len2);
  const r1 = ra + dilate, r2 = rb + dilate;
  const cx = ax + bx * (cut ?? 1), cy = ay + by * (cut ?? 1), cz = az + bz * (cut ?? 1);
  const eval_ = (x, y, z) => {
    const px = x - ax, py = y - ay, pz = z - az;
    const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / len2));
    const dx = px - bx * t, dy = py - by * t, dz = pz - bz * t;
    let d = Math.sqrt(dx * dx + dy * dy + dz * dz) - (r1 + (r2 - r1) * t);
    if (cut !== null) d = Math.max(d, ((x - cx) * bx + (y - cy) * by + (z - cz) * bz) / len);
    return d;
  };
  const r = Math.max(r1, r2);
  const bounds = new Box3().setFromPoints([a, b]).expandByScalar(r);
  return { name, bone, eval: eval_, bounds, a: a.clone(), b: b.clone() };
}

// Elipsoid (pendekatan iq: k0 * (k0 - 1) / k1; tepat untuk bola). `rotation` (Quaternion) opsional.
export function ellipsoid({ name, bone, center, radii, dilate = 0, rotation = null }) {
  const rx = radii.x + dilate, ry = radii.y + dilate, rz = radii.z + dilate;
  const { x: ox, y: oy, z: oz } = center;
  const inv = rotation ? rotation.clone().invert() : null;
  const v = new Vector3();
  const eval_ = (x, y, z) => {
    let px = x - ox, py = y - oy, pz = z - oz;
    if (inv) {
      v.set(px, py, pz).applyQuaternion(inv);
      px = v.x; py = v.y; pz = v.z;
    }
    const k0 = Math.sqrt((px / rx) ** 2 + (py / ry) ** 2 + (pz / rz) ** 2);
    const k1 = Math.sqrt((px / (rx * rx)) ** 2 + (py / (ry * ry)) ** 2 + (pz / (rz * rz)) ** 2);
    return k1 < 1e-12 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
  };
  const r = rotation ? Math.max(rx, ry, rz) : 0;
  const half = rotation ? new Vector3(r, r, r) : new Vector3(rx, ry, rz);
  const bounds = new Box3(center.clone().sub(half), center.clone().add(half));
  return { name, bone, eval: eval_, bounds, center: center.clone(), radii: new Vector3(rx, ry, rz), rotation };
}

// Profil sepanjang t (0..1) dari sampel berjarak sama: spline Catmull-Rom, ditabelkan agar cepat.
export function profile(samples, n = 96) {
  if (samples === null || samples === undefined) return () => 0;
  if (typeof samples === 'number') return () => samples;
  const m = samples.length;
  if (m === 1) return () => samples[0];
  const cr = (t) => {
    const x = t * (m - 1);
    const i = Math.min(m - 2, Math.floor(x));
    const f = x - i;
    const p0 = samples[Math.max(i - 1, 0)], p1 = samples[i], p2 = samples[i + 1], p3 = samples[Math.min(i + 2, m - 1)];
    return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
  };
  const table = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) table[i] = cr(i / n);
  return (t) => {
    const x = Math.min(1, Math.max(0, t)) * n;
    const i = Math.min(n - 1, Math.floor(x));
    return table[i] + (table[i + 1] - table[i]) * (x - i);
  };
}

// Anggota badan berprofil: poros a->b; jari-jari, rasio penampang (arah depan/samping) dan
// geseran pusat mengikuti profil sepanjang poros. Penampang elips: rv = r*aspect (arah `front`),
// rw = r (arah samping). Ujung berupa tutup elipsoid dengan panjang caps[i] * min(rv, rw).
// `cut` (0..1) memotong datar; `cutBand` menebalkan tepi potongan (keliman/manset).
// `dilate` boleh angka atau profil (longgar/ketat pakaian per bagian). `range` [t0, t1] membatasi
// ke satu ruas (dipakai untuk bobot skin per tulang).
export function limb({ name, bone, a, b, radius, aspect = 1, shiftFront = 0, shiftSide = 0, front = null, caps = [1, 1], cut = null, cutBand = null, dilate = 0, range = [0, 1] }) {
  const axis = b.clone().sub(a);
  const L = axis.length() || 1e-9;
  const u = axis.clone().divideScalar(L);
  const ref = front ? front.clone() : new Vector3(0, 0, 1);
  let fv = ref.addScaledVector(u, -ref.dot(u));
  if (fv.lengthSq() < 1e-8) fv = new Vector3(0, 1, 0).addScaledVector(u, -u.y);
  fv.normalize();
  const sw = new Vector3().crossVectors(u, fv);
  const R = profile(radius), A = profile(aspect), SF = profile(shiftFront), SS = profile(shiftSide), D = profile(dilate);
  const ax = a.x, ay = a.y, az = a.z;
  const cutL = cut === null ? null : cut * L;
  const bw = cutBand ? cutBand.width : 0, bt = cutBand ? cutBand.thickness : 0;
  const [t0, t1] = range;
  const capA = t0 > 0 ? 1 : caps[0], capB = t1 < 1 ? 1 : caps[1];
  const eval_ = (x, y, z) => {
    const px = x - ax, py = y - ay, pz = z - az;
    const along = px * u.x + py * u.y + pz * u.z;
    const t = Math.min(t1, Math.max(t0, along / L));
    const r = R(t);
    const dil = D(t);
    const band = cutL !== null && bt ? bt * smoothstep(cutL - bw * 1.3, cutL - bw * 0.7, along) : 0;
    const rv = r * A(t) + dil + band, rw = r + dil + band;
    const lv = px * fv.x + py * fv.y + pz * fv.z - SF(t);
    const lw = px * sw.x + py * sw.y + pz * sw.z - SS(t);
    const le = along - t * L;
    const re = Math.max(1e-6, Math.min(rv, rw) * (le < 0 ? capA : capB));
    const k0 = Math.sqrt((lv / rv) ** 2 + (lw / rw) ** 2 + (le / re) ** 2);
    const k1 = Math.sqrt((lv / (rv * rv)) ** 2 + (lw / (rw * rw)) ** 2 + (le / (re * re)) ** 2);
    let d = k1 < 1e-12 ? -Math.min(rv, rw) : (k0 * (k0 - 1)) / k1;
    if (cutL !== null) d = Math.max(d, along - cutL);
    return d;
  };
  let maxR = 0, maxS = 0;
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    maxR = Math.max(maxR, R(t) * Math.max(A(t), 1) + D(t) + bt);
    maxS = Math.max(maxS, Math.abs(SF(t)) + Math.abs(SS(t)));
  }
  const bounds = new Box3().setFromPoints([a, b]).expandByScalar(maxR + maxS);
  return { name, bone, eval: eval_, bounds, a: a.clone(), b: b.clone(), radiusAt: (t) => R(t) + D(t), axis: u, front: fv, length: L };
}

export function smoothstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

// Torus dengan rotasi (kerah).
export function torus({ name, bone, center, major, minor, rotation = new Quaternion() }) {
  const inv = rotation.clone().invert();
  const v = new Vector3();
  const eval_ = (x, y, z) => {
    v.set(x - center.x, y - center.y, z - center.z).applyQuaternion(inv);
    const q = Math.sqrt(v.x * v.x + v.z * v.z) - major;
    return Math.sqrt(q * q + v.y * v.y) - minor;
  };
  const r = major + minor;
  const bounds = new Box3().setFromCenterAndSize(center, new Vector3(2 * r, 2 * r, 2 * r));
  return { name, bone, eval: eval_, bounds };
}

// Frustum vertikal berpenampang elips (rok): y0 atas, y1 bawah. `folds` = gelombang lipatan kain
// {count, depth, power}: amplitudo membesar ke arah keliman (t^power).
export function frustum({ name, bone, center, y0, y1, r0, r1, depthScale = 1, folds = null }) {
  const n = folds ? folds.count : 0, amp = folds ? folds.depth : 0, pw = folds ? folds.power ?? 1 : 1;
  const eval_ = (x, y, z) => {
    const dx = x - center.x, dz = (z - center.z) / depthScale;
    const t = Math.min(1, Math.max(0, (y0 - y) / (y0 - y1)));
    const wave = n ? amp * Math.pow(t, pw) * Math.sin(n * Math.atan2(dx, dz)) : 0;
    const radial = Math.sqrt(dx * dx + dz * dz) - (r0 + (r1 - r0) * t + wave);
    return Math.max(radial * Math.min(1, depthScale), y - y0, y1 - y);
  };
  const r = Math.max(r0, r1) + amp;
  const bounds = new Box3(new Vector3(center.x - r, y1, center.z - r * depthScale), new Vector3(center.x + r, y0, center.z + r * depthScale));
  return { name, bone, eval: eval_, bounds };
}

// Gabungan halus dari daftar primitif. `k` dapat ditimpa per-primitif (prim.k).
export function unionOf(prims, k) {
  const n = prims.length;
  return (x, y, z) => {
    let d = Infinity;
    for (let i = 0; i < n; i++) d = smin(d, prims[i].eval(x, y, z), prims[i].k ?? k);
    return d;
  };
}

export function boundsOf(prims) {
  const box = new Box3();
  for (const p of prims) box.union(p.bounds);
  return box;
}

export function gradient(f, x, y, z, e) {
  const gx = f(x + e, y, z) - f(x - e, y, z);
  const gy = f(x, y + e, z) - f(x, y - e, z);
  const gz = f(x, y, z + e) - f(x, y, z - e);
  const l = Math.hypot(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}

// Kotak membulat sejajar sumbu: setengah-ukuran `half`, jari-jari tepi `round`.
export function roundedBox({ name, bone, center, half, round }) {
  const bx = half.x - round, by = half.y - round, bz = half.z - round;
  const eval_ = (x, y, z) => {
    const qx = Math.abs(x - center.x) - bx, qy = Math.abs(y - center.y) - by, qz = Math.abs(z - center.z) - bz;
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0));
    return outside + Math.min(Math.max(qx, qy, qz), 0) - round;
  };
  const bounds = new Box3().setFromCenterAndSize(center, half.clone().multiplyScalar(2));
  return { name, bone, eval: eval_, bounds };
}
