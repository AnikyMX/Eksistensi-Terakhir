import * as THREE from 'three';

// Ubah nama di JSON menjadi konstanta three.js, mis. ('Neutral', 'ToneMapping') -> NeutralToneMapping.
export function threeConst(name, suffix = '') {
  const value = THREE[`${name}${suffix}`];
  if (value === undefined) throw new Error(`konstanta three.js tidak ada: ${name}${suffix}`);
  return value;
}

export function threeEnum(enumName, key) {
  const value = THREE[enumName]?.[key];
  if (value === undefined) throw new Error(`nilai tidak ada: ${enumName}.${key}`);
  return value;
}
