import { Color, MeshStandardMaterial, DoubleSide, FrontSide, SRGBColorSpace } from 'three';

// Warna bayangan toon: hue digeser, saturasi ditambah, kecerahan dikali (ruang sRGB).
export function shadeColor(base, shade) {
  const hsl = {};
  base.getHSL(hsl, SRGBColorSpace);
  const h = (hsl.h + shade.hueShift + 1) % 1;
  const s = Math.min(1, hsl.s + shade.saturationAdd);
  return new Color().setHSL(h, s, hsl.l * shade.multiply, SRGBColorSpace);
}

// Material dasar glTF + parameter MToon di userData (ditulis ke VRMC_materials_mtoon saat ekspor).
// opts.shade menimpa mtoon.shade (mis. kulit/fitur wajah); opts.shadeMap = tekstur bayangan terpisah
// (warna bayangan sudah dilukis, faktor bayangan putih); opts.outlineColor = dasar warna garis tepi.
export function toonMaterial(name, hex, mtoon, { map = null, alphaTest = 0, transparent = false, opacity = 1, outline = true, doubleSided = false, shade = null, shadeMap = null, outlineColor = null } = {}) {
  const color = new Color(hex);
  const mat = new MeshStandardMaterial({
    name, color, map, alphaTest, transparent, opacity, roughness: 1, metalness: 0,
    side: doubleSided ? DoubleSide : FrontSide,
  });
  mat.userData.mtoon = {
    shadeColor: shadeMap ? new Color(1, 1, 1) : shadeColor(color, shade ?? mtoon.shade),
    shadeMap,
    shadingShift: mtoon.shadingShift,
    shadingToony: mtoon.shadingToony,
    giEqualization: mtoon.giEqualization,
    outlineMode: outline ? mtoon.outline.mode : 'none',
    outlineWidth: outline ? mtoon.outline.width : 0,
    outlineColor: new Color(outlineColor ?? hex).multiplyScalar(mtoon.outline.colorMultiply),
    outlineLightingMix: mtoon.outline.lightingMix,
    rimColor: new Color(mtoon.rim.color),
    rimLightingMix: mtoon.rim.lightingMix,
    rimFresnelPower: mtoon.rim.fresnelPower,
    rimLift: mtoon.rim.lift,
  };
  return mat;
}
