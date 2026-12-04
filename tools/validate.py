#!/usr/bin/env python3
"""Validasi data/ <-> teks novel (cross-reference).

Pemakaian:
  python3 tools/validate.py [--novel-dir DIR] [--episode ep-01]

Tanpa teks novel, hanya cek struktur & referensi antar-JSON.
Dengan teks novel: judul, penanda akhir, cakupan adegan, dialog verbatim,
cakupan semua kutipan & narasi, emoji sebagai isyarat, alias tokoh.
Exit code 1 bila ada ERROR. Tidak pernah mencetak isi novel.
"""
import argparse, glob, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EMOJI = re.compile('[\U0001F000-\U0001FAFF☀-➿⬀-⯿️‍←-⇿]')
LINE_TYPES = {'dialogue', 'narration', 'sfx', 'effect'}
TEXT_KEYS = {'text', 'tag', 'action', 'desc', 'title', 'titleLine', 'name', 'note'}


def emojis_of(s):
    out, buf = [], ''
    for ch in s:
        if EMOJI.match(ch):
            if ch in '‍️':
                buf += ch
                continue
            if buf and not buf.endswith('‍'):
                out.append(buf)
                buf = ''
            buf += ch
        elif buf:
            out.append(buf)
            buf = ''
    if buf:
        out.append(buf)
    return out


def strip(s):
    return re.sub(r'\s+', ' ', EMOJI.sub('', s)).strip()


def segments(line):
    segs = []
    for p in re.split(r'("[^"]*"|“[^”]*”)', line):
        if not p:
            continue
        q = p[0] in '"“'
        segs.append({'k': 'Q' if q else 'T', 'text': strip(p[1:-1] if q else p), 'emoji': emojis_of(p)})
    return [s for s in segs if s['text']]


class Report:
    def __init__(self):
        self.err, self.warn = [], []

    def e(self, m):
        self.err.append(m)

    def w(self, m):
        self.warn.append(m)


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def walk_strings(obj, path=''):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield from walk_strings(v, f'{path}.{k}')
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from walk_strings(v, f'{path}[{i}]')
    elif isinstance(obj, str):
        yield path, obj


def as_list(x):
    return x if isinstance(x, list) else [x]


def check_data(R):
    chars = load(os.path.join(ROOT, 'data', 'characters.json'))
    locs = load(os.path.join(ROOT, 'data', 'locations.json'))
    cids = [c['id'] for c in chars['characters']]
    eids = [e['id'] for e in chars.get('entities', [])]
    lids = [l['id'] for l in locs['locations']]
    for name, ids in (('karakter', cids), ('entitas', eids), ('lokasi', lids)):
        dup = {i for i in ids if ids.count(i) > 1}
        if dup:
            R.e(f'id {name} ganda: {sorted(dup)}')
    if set(cids) & set(eids):
        R.e(f'id karakter bentrok dengan entitas: {sorted(set(cids) & set(eids))}')
    alias_owner = {}
    for c in chars['characters']:
        for a in c.get('aliases', []):
            if a.lower() in alias_owner and alias_owner[a.lower()] != c['id']:
                R.e(f"alias '{a}' dipakai {alias_owner[a.lower()]} dan {c['id']}")
            alias_owner[a.lower()] = c['id']
    for g in chars.get('groups', []):
        for m in g['members']:
            if m not in cids:
                R.e(f"grup {g['id']}: anggota tak dikenal {m}")
    for root, label in ((chars, 'characters.json'), (locs, 'locations.json')):
        for p, s in walk_strings(root):
            if EMOJI.search(s):
                R.e(f'{label}{p}: mengandung emoji')
    return chars, locs, set(cids), set(eids), set(lids)


def check_episode(R, ep, chars, locs, cids, eids, lids, novel_dir):
    tag = ep['id']
    ids = cids | eids
    who_ok = ids | {'all', 'extras'}
    scene_ids, line_ids = set(), set()
    for k in ('cast',):
        for c in ep.get(k, []):
            if c not in cids:
                R.e(f'{tag}: cast tak dikenal {c}')
    for e in ep.get('entities', []):
        if e not in eids:
            R.e(f'{tag}: entitas tak dikenal {e}')
    for l in ep.get('locations', []):
        if l not in lids:
            R.e(f'{tag}: lokasi tak dikenal {l}')
    if ep.get('narrator') not in cids:
        R.e(f'{tag}: narator tak dikenal')
    for st in ep.get('characterStates', []):
        for c in as_list(st['character']):
            if c not in cids:
                R.e(f'{tag}: characterStates tokoh tak dikenal {c}')
    for p, s in walk_strings(ep):
        key = p.rsplit('.', 1)[-1].split('[')[0]
        if key in TEXT_KEYS and EMOJI.search(s):
            R.e(f'{tag}{p}: teks mengandung emoji')
    used_locs, prev_to = set(), None
    for sc in ep['scenes']:
        sid = sc['id']
        if sid in scene_ids:
            R.e(f'{tag}: id adegan ganda {sid}')
        scene_ids.add(sid)
        if sc['location'] not in lids:
            R.e(f'{tag}/{sid}: lokasi tak dikenal {sc["location"]}')
        used_locs.add(sc['location'])
        for c in sc.get('cast', []) + sc.get('background', []):
            if c not in cids:
                R.e(f'{tag}/{sid}: tokoh tak dikenal {c}')
        for e in sc.get('entities', []):
            if e not in eids:
                R.e(f'{tag}/{sid}: entitas tak dikenal {e}')
        for b in sc.get('blocking', []):
            for c in as_list(b['character']):
                if c not in who_ok:
                    R.e(f'{tag}/{sid}: blocking tokoh tak dikenal {c}')
        lo, hi = sc['src']['from'], sc['src']['to']
        if prev_to is not None and lo != prev_to + 1:
            R.e(f'{tag}/{sid}: rentang baris tidak bersambung ({prev_to} -> {lo})')
        prev_to = hi
        last_src = lo
        for ln in sc['lines']:
            lid = ln['id']
            if lid in line_ids:
                R.e(f'{tag}: id baris ganda {lid}')
            line_ids.add(lid)
            if ln['type'] not in LINE_TYPES:
                R.e(f'{lid}: tipe tak dikenal {ln["type"]}')
            if not lo <= ln['src'] <= hi:
                R.e(f'{lid}: src {ln["src"]} di luar rentang adegan {lo}-{hi}')
            if ln['src'] < last_src:
                R.e(f'{lid}: urutan src mundur')
            last_src = ln['src']
            if ln['type'] in ('dialogue', 'narration'):
                if ln.get('speaker') not in ids:
                    R.e(f'{lid}: speaker tak dikenal {ln.get("speaker")}')
                if not ln.get('text'):
                    R.e(f'{lid}: teks kosong')
            if ln['type'] == 'narration' and ln.get('speaker') != ep['narrator']:
                R.e(f'{lid}: narasi bukan oleh narator')
            for t in as_list(ln.get('target', [])):
                if t not in who_ok:
                    R.e(f'{lid}: target tak dikenal {t}')
            for a in ln.get('actions', []):
                for c in as_list(a['character']):
                    if c not in who_ok:
                        R.e(f'{lid}: aksi tokoh tak dikenal {c}')
            if ln['type'] == 'sfx' and ln.get('source') and ln['source'] not in ids:
                R.e(f'{lid}: sumber sfx tak dikenal {ln["source"]}')
            if ln['type'] == 'effect' and ln.get('target') and ln['target'] not in ids:
                R.e(f'{lid}: target efek tak dikenal {ln["target"]}')
            if ln['type'] == 'effect' and not ln.get('effect'):
                R.e(f'{lid}: efek tanpa nama')
            if ln['type'] == 'sfx' and not ln.get('sound'):
                R.e(f'{lid}: sfx tanpa id suara')
    if used_locs - set(ep.get('locations', [])):
        R.e(f'{tag}: lokasi adegan tidak tercantum di daftar episode: {sorted(used_locs - set(ep["locations"]))}')
    for c in chars['characters']:
        if c['id'] in ep.get('cast', []) and not c.get('gender'):
            R.w(f'{tag}: gender {c["id"]} belum ditetapkan')

    # ---- cross-reference dengan teks novel ----
    path = os.path.join(novel_dir, ep['source']['file']) if novel_dir else None
    if not path or not os.path.exists(path):
        R.w(f'{tag}: teks novel tidak ditemukan -> cek silang novel dilewati')
        return None
    raw = open(path, encoding='utf-8').read().split('\n')
    while raw and not raw[-1].strip():
        raw.pop()
    n = len(raw)
    if ep['source']['lines'] != n:
        R.e(f'{tag}: jumlah baris novel {n} != source.lines {ep["source"]["lines"]}')
    if strip(raw[0]) != ep['titleLine']:
        R.e(f'{tag}: titleLine tidak sama dengan baris pertama novel')
    if not ep['titleLine'].endswith(ep['title']):
        R.e(f'{tag}: title bukan bagian dari titleLine')
    if emojis_of(raw[0]) != ep.get('titleCues', []):
        R.e(f'{tag}: titleCues tidak sama dengan emoji judul')
    if strip(raw[-1]) != ep['end']['text'] or ep['end']['src'] != n:
        R.e(f'{tag}: penanda akhir tidak cocok dengan baris terakhir novel')
    if ep['scenes'][0]['src']['from'] != 2 or ep['scenes'][-1]['src']['to'] != n - 1:
        R.e(f'{tag}: adegan tidak mencakup baris 2..{n - 1}')
    by_para = {}
    for sc in ep['scenes']:
        for ln in sc['lines']:
            by_para.setdefault(ln['src'], []).append(ln)
    stats = {'quotes': 0, 'segT': 0}
    for i in range(2, n):
        segs = segments(raw[i - 1])
        lines = by_para.get(i, [])
        quotes = [s['text'] for s in segs if s['k'] == 'Q']
        stats['quotes'] += len(quotes)
        dtexts = [l['text'] for l in lines if l['type'] == 'dialogue']
        for q in quotes:
            if q in dtexts:
                dtexts.remove(q)
            else:
                R.e(f'{tag}: baris {i}: ada kutipan dialog yang tidak terekstrak/tidak verbatim')
        for d in dtexts:
            R.e(f'{tag}: baris {i}: dialog JSON tidak ditemukan verbatim di novel')
        rest = [s['text'] for s in segs if s['k'] == 'T']
        stats['segT'] += len(rest)
        pieces = []
        for l in lines:
            if l['type'] == 'narration':
                pieces.append(l['text'])
            elif l['type'] == 'dialogue':
                pieces += l.get('tag', [])
            elif l['type'] == 'sfx' and l.get('text'):
                pieces.append(l['text'])
        for p in pieces:
            for k, r in enumerate(rest):
                if p in r:
                    rest[k] = r.replace(p, '', 1)
                    break
            else:
                R.e(f'{tag}: baris {i}: potongan narasi/tag tidak ditemukan verbatim')
        if any(r.strip() for r in rest):
            R.e(f'{tag}: baris {i}: ada teks narasi/tag yang belum tercakup')
        want = sorted(emojis_of(raw[i - 1]))
        got = sorted(e for l in lines for e in l.get('emoji', []))
        if want != got:
            R.e(f'{tag}: baris {i}: isyarat emoji tidak cocok ({len(got)}/{len(want)})')
        if segs and not lines:
            R.e(f'{tag}: baris {i}: tidak terpakai di adegan mana pun')
    text = '\n'.join(raw)
    for c in chars['characters']:
        if c.get('firstEpisode') != ep['number']:
            continue
        for a in c.get('aliases', []):
            if not re.search(r'\b' + re.escape(a) + r'\b', text):
                R.e(f'{tag}: alias {c["id"]}:{a} tidak ada di novel')
    for group in (chars['characters'], chars.get('entities', []), locs['locations']):
        for obj in group:
            if obj.get('firstEpisode') != ep['number']:
                continue
            for srcs in _all_src(obj):
                for s in srcs:
                    if not 1 <= s <= n:
                        R.e(f'{obj["id"]}: src {s} di luar novel {tag}')
    return stats


def _all_src(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in ('src', 'genderSrc') and isinstance(v, list):
                yield v
            else:
                yield from _all_src(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from _all_src(v)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--novel-dir', default=os.environ.get('NOVEL_DIR', os.path.join(ROOT, 'novel')))
    ap.add_argument('--episode')
    a = ap.parse_args()
    R = Report()
    chars, locs, cids, eids, lids = check_data(R)
    files = sorted(glob.glob(os.path.join(ROOT, 'data', 'episodes', 'ep-*.json')))
    if a.episode:
        files = [f for f in files if os.path.basename(f).startswith(a.episode)]
    for f in files:
        ep = load(f)
        st = check_episode(R, ep, chars, locs, cids, eids, lids, a.novel_dir)
        counts = {}
        for sc in ep['scenes']:
            for ln in sc['lines']:
                counts[ln['type']] = counts.get(ln['type'], 0) + 1
        print(f"{ep['id']}: {len(ep['scenes'])} adegan, " +
              ', '.join(f'{k} {v}' for k, v in sorted(counts.items())) +
              (f" | kutipan novel {st['quotes']}" if st else ''))
    print(f'karakter {len(cids)}, entitas {len(eids)}, lokasi {len(lids)}')
    for m in R.warn:
        print('WARN ', m)
    for m in R.err:
        print('ERROR', m)
    print('HASIL:', 'GAGAL' if R.err else 'LULUS', f'({len(R.err)} error, {len(R.warn)} peringatan)')
    sys.exit(1 if R.err else 0)


if __name__ == '__main__':
    main()
