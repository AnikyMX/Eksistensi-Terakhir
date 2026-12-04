import { Bone, Group, Vector3 } from 'three';
import { VRMHumanBoneParentMap, VRMHumanBoneList } from '@pixiv/three-vrm';
import { pick, vec } from './params.js';

// Kerangka humanoid VRM lengkap (55 tulang) dalam T-pose, menghadap +Z, rotasi lokal identitas.
// Posisi sendi dari charagen.skeleton; kepala diletakkan sehingga ubun-ubun = tinggi badan.
export function buildSkeleton(cfg, design) {
  const H = design.body.height;
  const build = design.body.build;
  const sk = cfg.skeleton;
  const hh = H / pick(cfg.heads, build);
  const world = {};
  for (const [name, pair] of Object.entries(sk.joints)) {
    const p = vec(pick(pair, build)).multiplyScalar(H);
    world[name] = p;
    if (name.startsWith('left')) world[name.replace(/^left/, 'right')] = p.clone().setX(-p.x);
  }
  // Ruang kepala: titik asal di bawah dagu (y = H - hh), z mengikuti leher; satuan hh.
  const headOrigin = new Vector3(0, H - hh, world.neck.z);
  const headPoint = (a) => headOrigin.clone().add(vec(a).multiplyScalar(hh));
  world.head = headPoint(sk.headPivot);
  world.leftEye = headPoint(sk.eye);
  world.rightEye = world.leftEye.clone().setX(-world.leftEye.x);
  world.jaw = headPoint(sk.jaw);

  // Jari: basis relatif sendi tangan, ruas sepanjang arah; sisi kanan dicerminkan.
  const hs = pick(sk.handScale, build) * H;
  const fingerTips = {};
  for (const side of ['left', 'right']) {
    const s = side === 'left' ? 1 : -1;
    const hand = world[`${side}Hand`];
    for (const [finger, f] of Object.entries(sk.fingers)) {
      const dir = vec(f.dir).normalize();
      dir.x *= s;
      let p = hand.clone().add(new Vector3(f.base[0] * s, f.base[1], f.base[2]).multiplyScalar(hs));
      f.names.forEach((part, i) => {
        world[`${side}${finger}${part}`] = p.clone();
        p = p.clone().addScaledVector(dir, f.segments[i] * hs);
      });
      fingerTips[`${side}${finger}`] = p;
    }
  }

  const missing = VRMHumanBoneList.filter((n) => !world[n]);
  if (missing.length) throw new Error(`posisi tulang belum ditentukan: ${missing.join(', ')}`);

  const root = new Group();
  root.name = 'Root';
  const bones = {};
  for (const name of VRMHumanBoneList) {
    const bone = new Bone();
    bone.name = name;
    bones[name] = bone;
  }
  for (const name of VRMHumanBoneList) {
    const parent = VRMHumanBoneParentMap[name];
    const bone = bones[name];
    if (parent) {
      bone.position.copy(world[name]).sub(world[parent]);
      bones[parent].add(bone);
    } else {
      bone.position.copy(world[name]);
      root.add(bone);
    }
  }
  root.updateMatrixWorld(true);
  return { root, bones, world, fingerTips, H, hh, build, headOrigin, headPoint };
}
