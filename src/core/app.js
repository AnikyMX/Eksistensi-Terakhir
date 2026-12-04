import { WebGLRenderer, Scene, Timer, Color } from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { Stage } from './stage.js';
import { KeyBindings } from './input.js';
import { threeConst } from './three-const.js';
import { CameraRig } from './camera.js';
import { LightingRig } from './lighting.js';
import { CharacterSystem } from './characters.js';

// Inti aplikasi: renderer, scene, loop waktu, dan daftar sistem generik (update(dt, t)).
export class App {
  constructor(container, registry) {
    this.registry = registry;
    const rc = registry.config('render');
    this.stage = new Stage(container, rc);

    this.renderer = new WebGLRenderer({ antialias: rc.antialias });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, rc.pixelRatioMax));
    this.renderer.outputColorSpace = threeConst(rc.outputColorSpace, 'ColorSpace');
    this.renderer.toneMapping = threeConst(rc.toneMapping, 'ToneMapping');
    this.renderer.toneMappingExposure = rc.exposure;
    this.renderer.shadowMap.enabled = rc.shadows.enabled;
    this.renderer.shadowMap.type = threeConst(rc.shadows.type, 'ShadowMap');
    this.renderer.setClearColor(new Color(rc.clearColor));
    this.stage.frame.appendChild(this.renderer.domElement);

    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = 'stage-labels';
    this.stage.frame.appendChild(this.labels.domElement);

    this.scene = new Scene();
    this.timer = new Timer();
    this.timer.connect(document);
    this.keys = new KeyBindings();
    this.systems = [];
    this.frameCount = 0;

    this.cameraRig = this.addSystem(new CameraRig(this, registry.config('camera')));
    this.lighting = this.addSystem(new LightingRig(this, registry.config('lighting')));
    this.characters = this.addSystem(new CharacterSystem(this, registry.config('character')));

    this.stage.onResize((w, h) => {
      this.renderer.setSize(w, h);
      this.labels.setSize(w, h);
      this.cameraRig.setAspect(w / h);
    });
  }

  addSystem(system) {
    this.systems.push(system);
    return system;
  }

  start() {
    this.renderer.setAnimationLoop((timestamp) => this.#tick(timestamp));
  }

  #tick(timestamp) {
    this.timer.update(timestamp);
    const dt = this.timer.getDelta();
    const t = this.timer.getElapsed();
    for (const system of this.systems) system.update?.(dt, t);
    const camera = this.cameraRig.activeCamera;
    this.renderer.render(this.scene, camera);
    this.labels.render(this.scene, camera);
    this.frameCount++;
  }
}
