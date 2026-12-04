import { PerspectiveCamera, Vector3, Box3, Sphere, MathUtils } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { threeEnum } from './three-const.js';
import { getEasing } from './easing.js';

const UP = new Vector3(0, 1, 0);

// Rig kamera generik.
//  - Kamera sinematik: shot dari preset (data/config/camera.json) dihitung dari framing subjek,
//    dengan transisi cut/blend dan gerak (push, truck, crane, orbit).
//  - Kamera bebas ala Blender: OrbitControls + tampilan depan/samping/atas + bingkai semua.
export class CameraRig {
  constructor(app, cfg) {
    this.app = app;
    this.cfg = cfg;
    this.aspect = 16 / 9;
    this.shotCamera = this.#makeCamera(cfg.shots[cfg.defaultShot].focalLength);
    this.freeCamera = this.#makeCamera(cfg.freeCamera.focalLength);
    this.mode = 'shot';
    this.state = { position: new Vector3(0, 1.6, 6), lookAt: new Vector3(0, 1.2, 0), focalLength: cfg.shots[cfg.defaultShot].focalLength };
    this.base = cloneState(this.state);
    this.transition = null;
    this.move = null;
    this.current = null;
    this.listeners = new Set();

    const fc = cfg.freeCamera;
    this.controls = new OrbitControls(this.freeCamera, app.renderer.domElement);
    this.controls.enabled = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = fc.dampingFactor;
    this.controls.mouseButtons = Object.fromEntries(
      Object.entries(fc.mouseButtons).map(([button, action]) => [button, threeEnum('MOUSE', action)]),
    );
    app.keys.bind(fc.keys.toggle, () => this.toggleFree());
    app.keys.bind(fc.keys.viewFront, () => this.freeView(new Vector3(0, 0, 1)));
    app.keys.bind(fc.keys.viewRight, () => this.freeView(new Vector3(1, 0, 0)));
    app.keys.bind(fc.keys.viewTop, () => this.freeView(new Vector3(0, 1, 0)));
    app.keys.bind(fc.keys.frameAll, () => this.frameAll());
    this.#write(this.state);
  }

  get activeCamera() {
    return this.mode === 'free' ? this.freeCamera : this.shotCamera;
  }

  onChange(fn) {
    this.listeners.add(fn);
    fn(this);
  }

  #emit() {
    for (const fn of this.listeners) fn(this);
  }

  #makeCamera(focalLength) {
    const cam = new PerspectiveCamera(50, this.aspect, this.cfg.near, this.cfg.far);
    cam.filmGauge = this.cfg.filmGauge;
    cam.setFocalLength(focalLength);
    return cam;
  }

  setAspect(aspect) {
    this.aspect = aspect;
    for (const cam of [this.shotCamera, this.freeCamera]) {
      const focal = cam.getFocalLength();
      cam.aspect = aspect;
      cam.setFocalLength(focal);
    }
  }

  // Sudut pandang vertikal (radian) untuk panjang fokus tertentu, memakai film camera three.js sendiri.
  #vfov(focalLength) {
    return 2 * Math.atan((0.5 * this.shotCamera.getFilmHeight()) / focalLength);
  }

  // Ukur subjek (Object3D atau array): kotak batas, tinggi, dan arah hadap rata-rata (sumbu +Z lokal).
  #measure(subject) {
    const objects = [].concat(subject);
    if (!objects.length) throw new Error('shot tanpa subjek');
    const box = new Box3();
    const facing = new Vector3();
    const tmp = new Vector3();
    for (const obj of objects) {
      // updateMatrixWorld (bukan updateWorldMatrix) agar SkinnedMesh ikut menyegarkan bindMatrixInverse.
      // Kotak batas SkinnedMesh disimpan sekali; bila dihitung sebelum frame pertama (model baru dimuat
      // dan baru dipasang ke induknya) hasilnya salah tempat. Hitung ulang dari pose kini.
      obj.updateWorldMatrix(true, false);
      obj.updateMatrixWorld(true);
      obj.traverse((o) => {
        if (!o.isSkinnedMesh) return;
        o.skeleton.update();
        o.computeBoundingBox();
      });
      box.union(new Box3().setFromObject(obj));
      facing.add(obj.getWorldDirection(tmp));
    }
    facing.y = 0;
    if (facing.lengthSq() < 1e-8) facing.set(0, 0, 1);
    facing.normalize();
    const size = box.getSize(new Vector3());
    return { box, size, center: box.getCenter(new Vector3()), base: box.min.y, height: size.y, facing };
  }

  #eye(m, ratio) {
    return new Vector3(m.center.x, m.base + m.height * ratio, m.center.z);
  }

  // Hitung posisi kamera, titik pandang, dan panjang fokus dari permintaan shot.
  // req: { type, subject, target?, focalLength?, azimuth?, elevation?, shoulder?: 'left'|'right', move? }
  solve(req) {
    const preset = this.cfg.shots[req.type];
    if (!preset) throw new Error(`jenis shot tidak dikenal: ${req.type}`);
    const focalLength = req.focalLength ?? preset.focalLength;
    if (preset.solver === 'over_shoulder') return this.#solveOverShoulder(req, preset, focalLength);
    if (preset.solver === 'pov') return this.#solvePov(req, preset, focalLength);
    if (preset.solver !== 'framing') throw new Error(`solver shot tidak dikenal: ${preset.solver}`);

    const m = this.#measure(req.subject);
    const [bottom, top] = preset.span;
    const yBottom = m.base + m.height * bottom;
    const yTop = m.base + m.height * top;
    const tanHalf = Math.tan(this.#vfov(focalLength) / 2);
    const width = Math.hypot(m.size.x, m.size.z);
    const distance = Math.max(
      (yTop - yBottom) / (2 * tanHalf * preset.fill),
      preset.fitWidth ? width / (2 * tanHalf * this.aspect * preset.fill) : 0,
    );
    const frameHeight = 2 * distance * tanHalf;
    const lookAt = new Vector3(m.center.x, yTop + (preset.headroom - 0.5) * frameHeight, m.center.z);
    const az = MathUtils.degToRad(req.azimuth ?? preset.azimuth);
    const el = MathUtils.degToRad(req.elevation ?? preset.elevation);
    const dir = m.facing.clone().applyAxisAngle(UP, az).multiplyScalar(Math.cos(el));
    dir.y = Math.sin(el);
    return { position: lookAt.clone().addScaledVector(dir, distance), lookAt, focalLength };
  }

  // Apakah jenis shot memakai target (subjek kedua): over_shoulder wajib, pov opsional.
  usesTarget(type) {
    const solver = this.cfg.shots[type]?.solver;
    return solver === 'over_shoulder' || solver === 'pov';
  }

  #solveOverShoulder(req, preset, focalLength) {
    if (!req.target) throw new Error(`shot ${req.type} butuh target`);
    const a = this.#measure(req.subject);
    const b = this.#measure(req.target);
    const eyeA = this.#eye(a, this.cfg.eyeHeight);
    const lookAt = this.#eye(b, preset.lookAt);
    const forward = lookAt.clone().sub(eyeA).setY(0);
    if (forward.lengthSq() < 1e-8) forward.copy(a.facing);
    forward.normalize();
    const right = new Vector3().crossVectors(forward, UP).normalize();
    const side = (req.shoulder ?? preset.shoulder) === 'left' ? -1 : 1;
    const position = eyeA.addScaledVector(forward, -preset.behind).addScaledVector(right, side * preset.side).addScaledVector(UP, preset.up);
    return { position, lookAt, focalLength };
  }

  #solvePov(req, preset, focalLength) {
    const a = this.#measure(req.subject);
    const depth = Math.max(a.size.x, a.size.z) / 2;
    const position = this.#eye(a, this.cfg.eyeHeight).addScaledVector(a.facing, depth + preset.forward);
    const lookAt = req.target
      ? this.#eye(this.#measure(req.target), this.cfg.eyeHeight)
      : position.clone().addScaledVector(a.facing, preset.lookDistance);
    return { position, lookAt, focalLength };
  }

  // Ambil shot. options: { transition: 'cut'|'blend', seconds?, easing? }
  shot(req, { transition = 'cut', seconds, easing } = {}) {
    this.base = this.solve(req);
    this.current = req;
    this.move = req.move ? { ...req.move, t: 0, ease: getEasing(req.move.easing ?? 'linear') } : null;
    if (transition === 'blend') {
      this.transition = {
        from: cloneState(this.state),
        t: 0,
        seconds: seconds ?? this.cfg.blend.seconds,
        ease: getEasing(easing ?? this.cfg.blend.easing),
      };
    } else {
      this.transition = null;
    }
    this.update(0);
    this.#emit();
  }

  #applyMove(state) {
    const mv = this.move;
    if (!mv) return state;
    const k = mv.ease(mv.seconds > 0 ? mv.t / mv.seconds : 1) * mv.amount;
    const out = cloneState(state);
    const view = out.lookAt.clone().sub(out.position).normalize();
    const right = new Vector3().crossVectors(view, UP).normalize();
    if (mv.type === 'push') out.position.addScaledVector(view, k);
    else if (mv.type === 'truck') {
      out.position.addScaledVector(right, k);
      out.lookAt.addScaledVector(right, k);
    } else if (mv.type === 'crane') {
      out.position.addScaledVector(UP, k);
      out.lookAt.addScaledVector(UP, k);
    } else if (mv.type === 'orbit') {
      const offset = out.position.clone().sub(out.lookAt).applyAxisAngle(UP, MathUtils.degToRad(k));
      out.position.copy(out.lookAt).add(offset);
    } else throw new Error(`gerak kamera tidak dikenal: ${mv.type}`);
    return out;
  }

  update(dt) {
    if (this.move) this.move.t = Math.min(this.move.t + dt, this.move.seconds);
    let state = this.#applyMove(this.base);
    if (this.transition) {
      const tr = this.transition;
      tr.t += dt;
      const k = tr.ease(Math.min(tr.t / tr.seconds, 1));
      state = lerpState(tr.from, state, k);
      if (tr.t >= tr.seconds) this.transition = null;
    }
    this.state = state;
    this.#write(state);
    if (this.mode === 'free') this.controls.update(dt);
  }

  #write(state) {
    const cam = this.shotCamera;
    cam.position.copy(state.position);
    cam.lookAt(state.lookAt);
    if (Math.abs(cam.getFocalLength() - state.focalLength) > 1e-4) cam.setFocalLength(state.focalLength);
  }

  // ---- kamera bebas ----
  toggleFree(on = this.mode !== 'free') {
    if (on && this.mode !== 'free') {
      this.freeCamera.position.copy(this.shotCamera.position);
      this.freeCamera.quaternion.copy(this.shotCamera.quaternion);
      this.controls.target.copy(this.state.lookAt);
      this.controls.enabled = true;
      this.mode = 'free';
      this.controls.update();
    } else if (!on && this.mode === 'free') {
      this.controls.enabled = false;
      this.mode = 'shot';
    }
    this.#emit();
  }

  freeView(axis) {
    this.toggleFree(true);
    const distance = this.freeCamera.position.distanceTo(this.controls.target);
    const dir = axis.clone().add(new Vector3(0, 0, 1e-3)).normalize();
    this.freeCamera.position.copy(this.controls.target).addScaledVector(dir, distance);
    this.controls.update();
  }

  // Bingkai semua objek adegan; objek ber-userData.frameIgnore (mis. lantai, grid) dilewati beserta anak-anaknya.
  frameAll() {
    this.toggleFree(true);
    const box = new Box3();
    const visit = (obj) => {
      if (obj.userData.frameIgnore || !obj.visible) return;
      if (obj.geometry) {
        if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
        box.union(obj.geometry.boundingBox.clone().applyMatrix4(obj.matrixWorld));
      }
      for (const child of obj.children) visit(child);
    };
    this.app.scene.updateMatrixWorld();
    visit(this.app.scene);
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new Sphere());
    const halfV = this.#vfov(this.freeCamera.getFocalLength()) / 2;
    const halfFov = Math.min(halfV, Math.atan(Math.tan(halfV) * this.aspect));
    const distance = sphere.radius / Math.sin(halfFov);
    const dir = this.freeCamera.position.clone().sub(this.controls.target).normalize();
    this.controls.target.copy(sphere.center);
    this.freeCamera.position.copy(sphere.center).addScaledVector(dir, distance);
    this.controls.update();
  }
}

function cloneState(s) {
  return { position: s.position.clone(), lookAt: s.lookAt.clone(), focalLength: s.focalLength };
}

function lerpState(a, b, k) {
  return {
    position: new Vector3().lerpVectors(a.position, b.position, k),
    lookAt: new Vector3().lerpVectors(a.lookAt, b.lookAt, k),
    focalLength: MathUtils.lerp(a.focalLength, b.focalLength, k),
  };
}
