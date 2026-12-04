import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

// Sistem karakter runtime: memuat model VRM tokoh dari public/models/ (lihat manifest otomatis),
// memakai placeholder sesuai gender bila tokoh belum punya model, dan memperbarui VRM tiap frame.
export class CharacterSystem {
  constructor(app, cfg) {
    this.app = app;
    this.cfg = cfg;
    this.loader = new GLTFLoader();
    this.loader.register((parser) => new VRMLoaderPlugin(parser));
    this.instances = new Map();
    this.manifest = null;
  }

  #url(rel) {
    return `${import.meta.env.BASE_URL}${rel}`;
  }

  async #loadManifest() {
    if (!this.manifest) {
      const res = await fetch(this.#url(this.cfg.manifest));
      this.manifest = res.ok ? await res.json() : { models: {} };
    }
    return this.manifest;
  }

  // Model milik tokoh bila ada; selain itu placeholder menurut gender (data/config/character.json).
  async resolveModel(characterId) {
    const { models } = await this.#loadManifest();
    if (models[characterId]) return { model: characterId, placeholder: false };
    const gender = this.app.registry.find(characterId)?.item.gender;
    const ph = this.cfg.placeholders[gender];
    if (ph && models[ph]) return { model: ph, placeholder: true };
    return null;
  }

  async spawn(characterId, { parent = this.app.scene, position = null, rotationY = 0 } = {}) {
    const resolved = await this.resolveModel(characterId);
    if (!resolved) return null;
    const entry = this.manifest.models[resolved.model];
    const gltf = await this.loader.loadAsync(this.#url(`${this.cfg.modelDir}${entry.file}`));
    const vrm = gltf.userData.vrm;
    if (!vrm) throw new Error(`file bukan VRM: ${entry.file}`);
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.name = `vrm:${characterId}`;
    vrm.scene.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.frustumCulled = false;
      }
    });
    if (position) vrm.scene.position.copy(position);
    vrm.scene.rotation.y = rotationY;
    parent.add(vrm.scene);
    const instance = { id: characterId, vrm, ...resolved };
    this.instances.set(characterId, instance);
    return instance;
  }

  despawn(characterId) {
    const inst = this.instances.get(characterId);
    if (!inst) return;
    inst.vrm.scene.removeFromParent();
    VRMUtils.deepDispose(inst.vrm.scene);
    this.instances.delete(characterId);
  }

  update(dt) {
    for (const { vrm } of this.instances.values()) vrm.update(dt);
  }
}
