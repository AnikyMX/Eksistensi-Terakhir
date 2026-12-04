import { WebGLRenderer, Scene, PerspectiveCamera, HemisphereLight, DirectionalLight, Color, Box3, Vector3, GridHelper, SkeletonHelper, Timer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';
import { exportVRM } from './export.js';
import { loadRegistry } from '../core/data.js';
import { buildCharacter } from './build.js';
import { listDesigns } from './designs.js';

// Halaman alat pembangun model (dev): pilih desain, bangun, pratinjau, unduh .vrm.
// Juga diotomasi oleh tools/build_models.mjs lewat window.__builder.
const registry = loadRegistry();
const cfg = registry.config('charagen');
const designs = listDesigns(registry);

const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);
const look = registry.config('dev').builder;
const scene = new Scene();
scene.background = new Color(look.background);
scene.add(new HemisphereLight(look.hemisphere.sky, look.hemisphere.ground, look.hemisphere.intensity));
const sun = new DirectionalLight(look.sun.color, look.sun.intensity);
sun.position.set(...look.sun.position);
scene.add(sun);
scene.add(new GridHelper(look.grid.size, look.grid.divisions, look.grid.centerColor, look.grid.color));
const camera = new PerspectiveCamera(30, window.innerWidth / window.innerHeight, 0.01, 50);
camera.position.set(0, 1.2, 4.2);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.9, 0);
controls.update();
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
const timer = new Timer();
renderer.setAnimationLoop((t) => {
  timer.update(t);
  controls.update();
  vrm?.update(timer.getDelta());
  renderer.render(scene, camera);
});

const select = document.getElementById('model');
const log = document.getElementById('log');
for (const d of designs) select.add(new Option(`${d.name} (${d.source})`, d.id));

let current = null;
let helper = null;
let vrm = null;

function show(object) {
  if (current) scene.remove(current);
  if (object !== vrm?.scene) vrm = null;
  if (helper) scene.remove(helper);
  current = object;
  scene.add(object);
}

async function build(id) {
  const d = designs.find((x) => x.id === id);
  if (!d) throw new Error(`desain tidak ada: ${id}`);
  const t0 = performance.now();
  const result = await buildCharacter(cfg, d.design, d.id);
  const ms = Math.round(performance.now() - t0);
  show(result.root);
  const tris = result.stats.total;
  log.textContent = `${d.name}: ${ms} ms, ${tris} segitiga\n` + Object.entries(result.stats).map(([k, v]) => `  ${k}: ${v}`).join('\n');
  return { id, ms, tris, stats: result.stats, result };
}

// Sudut kamera untuk pemeriksaan visual otomatis.
function view(name) {
  if (!current) return;
  const box = new Box3().setFromObject(current);
  const size = box.getSize(new Vector3());
  const c = box.getCenter(new Vector3());
  const H = size.y;
  const views = {
    front: [new Vector3(0, c.y, H * 2.3), c],
    side: [new Vector3(H * 2.3, c.y, 0), c],
    back: [new Vector3(0, c.y, -H * 2.3), c],
    face: [new Vector3(0, box.max.y - H * 0.08, H * 0.42), new Vector3(0, box.max.y - H * 0.08, 0)],
    faceSide: [new Vector3(H * 0.42, box.max.y - H * 0.08, 0.02), new Vector3(0, box.max.y - H * 0.08, 0.02)],
    hand: [new Vector3(box.max.x - H * 0.06, box.max.y - H * 0.13, H * 0.3), new Vector3(box.max.x - H * 0.06, box.max.y - H * 0.21, 0)],
    threeQuarter: [new Vector3(H * 1.4, c.y + H * 0.15, H * 1.8), c],
  };
  const [pos, target] = views[name];
  camera.position.copy(pos);
  controls.target.copy(target);
  controls.update();
}

// Uji morph: atur bobot morph bernama pada semua mesh.
function morph(name, weight) {
  current?.traverse((o) => {
    const i = o.morphTargetDictionary?.[name];
    if (i !== undefined) o.morphTargetInfluences[i] = weight;
  });
}

function toggleSkeleton(on) {
  if (helper) scene.remove(helper);
  helper = null;
  if (on && current) {
    helper = new SkeletonHelper(current);
    scene.add(helper);
  }
}

// Bangun -> ekspor VRM -> muat ulang dengan VRMLoaderPlugin (bukti file valid) -> tampilkan (MToon).
let lastExport = null;
const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));

async function exportModel(id) {
  const d = designs.find((x) => x.id === id);
  const t0 = performance.now();
  const result = await buildCharacter(cfg, d.design, d.id);
  const buffer = await exportVRM(result, cfg, d.design, d.name);
  const gltf = await loader.parseAsync(buffer, '');
  vrm = gltf.userData.vrm;
  if (!vrm) throw new Error('VRMLoaderPlugin tidak menghasilkan VRM');
  show(vrm.scene);
  lastExport = { id, buffer };
  const materials = new Set();
  vrm.scene.traverse((o) => [].concat(o.material ?? []).forEach((m) => materials.add(m.type)));
  const summary = {
    ms: Math.round(performance.now() - t0),
    bytes: buffer.byteLength,
    tris: result.stats.total,
    humanBones: Object.keys(vrm.humanoid.humanBones).length,
    expressions: vrm.expressionManager.expressions.map((e) => e.expressionName),
    materialTypes: [...materials],
    metaName: vrm.meta.name,
  };
  log.textContent = `${d.name} (VRM): ${summary.ms} ms, ${(summary.bytes / 1024).toFixed(0)} KB, ${summary.tris} segitiga\n` +
    `tulang ${summary.humanBones}, ekspresi ${summary.expressions.join(', ')}\nmaterial ${summary.materialTypes.join(', ')}`;
  return summary;
}

function base64(buffer) {
  const bytes = new Uint8Array(buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function expression(name, weight) {
  vrm?.expressionManager.setValue(name, weight);
  vrm?.update(0);
}

document.getElementById('build').onclick = () => exportModel(select.value);
document.getElementById('download').onclick = async () => {
  if (!lastExport || lastExport.id !== select.value) await exportModel(select.value);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lastExport.buffer], { type: 'model/gltf-binary' }));
  a.download = `${lastExport.id}.vrm`;
  a.click();
};

window.__builder = {
  ready: true,
  list: () => designs.map(({ id, name, source }) => ({ id, name, source })),
  build: async (id) => {
    const { ms, tris, stats } = await build(id);
    return { ms, tris, stats };
  },
  view,
  toggleSkeleton,
  morph,
  exportModel,
  exportBase64: async (id) => {
    const summary = await exportModel(id);
    return { summary, data: base64(lastExport.buffer) };
  },
  expression,
};
