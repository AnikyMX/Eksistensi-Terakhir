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

// Elipsoid sejajar sumbu (pendekatan iq: k0 * (k0 - 1) / k1; tepat untuk bola).
export function ellipsoid({ name, bone, center, radii, dilate = 0 }) {
  const rx = radii.x + dilate, ry = radii.y + dilate, rz = radii.z + dilate;
  const { x: ox, y: oy, z: oz } = center;
  const eval_ = (x, y, z) => {
    const px = x - ox, py = y - oy, pz = z - oz;
    const k0 = Math.sqrt((px / rx) ** 2 + (py / ry) ** 2 + (pz / rz) ** 2);
    const k1 = Math.sqrt((px / (rx * rx)) ** 2 + (py / (ry * ry)) ** 2 + (pz / (rz * rz)) ** 2);
    return k1 < 1e-12 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
  };
  const bounds = new Box3(new Vector3(ox - rx, oy - ry, oz - rz), new Vector3(ox + rx, oy + ry, oz + rz));
  return { name, bone, eval: eval_, bounds, center: center.clone() };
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

// Frustum vertikal berpenampang elips (rok): y0 atas, y1 bawah.
export function frustum({ name, bone, center, y0, y1, r0, r1, depthScale = 1 }) {
  const eval_ = (x, y, z) => {
    const dx = x - center.x, dz = (z - center.z) / depthScale;
    const t = Math.min(1, Math.max(0, (y0 - y) / (y0 - y1)));
    const radial = Math.sqrt(dx * dx + dz * dz) - (r0 + (r1 - r0) * t);
    return Math.max(radial * Math.min(1, depthScale), y - y0, y1 - y);
  };
  const r = Math.max(r0, r1);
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
