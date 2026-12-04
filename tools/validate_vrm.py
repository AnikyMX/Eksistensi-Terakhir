#!/usr/bin/env python3
"""Validasi model VRM hasil generator (public/models/*.vrm) <-> spesifikasi & data JSON.

Pemakaian:  python3 tools/validate_vrm.py

Sumber kebenaran (dibaca dari node_modules terkunci, bukan ingatan):
 - daftar & hierarki tulang: VRMHumanBoneList / VRMHumanBoneParentMap di @pixiv/three-vrm
 - nama preset ekspresi: @pixiv/types-vrmc-vrm-1.0 ExpressionPresetName
 - field wajib meta: @pixiv/types-vrmc-vrm-1.0 Meta (field tanpa '?')
 - mode outline MToon: @pixiv/types-vrmc-materials-mtoon-1.0
Cek: struktur GLB, VRMC_vrm 1.0, meta, 55 tulang + hierarki, ekspresi & morph target,
MToon di semua material, kecocokan desain/config/versi generator dengan JSON saat ini, manifest.
Exit 1 bila ada ERROR.
"""
import glob, json, os, re, struct, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NM = os.path.join(ROOT, 'node_modules')
MODELS = os.path.join(ROOT, 'public', 'models')
ERR, WARN = [], []


def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()


def spec():
    vrm = read(os.path.join(NM, '@pixiv', 'three-vrm', 'lib', 'three-vrm.module.js'))
    names = re.findall(r'(\w+): "(\w+)"', re.search(r'var VRMHumanBoneName = \{(.*?)\};', vrm, re.S).group(1))
    bones = [v for _, v in names]
    parents = {}
    for k, v in re.findall(r'(\w+): ("\w+"|null)', re.search(r'var VRMHumanBoneParentMap = \{(.*?)\};', vrm, re.S).group(1)):
        parents[k] = None if v == 'null' else v.strip('"')
    T = os.path.join(NM, '@pixiv', 'types-vrmc-vrm-1.0', 'types')
    presets = re.findall(r"'(\w+)'", read(os.path.join(T, 'ExpressionPresetName.d.ts')))
    meta = re.sub(r'/\*\*.*?\*/', '', read(os.path.join(T, 'Meta.d.ts')), flags=re.S)
    meta_required = [m.group(1) for m in re.finditer(r'^\s+(\w+):', meta, re.M)]
    mt = os.path.join(NM, '@pixiv', 'types-vrmc-materials-mtoon-1.0', 'types', 'MaterialsMToonOutlineWidthMode.d.ts')
    outline_modes = re.findall(r"'(\w+)'", read(mt))
    gen = re.search(r'export const GENERATOR_VERSION = (\d+);', read(os.path.join(ROOT, 'src', 'charagen', 'build.js')))
    return bones, parents, presets, meta_required, outline_modes, int(gen.group(1))


def read_glb(path):
    data = open(path, 'rb').read()
    magic, version, length = struct.unpack_from('<4sII', data, 0)
    if magic != b'glTF' or version != 2 or length != len(data):
        raise ValueError('header GLB tidak valid')
    clen, ctype = struct.unpack_from('<I4s', data, 12)
    if ctype != b'JSON':
        raise ValueError('chunk pertama bukan JSON')
    return json.loads(data[20:20 + clen].decode('utf-8'))


def designs():
    cfg = json.loads(read(os.path.join(ROOT, 'data', 'config', 'charagen.json')))
    out = {k: v for k, v in cfg['testModels'].items()}
    chars = json.loads(read(os.path.join(ROOT, 'data', 'characters.json')))
    for c in chars['characters']:
        if c.get('model'):
            out[c['id']] = c['model']
    charagen = {k: v for k, v in cfg.items() if k not in ('testModels', 'note')}
    return out, charagen


def check_file(path, bones, parents, presets, meta_required, outline_modes, gen_version, all_designs, charagen):
    name = os.path.basename(path)
    model_id = name[:-4]
    try:
        g = read_glb(path)
    except Exception as e:
        ERR.append(f'{name}: {e}')
        return None
    if 'VRMC_vrm' not in g.get('extensionsUsed', []):
        ERR.append(f'{name}: VRMC_vrm tidak ada di extensionsUsed')
        return None
    v = g['extensions']['VRMC_vrm']
    if v.get('specVersion') != '1.0':
        ERR.append(f'{name}: specVersion bukan 1.0')
    for f in meta_required:
        if f not in v['meta'] or v['meta'][f] in ('', []):
            ERR.append(f'{name}: meta.{f} wajib')
    nodes = g['nodes']
    hb = v['humanoid']['humanBones']
    missing = [b for b in bones if b not in hb]
    if missing:
        ERR.append(f'{name}: tulang hilang {missing}')
    parent_of = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []):
            parent_of[c] = i
    for b, ref in hb.items():
        if b not in bones:
            ERR.append(f'{name}: tulang tidak dikenal {b}')
            continue
        idx = ref['node']
        if not 0 <= idx < len(nodes):
            ERR.append(f'{name}: node tulang {b} di luar jangkauan')
            continue
        # induk humanoid terdekat yang ada di model harus menjadi leluhur node
        p = parents.get(b)
        while p and p not in hb:
            p = parents.get(p)
        if p:
            anc, n = set(), parent_of.get(idx)
            while n is not None:
                anc.add(n)
                n = parent_of.get(n)
            if hb[p]['node'] not in anc:
                ERR.append(f'{name}: hierarki salah — {b} bukan turunan {p}')
        if any(abs(x) > 1e-6 for x in nodes[idx].get('rotation', [0, 0, 0, 1])[:3]):
            WARN.append(f'{name}: tulang {b} punya rotasi lokal (rest pose bukan identitas)')
    expr = v.get('expressions', {})
    for pname, e in expr.get('preset', {}).items():
        if pname not in presets:
            ERR.append(f'{name}: preset ekspresi tidak dikenal {pname}')
        for bind in e.get('morphTargetBinds', []):
            node = nodes[bind['node']]
            mesh = g['meshes'][node['mesh']] if 'mesh' in node else None
            if not mesh:
                ERR.append(f'{name}: ekspresi {pname} menunjuk node tanpa mesh')
                continue
            if any(bind['index'] >= len(p.get('targets', [])) for p in mesh['primitives']):
                ERR.append(f'{name}: ekspresi {pname} indeks morph {bind["index"]} tidak ada')
    for i, m in enumerate(g.get('materials', [])):
        mt = m.get('extensions', {}).get('VRMC_materials_mtoon')
        if not mt:
            ERR.append(f'{name}: material {m.get("name", i)} tanpa MToon')
            continue
        if mt.get('specVersion') != '1.0':
            ERR.append(f'{name}: MToon {m.get("name")} specVersion bukan 1.0')
        if mt.get('outlineWidthMode', 'none') not in outline_modes:
            ERR.append(f'{name}: outlineWidthMode tidak dikenal {mt.get("outlineWidthMode")}')
    ex = g.get('asset', {}).get('extras', {})
    if ex.get('generatorVersion') != gen_version:
        ERR.append(f'{name}: versi generator {ex.get("generatorVersion")} != kode {gen_version} — jalankan npm run build:models')
    if model_id not in all_designs:
        ERR.append(f'{name}: tidak ada desain untuk id "{model_id}"')
    elif ex.get('design') != all_designs[model_id]:
        ERR.append(f'{name}: desain di file berbeda dengan JSON — jalankan npm run build:models')
    if ex.get('charagen') != charagen:
        ERR.append(f'{name}: config generator berubah sejak model dibuat — jalankan npm run build:models')
    tris = 0
    for mesh in g['meshes']:
        for p in mesh['primitives']:
            if 'indices' in p:
                tris += g['accessors'][p['indices']]['count'] // 3
    return {'id': model_id, 'tris': tris, 'kb': os.path.getsize(path) // 1024, 'bones': len(hb), 'expr': len(expr.get('preset', {})), 'mat': len(g.get('materials', []))}


def main():
    bones, parents, presets, meta_required, outline_modes, gen_version = spec()
    all_designs, charagen = designs()
    files = sorted(glob.glob(os.path.join(MODELS, '*.vrm')))
    rows = [r for r in (check_file(f, bones, parents, presets, meta_required, outline_modes, gen_version, all_designs, charagen) for f in files) if r]
    man_path = os.path.join(MODELS, 'index.json')
    if not os.path.exists(man_path):
        ERR.append('manifest public/models/index.json tidak ada — jalankan npm run build:models')
    else:
        man = json.loads(read(man_path))['models']
        for mid, e in man.items():
            if not os.path.exists(os.path.join(MODELS, e['file'])):
                ERR.append(f'manifest: file {e["file"]} tidak ada')
        for f in files:
            if os.path.basename(f)[:-4] not in man:
                ERR.append(f'manifest: {os.path.basename(f)} tidak tercantum')
    for did in all_designs:
        if not os.path.exists(os.path.join(MODELS, f'{did}.vrm')):
            ERR.append(f'desain "{did}" belum punya model — jalankan npm run build:models')
    cfg = json.loads(read(os.path.join(ROOT, 'data', 'config', 'character.json')))
    for gender, mid in cfg['placeholders'].items():
        if mid not in all_designs:
            ERR.append(f'placeholder {gender} -> {mid} tidak ada di desain')
    print(f'sumber: {len(bones)} tulang, {len(presets)} preset ekspresi, meta wajib {meta_required}, outline {outline_modes}, generator v{gen_version}')
    for r in rows:
        print(f"{r['id']}: {r['kb']} KB, {r['tris']} segitiga, {r['bones']} tulang, {r['expr']} ekspresi, {r['mat']} material")
    for m in WARN:
        print('WARN ', m)
    for m in ERR:
        print('ERROR', m)
    print('HASIL:', 'GAGAL' if ERR else 'LULUS', f'({len(ERR)} error, {len(WARN)} peringatan)')
    sys.exit(1 if ERR else 0)


if __name__ == '__main__':
    main()
