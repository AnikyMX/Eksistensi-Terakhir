import { Skeleton, SkinnedMesh } from 'three';
import { VRMHumanBoneList } from '@pixiv/three-vrm';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildSkeleton } from './skeleton.js';
import { bodyPrims, handPrims, headPrims, shapePrims, weightPrims } from './shapes.js';
import { unionOf, boundsOf } from './sdf.js';
import { polygonize, simplify, dropTriangles } from './mesher.js';
import { skinWeights, rigidSkin } from './skin.js';
import { buildFace, faceShading } from './face.js';
import { buildHair } from './hair.js';
import { garmentField } from './garments.js';
import { buildGlasses, buildSlingBag } from './accessories.js';
import { toonMaterial } from './materials.js';

export const GENERATOR_VERSION = 2;

// Bangun karakter dari desain: kerangka + mesh ber-skin. Hasil siap diekspor sebagai VRM.
export async function buildCharacter(cfg, design, id) {
  const sk = buildSkeleton(cfg, design);
  const boneOrder = [...VRMHumanBoneList, ...sk.extraBones];
  const skeleton = new Skeleton(boneOrder.map((n) => sk.bones[n]));
  const skinOpts = { tau: cfg.skinning.tau, maxInfluences: cfg.skinning.maxInfluences };
  const surf = { projectIterations: cfg.surface.projectIterations };
  const meshes = [];
  const stats = {};

  const addMesh = (name, geo, material) => {
    const mesh = new SkinnedMesh(geo, material);
    mesh.name = name;
    sk.root.add(mesh);
    mesh.bind(skeleton);
    meshes.push(mesh);
    stats[name] = geo.index.count / 3;
    stats.total = (stats.total ?? 0) + geo.index.count / 3;
    return mesh;
  };

  // Kulit: badan + tangan + kepala digabung menjadi satu mesh.
  // Pakaian diurutkan per lapisan; `covered(i)` = tertutup oleh pakaian di atas lapisan i.
  const layerOf = (g) => cfg.garmentLayers.indexOf(g.def.slot);
  const garments = (design.outfit ?? []).map((item) => garmentField(cfg, sk, item)).sort((a, b) => layerOf(a) - layerOf(b));
  const margin = cfg.surface.coverMargin;
  const coveredBy = (list) => (x, y, z) => list.some((g) => g.f(x, y, z) < -margin);

  // Poligonisasi -> sederhanakan -> (buang bagian tertutup) -> bobot skin.
  const surface = async (label, f, bounds, kind, weightPrims, hidden = null, post = null) => {
    const raw = polygonize(f, bounds, cfg.resolution[kind], surf);
    let geo = await simplify(raw, cfg.simplifyError[kind]);
    if (hidden) geo = dropTriangles(geo, hidden);
    if (post) geo = post(geo);
    stats[label] = `${raw.index.count / 3} -> ${geo.index.count / 3}`;
    return skinWeights(geo, weightPrims, boneOrder, skinOpts);
  };
  const bodyAll = bodyPrims(cfg, sk);
  const body = shapePrims(bodyAll);
  const bodyW = weightPrims(bodyAll);
  const parts = [await surface('kulit.badan', unionOf(body, 0), boundsOf(body), 'body', bodyW, coveredBy(garments))];
  for (const side of ['left', 'right']) {
    const hp = handPrims(cfg, sk, side);
    const forearm = body.filter((p) => p.name === 'forearm' && p.side === side);
    parts.push(await surface(`kulit.tangan.${side}`, unionOf(hp, 0), boundsOf(hp), 'hand', [...hp, ...forearm]));
  }
  const head = headPrims(cfg, sk);
  const shading = faceShading(cfg, sk, head);
  parts.push(await surface('kulit.kepala', unionOf(head, 0), boundsOf(head), 'head', head, null, shading.apply));
  const skinMat = toonMaterial('kulit', design.skin, cfg.mtoon, { shade: cfg.mtoon.shadeSkin });
  addMesh('Kulit', mergeGeometries(parts), skinMat);

  // Wajah: patch bertekstur, kaku pada tulang kepala.
  const headF = unionOf(head, 0);
  const face = buildFace(cfg, sk, headF, design, shading);
  const featureMat = (name, map) => toonMaterial(name, '#ffffff', cfg.mtoon, { map, alphaTest: 0.5, outline: false, shade: cfg.mtoon.shadeFeature });
  const eyes = addMesh('Mata', rigidSkin(face.eyes.geo, boneOrder, 'head'), featureMat('mata', face.eyes.map));
  addMesh('Alis', rigidSkin(face.brows.geo, boneOrder, 'head'), featureMat('alis', face.brows.map));
  addMesh('Mulut', rigidSkin(face.mouth.geo, boneOrder, 'head'), featureMat('mulut', face.mouth.map));
  addMesh('Hidung', rigidSkin(face.nose.geo, boneOrder, 'head'), featureMat('hidung', face.nose.map));
  // Pakaian: tiap item satu mesh; bagian yang tertutup lapisan luar dibuang.
  for (const [i, g] of garments.entries()) {
    const outer = garments.slice(i + 1).filter((o) => layerOf(o) > layerOf(g));
    const geo = await surface(`pakaian.${g.item.type}`, g.f, g.bounds, 'garment', bodyW, outer.length ? coveredBy(outer) : null);
    addMesh(`Pakaian_${g.item.type}`, geo, toonMaterial(g.item.type, g.item.color, cfg.mtoon));
    if (g.sole) {
      const soleGeo = await surface(`pakaian.${g.item.type}.sol`, g.sole.f, g.sole.bounds, 'garment', bodyW);
      addMesh(`Pakaian_${g.item.type}_sol`, soleGeo, toonMaterial(`${g.item.type}_sol`, g.sole.color, cfg.mtoon));
    }
  }

  // Rambut: kaku pada kepala (tulang pegas menyusul di sesi gerak). Desain tanpa gaya rambut = botak (uji).
  const collider = unionOf([...body, ...head], 0);
  if (design.hair.style) {
  const hair = await buildHair(cfg, sk, design, collider, `${id}:rambut`);
  Object.assign(stats, Object.fromEntries(Object.entries(hair.stats).map(([k, v]) => [`rambut.${k}`, v])));
  addMesh('Rambut', rigidSkin(hair.geo, boneOrder, 'head'), toonMaterial('rambut', '#ffffff', cfg.mtoon, { map: hair.map, shadeMap: hair.shadeMap, outlineColor: design.hair.color }));
  }

  // Aksesori.
  const outerF = unionOf([...body], 0);
  const outer = (x, y, z) => Math.min(outerF(x, y, z), ...garments.map((g) => g.f(x, y, z)));
  for (const item of design.accessories ?? []) {
    if (item.type === 'glasses') {
      const gl = buildGlasses(cfg, sk, headF);
      addMesh('Kacamata', rigidSkin(gl.frame, boneOrder, 'head'), toonMaterial('kacamata', item.color, cfg.mtoon));
      addMesh('Lensa', rigidSkin(gl.lens, boneOrder, 'head'), toonMaterial('lensa', '#ffffff', cfg.mtoon, { transparent: true, opacity: cfg.accessories.glasses.lensAlpha, outline: false, doubleSided: true }));
    } else if (item.type === 'slingBag') {
      const sb = await buildSlingBag(cfg, sk, item, outer);
      Object.assign(stats, sb.stats);
      addMesh('Tas', rigidSkin(sb.bag, boneOrder, 'hips'), toonMaterial('tas', item.color, cfg.mtoon));
      addMesh('Tali_tas', skinWeights(sb.strap, bodyW, boneOrder, skinOpts), toonMaterial('tali_tas', item.color, cfg.mtoon));
    } else throw new Error(`jenis aksesori tidak dikenal: ${item.type}`);
  }

  const morph = (mesh, name) => ({ mesh, index: mesh.morphTargetDictionary[name], weight: 1 });
  const expressions = {
    blink: [morph(eyes, 'blinkLeft'), morph(eyes, 'blinkRight')],
    blinkLeft: [morph(eyes, 'blinkLeft')],
    blinkRight: [morph(eyes, 'blinkRight')],
  };

  return { id, root: sk.root, skeleton, bones: sk.bones, meshes, sk, stats, expressions };
}
