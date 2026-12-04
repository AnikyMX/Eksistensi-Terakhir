import { Vector3 } from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { VRMHumanBoneList } from '@pixiv/three-vrm';
import { GENERATOR_VERSION } from './build.js';

// Ekspor hasil generator sebagai VRM 1.0 (GLB): ekstensi VRMC_vrm (meta, humanoid, ekspresi,
// lookAt, firstPerson) dan VRMC_materials_mtoon. Desain + config generator disimpan di asset.extras
// agar validator bisa memeriksa model masih sesuai dengan JSON.
class VRMExportPlugin {
  constructor(writer, ctx) {
    this.writer = writer;
    this.ctx = ctx;
    this.name = 'VRMC_vrm';
  }

  async writeMaterialAsync(material, materialDef) {
    const m = material.userData.mtoon;
    if (!m) return;
    const baseTex = materialDef.pbrMetallicRoughness?.baseColorTexture;
    const shadeTex = m.shadeMap ? { index: await this.writer.processTextureAsync(m.shadeMap) } : baseTex ? { index: baseTex.index } : null;
    materialDef.extensions = materialDef.extensions ?? {};
    materialDef.extensions.VRMC_materials_mtoon = {
      specVersion: '1.0',
      transparentWithZWrite: false,
      renderQueueOffsetNumber: 0,
      shadeColorFactor: m.shadeColor.toArray(),
      ...(shadeTex ? { shadeMultiplyTexture: shadeTex } : {}),
      shadingShiftFactor: m.shadingShift,
      shadingToonyFactor: m.shadingToony,
      giEqualizationFactor: m.giEqualization,
      parametricRimColorFactor: m.rimColor.toArray(),
      rimLightingMixFactor: m.rimLightingMix,
      parametricRimFresnelPowerFactor: m.rimFresnelPower,
      parametricRimLiftFactor: m.rimLift,
      outlineWidthMode: m.outlineMode,
      outlineWidthFactor: m.outlineWidth,
      outlineColorFactor: m.outlineColor.toArray(),
      outlineLightingMixFactor: m.outlineLightingMix,
    };
    this.writer.extensionsUsed.VRMC_materials_mtoon = true;
    // userData.mtoon sudah tertulis sebagai VRMC_materials_mtoon; salinannya di extras (berisi objek
    // tekstur ber-uuid acak) dibuang agar file ringkas dan deterministik.
    if (materialDef.extras) {
      delete materialDef.extras.mtoon;
      if (!Object.keys(materialDef.extras).length) delete materialDef.extras;
    }
  }

  afterParse() {
    const { result, cfg, design, name } = this.ctx;
    const json = this.writer.json;
    const node = (obj) => {
      const i = this.writer.nodeMap.get(obj);
      if (i === undefined) throw new Error(`objek tidak terekspor: ${obj.name}`);
      return i;
    };
    const humanBones = Object.fromEntries(VRMHumanBoneList.map((n) => [n, { node: node(result.bones[n]) }]));
    const preset = {};
    for (const [exprName, binds] of Object.entries(result.expressions)) {
      preset[exprName] = {
        morphTargetBinds: binds.map((b) => ({ node: node(b.mesh), index: b.index, weight: b.weight })),
        isBinary: false,
        overrideBlink: 'none',
        overrideLookAt: 'none',
        overrideMouth: 'none',
      };
    }
    const eyes = new Vector3().addVectors(result.sk.world.leftEye, result.sk.world.rightEye).multiplyScalar(0.5);
    const { type, ...ranges } = cfg.lookAt;
    const { note, ...metaCfg } = cfg.meta;
    json.extensions = json.extensions ?? {};
    json.extensions.VRMC_vrm = {
      specVersion: '1.0',
      meta: { ...metaCfg, name, version: `${GENERATOR_VERSION}` },
      humanoid: { humanBones },
      expressions: { preset, custom: {} },
      lookAt: { type, offsetFromHeadBone: eyes.sub(result.sk.world.head).toArray(), ...ranges },
      firstPerson: { meshAnnotations: result.meshes.map((m) => ({ node: node(m), type: 'auto' })) },
    };
    this.writer.extensionsUsed.VRMC_vrm = true;
    const { testModels, note: cfgNote, ...charagen } = cfg;
    json.asset.extras = { generator: 'eksistensi-terakhir/charagen', generatorVersion: GENERATOR_VERSION, modelId: result.id, design, charagen };
  }
}

export async function exportVRM(result, cfg, design, name) {
  const exporter = new GLTFExporter();
  exporter.register((writer) => new VRMExportPlugin(writer, { result, cfg, design, name }));
  return canonicalGLB(await exporter.parseAsync(result.root, { binary: true, onlyVisible: false }));
}

// GLB deterministik. GLTFExporter (mode biner) menambahkan bufferView gambar menurut urutan
// selesainya encoding PNG asinkron (toBlob/FileReader), sehingga tata letak biner bisa berbeda
// antar-build. Di sini bufferView disusun ulang: non-gambar (urutan asli) lalu gambar menurut
// urutan json.images; offset disejajarkan 4 byte; indeks accessor/gambar dipetakan ulang.
function canonicalGLB(glb) {
  const dv = new DataView(glb);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, jsonLen)));
  const binAt = 20 + jsonLen;
  const bin = new Uint8Array(glb, binAt + 8, dv.getUint32(binAt, true));
  const views = json.bufferViews ?? [];
  const imageViews = (json.images ?? []).map((im) => im.bufferView);
  const isImage = new Set(imageViews);
  const order = [...views.keys()].filter((i) => !isImage.has(i)).concat(imageViews);
  const remap = new Map(order.map((old, i) => [old, i]));
  const align = (n) => (n + 3) & ~3;
  let size = 0;
  const placed = order.map((old) => {
    const v = views[old];
    const at = align(size);
    size = at + v.byteLength;
    return { v, at };
  });
  const out = new Uint8Array(align(size));
  json.bufferViews = placed.map(({ v, at }) => {
    out.set(bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), at);
    return { ...v, byteOffset: at };
  });
  for (const a of json.accessors ?? []) if (a.bufferView !== undefined) a.bufferView = remap.get(a.bufferView);
  for (const im of json.images ?? []) im.bufferView = remap.get(im.bufferView);
  json.buffers[0].byteLength = out.byteLength;
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonPad = align(text.byteLength);
  const total = 12 + 8 + jsonPad + 8 + out.byteLength;
  const res = new Uint8Array(total);
  const w = new DataView(res.buffer);
  w.setUint32(0, 0x46546c67, true);
  w.setUint32(4, 2, true);
  w.setUint32(8, total, true);
  w.setUint32(12, jsonPad, true);
  w.setUint32(16, 0x4e4f534a, true);
  res.set(text, 20);
  res.fill(0x20, 20 + text.byteLength, 20 + jsonPad);
  w.setUint32(20 + jsonPad, out.byteLength, true);
  w.setUint32(24 + jsonPad, 0x004e4942, true);
  res.set(out, 28 + jsonPad);
  return res.buffer;
}
