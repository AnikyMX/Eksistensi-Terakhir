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
    materialDef.extensions = materialDef.extensions ?? {};
    materialDef.extensions.VRMC_materials_mtoon = {
      specVersion: '1.0',
      transparentWithZWrite: false,
      renderQueueOffsetNumber: 0,
      shadeColorFactor: m.shadeColor.toArray(),
      ...(baseTex ? { shadeMultiplyTexture: { index: baseTex.index } } : {}),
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
  return exporter.parseAsync(result.root, { binary: true, onlyVisible: false });
}
