import { HemisphereLight, DirectionalLight, PointLight, SpotLight, Color, Fog, FogExp2, Vector3, MathUtils } from 'three';
import { getEasing } from './easing.js';

const RIGS = ['key', 'fill', 'rim'];

// Arah dari titik fokus ke sumber cahaya (azimuth dari +Z dunia, elevation di atas horizon; derajat).
function direction(azimuth, elevation) {
  const a = MathUtils.degToRad(azimuth);
  const e = MathUtils.degToRad(elevation);
  return new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
}

// Rig cahaya generik: hemisphere + key/fill/rim directional + kabut + latar + lampu praktis.
// Preset diambil dari data/config/lighting.json (atau objek inline, boleh mewarisi lewat "base").
// Perpindahan preset bisa langsung atau bertransisi halus.
export class LightingRig {
  constructor(app, cfg) {
    this.app = app;
    this.cfg = cfg;
    this.focus = new Vector3();
    this.background = new Color();
    this.hemi = new HemisphereLight();
    app.scene.add(this.hemi);
    this.lights = {};
    for (const name of RIGS) {
      const light = new DirectionalLight();
      app.scene.add(light, light.target);
      this.lights[name] = light;
    }
    const s = cfg.shadow;
    for (const light of Object.values(this.lights)) {
      light.shadow.mapSize.set(s.mapSize, s.mapSize);
      light.shadow.bias = s.bias;
      light.shadow.normalBias = s.normalBias;
      const cam = light.shadow.camera;
      Object.assign(cam, { left: -s.area, right: s.area, top: s.area, bottom: -s.area, near: s.near, far: s.far });
      cam.updateProjectionMatrix();
    }
    this.practicals = new Map();
    this.state = null;
    this.tween = null;
    this.name = null;
    this.apply(cfg.default);
  }

  // Gabungkan preset dengan pewarisan "base" (bertingkat), lalu ubah menjadi state siap-pakai.
  #raw(preset) {
    const def = typeof preset === 'string' ? this.cfg.presets[preset] : preset;
    if (!def) throw new Error(`preset cahaya tidak dikenal: ${preset}`);
    if (!def.base) return def;
    const base = this.#raw(def.base);
    const merged = { ...base, ...def };
    for (const key of ['hemisphere', 'fog', ...RIGS]) {
      if (base[key] && def[key]) merged[key] = { ...base[key], ...def[key] };
    }
    return merged;
  }

  resolve(preset) {
    const d = this.#raw(preset);
    const state = {
      background: new Color(d.background),
      hemisphere: { sky: new Color(d.hemisphere.sky), ground: new Color(d.hemisphere.ground), intensity: d.hemisphere.intensity },
      fog: d.fog ? { type: d.fog.type, color: new Color(d.fog.color), density: d.fog.density ?? 0, near: d.fog.near ?? 1, far: d.fog.far ?? 1000 } : null,
      practicals: (d.practicals ?? []).map((p) => ({
        ...p,
        color: new Color(p.color),
        position: new Vector3(...p.position),
        target: p.target ? new Vector3(...p.target) : null,
      })),
    };
    for (const name of RIGS) {
      const r = d[name] ?? { color: '#000000', intensity: 0, azimuth: 0, elevation: 90 };
      state[name] = { color: new Color(r.color), intensity: r.intensity, dir: direction(r.azimuth, r.elevation), castShadow: !!r.castShadow };
    }
    return state;
  }

  apply(preset, seconds = 0, easingName = 'inOutSine') {
    const target = this.resolve(preset);
    this.name = typeof preset === 'string' ? preset : (preset.name ?? preset.base ?? 'inline');
    if (!this.state || !seconds) {
      this.state = target;
      this.tween = null;
      this.#write(target);
    } else {
      this.tween = { from: this.state, to: target, t: 0, seconds, ease: getEasing(easingName) };
    }
  }

  // Pusat cakupan cahaya dan bayangan (mis. pusat adegan).
  setFocus(point) {
    this.focus.copy(point);
    this.#write(this.state);
  }

  update(dt) {
    if (!this.tween) return;
    const tw = this.tween;
    tw.t += dt;
    const k = tw.ease(Math.min(tw.t / tw.seconds, 1));
    this.state = blend(tw.from, tw.to, k);
    this.#write(this.state);
    if (tw.t >= tw.seconds) {
      this.state = tw.to;
      this.tween = null;
      this.#write(this.state);
    }
  }

  #write(s) {
    const scene = this.app.scene;
    this.background.copy(s.background);
    scene.background = this.background;
    this.hemi.color.copy(s.hemisphere.sky);
    this.hemi.groundColor.copy(s.hemisphere.ground);
    this.hemi.intensity = s.hemisphere.intensity;
    for (const name of RIGS) {
      const light = this.lights[name];
      light.color.copy(s[name].color);
      light.intensity = s[name].intensity;
      light.castShadow = s[name].castShadow;
      light.position.copy(this.focus).addScaledVector(s[name].dir, this.cfg.shadow.distance);
      light.target.position.copy(this.focus);
    }
    this.#writeFog(s.fog);
    this.#writePracticals(s.practicals);
  }

  #writeFog(fog) {
    const scene = this.app.scene;
    if (!fog) {
      scene.fog = null;
      return;
    }
    const Type = fog.type === 'exp2' ? FogExp2 : fog.type === 'linear' ? Fog : null;
    if (!Type) throw new Error(`jenis kabut tidak dikenal: ${fog.type}`);
    if (scene.fog?.constructor !== Type) scene.fog = new Type(fog.color.clone());
    scene.fog.color.copy(fog.color);
    if (Type === FogExp2) scene.fog.density = fog.density;
    else {
      scene.fog.near = fog.near;
      scene.fog.far = fog.far;
    }
  }

  #writePracticals(list) {
    const seen = new Set();
    for (const p of list) {
      seen.add(p.id);
      let light = this.practicals.get(p.id);
      const Type = p.type === 'spot' ? SpotLight : p.type === 'point' ? PointLight : null;
      if (!Type) throw new Error(`jenis lampu praktis tidak dikenal: ${p.type}`);
      if (!light || light.constructor !== Type) {
        if (light) this.#removePractical(p.id);
        light = new Type();
        this.app.scene.add(light);
        if (light.target) this.app.scene.add(light.target);
        this.practicals.set(p.id, light);
      }
      light.color.copy(p.color);
      light.intensity = p.intensity;
      light.castShadow = !!p.castShadow;
      light.position.copy(p.position);
      // Atribut yang tidak diisi di preset memakai default three.js.
      if (p.distance !== undefined) light.distance = p.distance;
      if (p.decay !== undefined) light.decay = p.decay;
      if (Type === SpotLight) {
        if (p.angle !== undefined) light.angle = MathUtils.degToRad(p.angle);
        if (p.penumbra !== undefined) light.penumbra = p.penumbra;
        if (p.target) light.target.position.copy(p.target);
      }
    }
    for (const id of [...this.practicals.keys()]) if (!seen.has(id)) this.#removePractical(id);
  }

  #removePractical(id) {
    const light = this.practicals.get(id);
    light.removeFromParent();
    light.target?.removeFromParent();
    light.dispose();
    this.practicals.delete(id);
  }
}

function lerpColor(a, b, k) {
  return new Color().lerpColors(a, b, k);
}

// Campuran dua state cahaya; lampu yang hanya ada di satu sisi memudar dari/ke intensitas 0.
function blend(a, b, k) {
  const out = {
    background: lerpColor(a.background, b.background, k),
    hemisphere: {
      sky: lerpColor(a.hemisphere.sky, b.hemisphere.sky, k),
      ground: lerpColor(a.hemisphere.ground, b.hemisphere.ground, k),
      intensity: MathUtils.lerp(a.hemisphere.intensity, b.hemisphere.intensity, k),
    },
  };
  for (const name of RIGS) {
    out[name] = {
      color: lerpColor(a[name].color, b[name].color, k),
      intensity: MathUtils.lerp(a[name].intensity, b[name].intensity, k),
      dir: new Vector3().lerpVectors(a[name].dir, b[name].dir, k).normalize(),
      castShadow: k < 0.5 ? a[name].castShadow : b[name].castShadow,
    };
  }
  const fa = a.fog ?? (b.fog && { ...b.fog, density: 0, near: b.fog.far, far: b.fog.far * 2 });
  const fb = b.fog ?? (a.fog && { ...a.fog, density: 0, near: a.fog.far, far: a.fog.far * 2 });
  out.fog = fa && fb
    ? {
        type: (k < 0.5 ? a.fog ?? fb : b.fog ?? fa).type,
        color: lerpColor(fa.color, fb.color, k),
        density: MathUtils.lerp(fa.density, fb.density, k),
        near: MathUtils.lerp(fa.near, fb.near, k),
        far: MathUtils.lerp(fa.far, fb.far, k),
      }
    : null;
  const ids = new Set([...a.practicals.map((p) => p.id), ...b.practicals.map((p) => p.id)]);
  out.practicals = [...ids].map((id) => {
    const pa = a.practicals.find((p) => p.id === id);
    const pb = b.practicals.find((p) => p.id === id);
    const ref = pb ?? pa;
    return {
      ...ref,
      color: pa && pb ? lerpColor(pa.color, pb.color, k) : ref.color,
      position: pa && pb ? new Vector3().lerpVectors(pa.position, pb.position, k) : ref.position,
      intensity: MathUtils.lerp(pa?.intensity ?? 0, pb?.intensity ?? 0, k),
    };
  });
  return out;
}
