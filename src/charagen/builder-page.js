import { WebGLRenderer, Scene, PerspectiveCamera, HemisphereLight, DirectionalLight, Color, Box3, Vector3, GridHelper, SkeletonHelper, Timer, Group, MathUtils } from 'three';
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
const stage = new Group();
scene.add(stage);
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
let vrms = [];
let helper = null;
const timer = new Timer();
renderer.setAnimationLoop((t) => {
  timer.update(t);
  controls.update();
  const dt = timer.getDelta();
  for (const v of vrms) v.update(dt);
  renderer.render(scene, camera);
});

const select = document.getElementById('model');
const log = document.getElementById('log');
for (const d of designs) select.add(new Option(`${d.name} (${d.source})`, d.id));

function clear() {
  if (helper) scene.remove(helper);
  helper = null;
  stage.clear();
  vrms = [];
}

function show(object, vrm = null) {
  clear();
  stage.add(object);
  if (vrm) vrms = [vrm];
}

const findDesign = (id) => {
  const d = designs.find((x) => x.id === id);
  if (!d) throw new Error(`desain tidak ada: ${id}`);
  return d;
};

// Bangun mentah (material standar, tanpa ekspor) dari id atau objek desain.
async function build(idOrDesign) {
  const d = typeof idOrDesign === 'string' ? findDesign(idOrDesign) : { id: 'uji', name: 'uji', design: idOrDesign };
  const t0 = performance.now();
  const result = await buildCharacter(cfg, d.design, d.id);
  const ms = Math.round(performance.now() - t0);
  show(result.root);
  const tris = result.stats.total;
  log.textContent = `${d.name}: ${ms} ms, ${tris} segitiga\n` + Object.entries(result.stats).map(([k, v]) => `  ${k}: ${v}`).join('\n');
  return { id: d.id, ms, tris, stats: result.stats, result };
}

// Sudut kamera untuk pemeriksaan visual otomatis (dari kotak batas isi panggung).
function view(name) {
  const box = new Box3().setFromObject(stage);
  if (box.isEmpty()) return;
  const size = box.getSize(new Vector3());
  const c = box.getCenter(new Vector3());
  const H = size.y;
  const top = box.max.y;
  const at = (x, y, z, tx, ty, tz) => [new Vector3(x, y, z), new Vector3(tx, ty, tz)];
  const views = {
    front: at(0, c.y, H * 2.3, c.x, c.y, c.z),
    side: at(H * 2.3, c.y, 0, c.x, c.y, c.z),
    back: at(0, c.y, -H * 2.3, c.x, c.y, c.z),
    threeQuarter: at(H * 1.4, c.y + H * 0.15, H * 1.8, c.x, c.y, c.z),
    backThreeQuarter: at(-H * 1.4, c.y + H * 0.1, -H * 1.8, c.x, c.y, c.z),
    face: at(0, top - H * 0.08, H * 0.42, 0, top - H * 0.08, 0),
    faceSide: at(H * 0.42, top - H * 0.08, 0.02, 0, top - H * 0.08, 0.02),
    faceThreeQuarter: at(H * 0.3, top - H * 0.075, H * 0.32, 0, top - H * 0.08, 0.02),
    faceBack: at(-H * 0.2, top - H * 0.06, -H * 0.4, 0, top - H * 0.1, 0),
    torso: at(0, top - H * 0.3, H * 0.9, 0, top - H * 0.3, 0),
    torsoSide: at(H * 0.9, top - H * 0.32, 0, 0, top - H * 0.32, 0),
    torsoThreeQuarter: at(H * 0.6, top - H * 0.3, H * 0.65, 0, top - H * 0.32, 0),
    hipsBack: at(-H * 0.35, top - H * 0.52, -H * 0.8, 0, top - H * 0.5, 0),
    hipsSide: at(H * 0.9, top - H * 0.5, 0, 0, top - H * 0.5, 0),
    legs: at(H * 0.5, H * 0.25, H * 0.9, 0, H * 0.22, 0),
    feet: at(H * 0.25, H * 0.08, H * 0.35, 0, H * 0.03, 0.03),
    hand: at(box.max.x - H * 0.06, top - H * 0.13, H * 0.3, box.max.x - H * 0.06, top - H * 0.21, 0),
    lineup: at(c.x, c.y, Math.max(size.x / camera.aspect, H) * 2.1, c.x, c.y, c.z),
    lineupSide: at(c.x + Math.max(size.x / camera.aspect, H) * 1.3, c.y, Math.max(size.x / camera.aspect, H) * 1.7, c.x, c.y, c.z),
  };
  if (!views[name]) throw new Error(`sudut kamera tidak dikenal: ${name}`);
  const [pos, target] = views[name];
  camera.position.copy(pos);
  controls.target.copy(target);
  controls.update();
}

// Uji morph: atur bobot morph bernama pada semua mesh.
function morph(name, weight) {
  stage.traverse((o) => {
    const i = o.morphTargetDictionary?.[name];
    if (i !== undefined) o.morphTargetInfluences[i] = weight;
  });
}

function toggleSkeleton(on) {
  if (helper) scene.remove(helper);
  helper = null;
  if (on && stage.children.length) {
    helper = new SkeletonHelper(stage);
    scene.add(helper);
  }
}

// Bangun -> ekspor VRM -> muat ulang dengan VRMLoaderPlugin (bukti file valid) -> tampilkan (MToon).
let lastExport = null;
const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));

async function makeVRM(d) {
  const result = await buildCharacter(cfg, d.design, d.id);
  const buffer = await exportVRM(result, cfg, d.design, d.name);
  const gltf = await loader.parseAsync(buffer, '');
  const vrm = gltf.userData.vrm;
  if (!vrm) throw new Error('VRMLoaderPlugin tidak menghasilkan VRM');
  return { vrm, buffer, result };
}

async function exportModel(idOrDesign) {
  const d = typeof idOrDesign === 'string' ? findDesign(idOrDesign) : { id: 'uji', name: 'Uji', design: idOrDesign };
  const t0 = performance.now();
  const { vrm, buffer, result } = await makeVRM(d);
  show(vrm.scene, vrm);
  lastExport = { id: d.id, buffer };
  const materials = new Set();
  vrm.scene.traverse((o) => [].concat(o.material ?? []).forEach((m) => materials.add(m.type)));
  const summary = {
    ms: Math.round(performance.now() - t0),
    bytes: buffer.byteLength,
    tris: result.stats.total,
    humanBones: Object.keys(vrm.humanoid.humanBones).length,
    extraBones: result.sk.extraBones,
    expressions: vrm.expressionManager.expressions.map((e) => e.expressionName),
    materialTypes: [...materials],
    metaName: vrm.meta.name,
  };
  log.textContent = `${d.name} (VRM): ${summary.ms} ms, ${(summary.bytes / 1024).toFixed(0)} KB, ${summary.tris} segitiga\n` +
    `tulang ${summary.humanBones} (+${summary.extraBones.length}), ekspresi ${summary.expressions.join(', ')}\nmaterial ${summary.materialTypes.join(', ')}`;
  return summary;
}

// Beberapa desain berjajar (mis. perbandingan ukuran tubuh), semuanya lewat ekspor VRM.
async function lineup(list, spacing = 0.75) {
  clear();
  const out = [];
  for (const [i, design] of list.entries()) {
    const { vrm } = await makeVRM({ id: `uji${i}`, name: `Uji ${i}`, design });
    vrm.scene.position.x = (i - (list.length - 1) / 2) * spacing;
    stage.add(vrm.scene);
    vrms.push(vrm);
    out.push(vrm.scene.position.x);
  }
  return out;
}

// Pose uji (derajat per tulang humanoid ternormalisasi) dari dev.builder.poses.
function pose(name) {
  const p = name ? look.poses[name] : {};
  if (name && !p) throw new Error(`pose tidak dikenal: ${name}`);
  for (const vrm of vrms) {
    vrm.humanoid.resetNormalizedPose();
    for (const [bone, deg] of Object.entries(p)) {
      vrm.humanoid.getNormalizedBoneNode(bone)?.rotation.set(...deg.map((x) => MathUtils.degToRad(x)));
    }
    vrm.update(0);
  }
}

function base64(buffer) {
  const bytes = new Uint8Array(buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function expression(name, weight) {
  for (const vrm of vrms) {
    vrm.expressionManager.setValue(name, weight);
    vrm.update(0);
  }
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
  design: (id) => structuredClone(findDesign(id).design),
  build: async (idOrDesign) => {
    const { ms, tris, stats } = await build(idOrDesign);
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
  lineup,
  pose,
  expression,
  panel: (on) => {
    document.getElementById('panel').style.display = on ? '' : 'none';
  },
};
