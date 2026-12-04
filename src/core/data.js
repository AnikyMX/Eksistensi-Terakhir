// Pemuat data otomatis: semua file JSON di data/ ditemukan lewat glob (tanpa daftar manual).
// Aturan umum:
//  - data/<nama>.json : setiap array berisi objek ber-`id` menjadi koleksi bernama sesuai kuncinya.
//  - data/<folder>/<file>.json : file ber-`id` menjadi item koleksi <folder>;
//    file tanpa `id` disimpan sebagai dokumen <folder>/<file> (mis. config/render).
const files = import.meta.glob('/data/**/*.json', { eager: true, import: 'default' });

const isRecordArray = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x === 'object' && 'id' in x);

export class Registry {
  constructor(sources) {
    this.collections = new Map();
    this.documents = new Map();
    this.sources = Object.keys(sources).sort();
    for (const path of this.sources) this.#ingest(path, sources[path]);
    for (const [name, map] of this.collections) this.collections.set(name, sortItems(map));
  }

  #ingest(path, json) {
    const rel = path.replace(/^\/data\//, '').replace(/\.json$/, '');
    const parts = rel.split('/');
    if (parts.length === 1) {
      for (const [key, value] of Object.entries(json)) {
        if (isRecordArray(value)) for (const item of value) this.#add(key, item, rel);
      }
      return;
    }
    const [folder, ...rest] = parts;
    if (json && typeof json === 'object' && 'id' in json) this.#add(folder, json, rel);
    else {
      if (!this.documents.has(folder)) this.documents.set(folder, new Map());
      this.documents.get(folder).set(rest.join('/'), json);
    }
  }

  #add(collection, item, source) {
    if (!this.collections.has(collection)) this.collections.set(collection, new Map());
    const map = this.collections.get(collection);
    if (map.has(item.id)) throw new Error(`id ganda "${item.id}" di koleksi "${collection}" (${source})`);
    map.set(item.id, item);
  }

  list(collection) {
    return [...(this.collections.get(collection)?.values() ?? [])];
  }

  get(collection, id) {
    const item = this.collections.get(collection)?.get(id);
    if (!item) throw new Error(`tidak ditemukan: ${collection}/${id}`);
    return item;
  }

  find(id) {
    for (const [collection, map] of this.collections) if (map.has(id)) return { collection, item: map.get(id) };
    return null;
  }

  doc(folder, name) {
    const d = this.documents.get(folder)?.get(name);
    if (!d) throw new Error(`dokumen tidak ditemukan: data/${folder}/${name}.json`);
    return d;
  }

  config(name) {
    return this.doc('config', name);
  }

  summary() {
    const parts = [];
    for (const [name, map] of this.collections) parts.push(`${name} ${map.size}`);
    for (const [name, map] of this.documents) parts.push(`${name} ${map.size}`);
    return parts.join(' · ');
  }
}

// Urutkan dengan `number` bila ada (mis. episode), selain itu pertahankan urutan file.
function sortItems(map) {
  const items = [...map.values()];
  if (!items.every((i) => typeof i.number === 'number')) return map;
  return new Map(items.sort((a, b) => a.number - b.number).map((i) => [i.id, i]));
}

export function loadRegistry() {
  return new Registry(files);
}
