#!/usr/bin/env python3
"""Validasi kode <-> API three.js versi terkunci di node_modules, plus aturan kode.

Pemakaian:  python3 tools/validate_code.py

Cek:
 1. Setiap import (three, three/addons/*, @pixiv/three-vrm, file lokal) benar-benar diekspor.
 2. Pemakaian API three.js yang deprecated/removed (dibaca dari pesan peringatan di sumber three).
 3. Nama member (.x) yang tidak dikenal di three/three-vrm/kode/data JSON/allowlist -> peringatan.
 4. data/config/*.json <-> three.js (konstanta, enum MOUSE) dan <-> kode (easing, solver, preset).
 5. Aturan kode: tidak ada konten cerita (id/nama/judul dari data) dan tidak ada daftar data manual di src/.
Exit code 1 bila ada ERROR. Tidak mencetak isi library.
"""
import glob, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NM = os.path.join(ROOT, 'node_modules')
SRC = os.path.join(ROOT, 'src')
ALLOWLIST = os.path.join(ROOT, 'tools', 'js_allowlist.txt')
ERR, WARN = [], []


def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()


def rel(p):
    return os.path.relpath(p, ROOT)


# ---------- ekspor modul ----------
_export_cache = {}


def exports_of(path):
    if path in _export_cache:
        return _export_cache[path]
    s = read(path)
    names = set()
    for blk in re.findall(r'export\s*\{([^}]*)\}', s):
        for part in blk.split(','):
            part = part.strip()
            if part:
                names.add(re.split(r'\s+as\s+', part)[-1].strip())
    names |= set(re.findall(r'export\s+(?:default\s+)?(?:async\s+)?(?:class|function\*?|const|let|var)\s+([\w$]+)', s))
    for star in re.findall(r'export\s*\*\s*from\s*[\'"]([^\'"]+)[\'"]', s):
        names |= exports_of(os.path.normpath(os.path.join(os.path.dirname(path), star)))
    _export_cache[path] = names
    return names


def package_entry(pkg, subpath='.'):
    pj = json.loads(read(os.path.join(NM, pkg, 'package.json')))
    exp = pj.get('exports', {})
    if subpath in exp:
        e = exp[subpath]
        target = e if isinstance(e, str) else e.get('import') or e.get('default')
        return os.path.join(NM, pkg, target)
    for pattern, target in exp.items():
        if pattern.endswith('/*') and subpath.startswith(pattern[:-1]):
            t = target if isinstance(target, str) else target.get('import') or target.get('default')
            return os.path.join(NM, pkg, t.replace('*', subpath[len(pattern) - 1:]))
    if subpath == '.':
        return os.path.join(NM, pkg, pj.get('module') or pj.get('main'))
    return None


def resolve(spec, importer):
    if spec.startswith('.'):
        return os.path.normpath(os.path.join(os.path.dirname(importer), spec))
    parts = spec.split('/')
    pkg = '/'.join(parts[:2]) if spec.startswith('@') else parts[0]
    sub = spec[len(pkg):]
    return package_entry(pkg, '.' + sub if sub else '.')


IMPORT_RE = re.compile(r'import\s+(?:([\w$]+)\s*,?\s*)?(?:\*\s+as\s+([\w$]+))?\s*(?:\{([^}]*)\})?\s*from\s*[\'"]([^\'"]+)[\'"]|import\s*[\'"]([^\'"]+)[\'"]', re.S)


def strip_code(s):
    """Buang komentar, isi string/template, dan regex literal (pemindai karakter) agar analisis
    member tidak tertipu. Ekspresi ${...} di dalam template tetap dipertahankan sebagai kode."""
    out, i, n = [], 0, len(s)
    stack = []  # 'T' = teks template; int = kedalaman kurawal di dalam ${...}
    last = ''
    while i < n:
        c = s[i]
        if stack and stack[-1] == 'T':
            if c == '\\':
                i += 2
            elif c == '`':
                stack.pop()
                out.append('`')
                last = '`'
                i += 1
            elif s.startswith('${', i):
                stack.append(0)
                out.append('${')
                last = '{'
                i += 2
            else:
                i += 1
            continue
        if s.startswith('//', i):
            j = s.find('\n', i)
            i = n if j < 0 else j
            continue
        if s.startswith('/*', i):
            j = s.find('*/', i + 2)
            i = n if j < 0 else j + 2
            out.append(' ')
            continue
        if c in '\'"':
            j = i + 1
            while j < n and s[j] != c:
                j += 2 if s[j] == '\\' else 1
            out.append(c + c)
            last = c
            i = j + 1
            continue
        if c == '`':
            stack.append('T')
            out.append('`')
            i += 1
            continue
        if c == '/' and (last == '' or last in '(,=:[!&|?{};+-*%<>~^'):
            j, in_class = i + 1, False
            while j < n and s[j] != '\n':
                ch = s[j]
                if ch == '\\':
                    j += 2
                    continue
                if ch == '[':
                    in_class = True
                elif ch == ']':
                    in_class = False
                elif ch == '/' and not in_class:
                    break
                j += 1
            j += 1
            while j < n and s[j].isalpha():
                j += 1
            out.append('/r/')
            last = '/'
            i = j
            continue
        if stack and isinstance(stack[-1], int):
            if c == '{':
                stack[-1] += 1
            elif c == '}':
                if stack[-1] == 0:
                    stack.pop()
                    out.append('}')
                    last = '}'
                    i += 1
                    continue
                stack[-1] -= 1
        out.append(c)
        if not c.isspace():
            last = c
        i += 1
    return ''.join(out)


def main():
    src_files = sorted(glob.glob(os.path.join(SRC, '**', '*.js'), recursive=True))
    three_main = package_entry('three')
    three_exports = exports_of(three_main)
    corpus_files = {three_main, os.path.join(NM, 'three', 'build', 'three.core.js')}
    three_ns = {}  # file -> nama namespace three
    used_three, imported_names = set(), {}

    # 1. import
    for f in src_files:
        code = read(f)
        for default, ns, named, spec, bare in IMPORT_RE.findall(code):
            spec = spec or bare
            if spec.endswith('.css'):
                if not os.path.exists(resolve(spec, f)):
                    ERR.append(f'{rel(f)}: file CSS tidak ada: {spec}')
                continue
            target = resolve(spec, f)
            if not target or not os.path.exists(target):
                ERR.append(f'{rel(f)}: modul tidak ditemukan: {spec}')
                continue
            if 'node_modules' in target:
                corpus_files.add(target)
            ex = exports_of(target)
            for name in [n.strip() for n in named.split(',') if n.strip()]:
                orig = re.split(r'\s+as\s+', name)[0].strip()
                if orig not in ex:
                    ERR.append(f'{rel(f)}: "{orig}" tidak diekspor oleh {spec}')
                imported_names[orig] = spec
                if spec == 'three':
                    used_three.add(orig)
            if ns and spec == 'three':
                three_ns[f] = ns
        if f in three_ns:
            for name in set(re.findall(re.escape(three_ns[f]) + r'\.([\w$]+)', strip_code(code))):
                if name not in three_exports:
                    ERR.append(f'{rel(f)}: {three_ns[f]}.{name} tidak ada di three')
                used_three.add(name)

    corpus = '\n'.join(read(p) for p in sorted(corpus_files))

    # 2. deprecated / removed
    deprecated = {}
    for msg in set(re.findall(r"(?:warn|warnOnce|console\.warn)\(\s*['\"`]([^'\"`]*(?:deprecated|removed)[^'\"`]*)", corpus)):
        m = re.match(r'(?:THREE\.)?([\w$]+):\s*(.*?)\s+(?:has been|is|was)\s+(?:deprecated|removed)', msg)
        if not m:
            continue
        owner, subject = m.groups()
        meth = re.match(r'\.([\w$]+)\(?\)?', subject)
        if meth:
            deprecated['.' + meth.group(1)] = msg
        elif re.fullmatch(r'[A-Z][\w$]*', subject):
            deprecated[subject] = msg
        else:
            deprecated[owner] = msg
    stripped = {f: strip_code(read(f)) for f in src_files}
    for f, code in stripped.items():
        for key, msg in deprecated.items():
            if key.startswith('.'):
                if re.search(re.escape(key) + r'\s*\(', code):
                    WARN.append(f'{rel(f)}: memakai {key}() — three: "{msg[:90]}"')
            elif key in used_three and re.search(r'\b' + re.escape(key) + r'\b', code):
                ERR.append(f'{rel(f)}: memakai {key} — three: "{msg[:90]}"')

    # 3. member yang dikenal
    # hanya identifier dari KODE three (komentar & string dibuang), agar API yang sudah dihapus
    # tetapi masih disebut di komentar/pesan peringatan tidak dianggap ada.
    known = set(re.findall(r'[\w$]+', strip_code(corpus)))
    data_files = sorted(glob.glob(os.path.join(ROOT, 'data', '**', '*.json'), recursive=True))
    datas = {}
    for p in data_files:
        datas[p] = json.loads(read(p))
        known |= set(re.findall(r'"([\w$]+)"\s*:', read(p)))
    for code in stripped.values():
        known |= set(re.findall(r'(?:this\.|#)([\w$]+)\s*=(?!=)', code))
        known |= set(re.findall(r'window\.([\w$]+)\s*=(?!=)', code))
        known |= set(re.findall(r'userData\.([\w$]+)\s*=(?!=)', code))  # konvensi userData milik proyek
        known |= set(re.findall(r'\b(?:const|let|var)\s+([\w$]+)', code))
        known |= set(re.findall(r'^\s*(?:static\s+|get\s+|set\s+|async\s+)?#?([\w$]+)\s*\([^)]*\)\s*\{', code, re.M))
        known |= set(re.findall(r'([\w$]+)\s*:', code))
        known |= set(re.findall(r'export\s+(?:class|function|const)\s+([\w$]+)', code))
    allow = set()
    if os.path.exists(ALLOWLIST):
        allow = {l.split('#')[0].strip() for l in read(ALLOWLIST).splitlines()} - {''}
    unknown = {}
    for f, code in stripped.items():
        for name in re.findall(r'(?<=[\w$\)\]])\??\.(?!\.)([A-Za-z_$][\w$]*)', code):
            if name not in known and name not in allow:
                unknown.setdefault(name, set()).add(rel(f))
    for name, files in sorted(unknown.items()):
        ERR.append(f'member tidak dikenal ".{name}" di {", ".join(sorted(files))} (bukan API three/three-vrm/kode/data; bila API web sah, verifikasi lalu tambahkan ke tools/js_allowlist.txt)')

    # 4. config <-> three & kode
    cfg = {os.path.splitext(os.path.basename(p))[0]: d for p, d in datas.items() if os.sep + 'config' + os.sep in p}
    removed_names = {k for k, v in deprecated.items() if 'removed' in v or 'deprecated' in v}
    def three_const(value, suffix, where):
        name = f'{value}{suffix}'
        if name not in three_exports:
            ERR.append(f'config {where}: {name} tidak ada di three')
        elif name in removed_names:
            ERR.append(f'config {where}: {name} deprecated/removed di three versi ini')
    r = cfg.get('render')
    if r:
        three_const(r['outputColorSpace'], 'ColorSpace', 'render.outputColorSpace')
        three_const(r['toneMapping'], 'ToneMapping', 'render.toneMapping')
        three_const(r['shadows']['type'], 'ShadowMap', 'render.shadows.type')
    mouse = re.search(r'const MOUSE = \{([^}]*)\}', corpus)
    mouse_keys = set(re.findall(r'([A-Z]+)\s*:', mouse.group(1))) if mouse else set()
    easing_src = read(os.path.join(SRC, 'core', 'easing.js'))
    easings = set(re.findall(r'^\s{2}([\w$]+):', easing_src, re.M))
    cam = cfg.get('camera')
    if cam:
        for btn, act in cam['freeCamera']['mouseButtons'].items():
            if btn not in mouse_keys or act not in mouse_keys:
                ERR.append(f'config camera.freeCamera.mouseButtons: {btn}->{act} bukan anggota MOUSE three')
        if cam['defaultShot'] not in cam['shots']:
            ERR.append('config camera.defaultShot tidak ada di shots')
        if cam['blend']['easing'] not in easings:
            ERR.append(f'config camera.blend.easing tidak dikenal: {cam["blend"]["easing"]}')
        camera_src = read(os.path.join(SRC, 'core', 'camera.js'))
        solvers = set(re.findall(r"solver === '([\w]+)'", camera_src)) | set(re.findall(r"solver !== '([\w]+)'", camera_src))
        need = {'framing': {'focalLength', 'span', 'fill', 'headroom', 'elevation', 'azimuth', 'fitWidth'},
                'over_shoulder': {'focalLength', 'behind', 'side', 'up', 'lookAt', 'shoulder'},
                'pov': {'focalLength', 'forward', 'lookDistance'}}
        for name, shot in cam['shots'].items():
            if shot.get('solver') not in solvers:
                ERR.append(f'config camera.shots.{name}: solver tidak dikenal kode ({shot.get("solver")})')
            missing = need.get(shot.get('solver'), set()) - set(shot)
            if missing:
                ERR.append(f'config camera.shots.{name}: field hilang {sorted(missing)}')
    lit = cfg.get('lighting')
    if lit:
        presets = lit['presets']
        if lit['default'] not in presets:
            ERR.append('config lighting.default tidak ada di presets')
        for name, p in presets.items():
            if p.get('base') and p['base'] not in presets:
                ERR.append(f'config lighting.{name}: base tidak ada ({p["base"]})')
            for k in ('background', 'hemisphere'):
                if k not in p and not p.get('base'):
                    ERR.append(f'config lighting.{name}: "{k}" wajib')
            if p.get('fog') and p['fog'].get('type') not in ('exp2', 'linear'):
                ERR.append(f'config lighting.{name}: jenis kabut tidak dikenal')
            ids = [x['id'] for x in p.get('practicals', [])]
            if len(ids) != len(set(ids)):
                ERR.append(f'config lighting.{name}: id lampu praktis ganda')
            for x in p.get('practicals', []):
                if x.get('type') not in ('point', 'spot'):
                    ERR.append(f'config lighting.{name}: jenis lampu praktis tidak dikenal ({x.get("type")})')
            for path, val in walk(p):
                if isinstance(val, str) and val.startswith('#') and not re.fullmatch(r'#[0-9a-fA-F]{6}', val):
                    ERR.append(f'config lighting.{name}{path}: warna tidak valid {val}')
    dev = cfg.get('dev')
    if dev and cam and lit:
        sb = dev['sandbox']
        for s in list(sb['keys']['shots'].values()) + sb.get('groupShots', []):
            if s not in cam['shots']:
                ERR.append(f'config dev.sandbox: shot tidak dikenal {s}')
        for s in sb['lightingCycle']:
            if s not in lit['presets']:
                ERR.append(f'config dev.sandbox.lightingCycle: preset tidak ada {s}')
        if sb['moveDemo'].get('easing') not in easings:
            ERR.append('config dev.sandbox.moveDemo.easing tidak dikenal')
        moves = set(re.findall(r"mv\.type === '(\w+)'", camera_src))
        if sb['moveDemo']['type'] not in moves:
            ERR.append(f'config dev.sandbox.moveDemo.type tidak didukung kode: {sb["moveDemo"]["type"]}')
        # bentrok tombol antar-config
        bound = {}
        for where, keys in (('camera', cam['freeCamera']['keys']), ('dev', sb['keys'])):
            for action, codes in keys.items():
                if isinstance(codes, dict):
                    pairs = [(f'{action}.{v}', [c]) for c, v in codes.items()]
                else:
                    pairs = [(action, codes)]
                for act, cs in pairs:
                    for c in cs:
                        if c in bound and bound[c] != f'{where}.{act}':
                            ERR.append(f'tombol {c} bentrok: {bound[c]} dan {where}.{act}')
                        bound[c] = f'{where}.{act}'

    # 5. aturan kode
    story_terms = set()
    for p, d in datas.items():
        if os.sep + 'config' + os.sep in p:
            continue
        for path, val in walk(d):
            key = path.rsplit('.', 1)[-1].split('[')[0]
            if key in ('id', 'name', 'title', 'titleLine', 'aliases', 'location', 'speaker') and isinstance(val, str) and len(val) >= 3:
                story_terms.add(val)
    for f in src_files:
        raw = read(f)
        for term in sorted(story_terms):
            if re.search(r'(?<![\w-])' + re.escape(term) + r'(?![\w-])', raw):
                ERR.append(f'{rel(f)}: konten cerita "{term}" tertulis di kode (harus dari JSON)')
        for m in re.findall(r'[\'"`](/?data/[^\'"`]*)[\'"`]', raw):
            if '*' not in m:
                ERR.append(f'{rel(f)}: rujukan file data manual "{m}" (pakai glob otomatis)')
        if re.search(r'[\'"`]ep-\d', raw):
            ERR.append(f'{rel(f)}: rujukan episode manual di kode')
        for m in re.findall(r'(#[0-9a-fA-F]{6}\b|0x[0-9a-fA-F]{6}\b)', strip_code(raw)):
            WARN.append(f'{rel(f)}: literal warna {m} di kode (desain sebaiknya di JSON)')

    print(f'file kode {len(src_files)}, import three {len(used_three)}, modul korpus {len(corpus_files)}, '
          f'pesan deprecated three {len(deprecated)}, istilah cerita dicek {len(story_terms)}')
    for m in WARN:
        print('WARN ', m)
    for m in ERR:
        print('ERROR', m)
    print('HASIL:', 'GAGAL' if ERR else 'LULUS', f'({len(ERR)} error, {len(WARN)} peringatan)')
    sys.exit(1 if ERR else 0)


def walk(obj, path=''):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield from walk(v, f'{path}.{k}')
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from walk(v, f'{path}[{i}]')
    else:
        yield path, obj


if __name__ == '__main__':
    main()
