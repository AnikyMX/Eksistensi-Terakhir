import { Mesh, Group, MeshStandardMaterial, CapsuleGeometry, BoxGeometry, PlaneGeometry, GridHelper, Box3, Vector3 } from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { Hud, keyLabel } from '../ui/hud.js';

// Sandbox pengujian Fondasi: lantai, grid, dan stand-in kapsul untuk pemeran sebuah adegan.
// Semua angka dari data/config/dev.json; pemeran & nama dari data episode/karakter.
export class Sandbox {
  constructor(app) {
    this.app = app;
    const reg = app.registry;
    this.cfg = reg.config('dev').sandbox;
    this.cameraCfg = reg.config('camera');
    this.episode = reg.list('episodes')[this.cfg.episodeIndex] ?? null;
    this.sceneData = this.episode?.scenes?.[this.cfg.sceneIndex] ?? null;
    this.root = new Group();
    this.root.name = 'sandbox';
    app.scene.add(this.root);
    this.#buildGround();
    const cast = this.sceneData?.cast ?? [];
    this.standIns = cast.map((id, i) => this.#buildStandIn(reg.get('characters', id), i, cast.length));
    this.subjectIndex = 0;
    this.shotType = this.cameraCfg.defaultShot;
    this.lightIndex = Math.max(0, this.cfg.lightingCycle.indexOf(app.lighting.name));

    if (this.standIns.length) app.lighting.setFocus(new Box3().setFromObject(this.root).getCenter(new Vector3()).setY(0));
    this.hud = new Hud(app.stage.frame);
    this.#bindKeys();
    app.cameraRig.onChange(() => this.#refreshHud());
    this.shoot();
    this.ready = this.#loadModels();
  }

  // Ganti kapsul dengan model VRM (model tokoh atau placeholder menurut gender), lalu bidik ulang.
  async #loadModels() {
    const results = await Promise.all(this.standIns.map(async (group) => {
      const inst = await this.app.characters.spawn(group.name, { parent: group });
      if (!inst) return 'kapsul';
      for (const child of [...group.children]) if (child.isMesh) child.removeFromParent();
      group.userData.model = inst.placeholder ? `${inst.model} (placeholder)` : inst.model;
      return group.userData.model;
    }));
    this.models = results;
    this.shoot();
    this.#refreshHud();
    return results;
  }

  #buildGround() {
    const { ground, grid } = this.cfg;
    const floor = new Mesh(new PlaneGeometry(ground.size, ground.size), new MeshStandardMaterial({ color: ground.color }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = 'lantai';
    const helper = new GridHelper(grid.size, grid.divisions, grid.centerColor, grid.color);
    helper.position.y = 0.001;
    floor.userData.frameIgnore = true;
    helper.userData.frameIgnore = true;
    this.root.add(floor, helper);
  }

  #buildStandIn(character, index, count) {
    const s = this.cfg.standIn;
    const group = new Group();
    group.name = character.id;
    group.userData.label = character.name;
    group.position.x = (index - (count - 1) / 2) * s.spacing;
    const body = new Mesh(
      new CapsuleGeometry(s.radius, s.height - 2 * s.radius, 6, 16),
      new MeshStandardMaterial({ color: s.color }),
    );
    body.position.y = s.height / 2;
    body.castShadow = true;
    const nose = new Mesh(new BoxGeometry(s.noseSize, s.noseSize, s.noseSize), new MeshStandardMaterial({ color: s.noseColor }));
    nose.position.set(0, s.height * this.cameraCfg.eyeHeight, s.radius);
    nose.castShadow = true;
    const el = document.createElement('div');
    el.className = 'stand-in-label';
    el.textContent = character.name;
    const label = new CSS2DObject(el);
    label.position.y = s.height + s.labelOffset;
    group.add(body, nose, label);
    this.root.add(group);
    return group;
  }

  #bindKeys() {
    const { keys } = this.cfg;
    const app = this.app;
    for (const [code, shot] of Object.entries(keys.shots)) {
      app.keys.bind(code, () => {
        this.shotType = shot;
        this.shoot('blend');
      });
    }
    app.keys.bind(keys.subjectPrev, () => this.#cycleSubject(-1));
    app.keys.bind(keys.subjectNext, () => this.#cycleSubject(1));
    app.keys.bind(keys.lightingCycle, () => {
      this.lightIndex = (this.lightIndex + 1) % this.cfg.lightingCycle.length;
      app.lighting.apply(this.cfg.lightingCycle[this.lightIndex], this.cfg.lightingSeconds);
      this.#refreshHud();
    });
    app.keys.bind(keys.moveDemo, () => this.shoot('cut', this.cfg.moveDemo));
    app.keys.bind(keys.toggleHud, () => this.hud.toggle());
  }

  #cycleSubject(step) {
    if (!this.standIns.length) return;
    this.subjectIndex = (this.subjectIndex + step + this.standIns.length) % this.standIns.length;
    this.shoot('blend');
  }

  // Bangun permintaan shot untuk jenis shot aktif.
  request(move) {
    const all = this.standIns;
    const subject = all[this.subjectIndex];
    const other = all[(this.subjectIndex + 1) % all.length];
    const group = this.cfg.groupShots.includes(this.shotType);
    const needsTarget = this.app.cameraRig.usesTarget(this.shotType);
    return {
      type: this.shotType,
      subject: group ? all : subject,
      target: needsTarget && other !== subject ? other : undefined,
      move,
    };
  }

  shoot(transition = 'cut', move) {
    if (!this.standIns.length) return;
    this.app.cameraRig.shot(this.request(move), { transition });
  }

  #refreshHud() {
    const rig = this.app.cameraRig;
    const k = this.cfg.keys;
    const fk = this.cameraCfg.freeCamera.keys;
    const subject = this.standIns[this.subjectIndex];
    this.hud.set('ep', this.episode ? `${this.episode.titleLine} — ${this.sceneData?.id ?? '-'} ${this.sceneData?.title ?? ''}` : 'Belum ada episode');
    this.hud.set(
      'cam',
      rig.mode === 'free'
        ? 'Kamera: BEBAS (kiri/tengah = putar · Shift+tengah/kanan = geser · roda = zoom)'
        : `Kamera: sinematik · shot ${this.shotType} · subjek ${subject?.userData.label ?? '-'}`,
    );
    this.hud.set('light', `Cahaya: ${this.app.lighting.name}`);
    this.hud.set('models', `Model: ${this.standIns.map((g) => `${g.userData.label} = ${g.userData.model ?? 'memuat…'}`).join(' · ')}`);
    this.hud.set('data', `Data: ${this.app.registry.summary()}`);
    this.hud.set(
      'keys',
      [
        `${keyLabel(Object.keys(k.shots))} shot`,
        `${keyLabel(k.subjectPrev)} ${keyLabel(k.subjectNext)} subjek`,
        `${keyLabel(k.moveDemo)} gerak`,
        `${keyLabel(k.lightingCycle)} cahaya`,
        `${keyLabel(fk.toggle)} kamera bebas`,
        `${keyLabel(fk.viewFront)}/${keyLabel(fk.viewRight)}/${keyLabel(fk.viewTop)} tampilan`,
        `${keyLabel(fk.frameAll)} bingkai semua`,
        `${keyLabel(k.toggleHud)} HUD`,
      ].join(' · '),
    );
  }
}
