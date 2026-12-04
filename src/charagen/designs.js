// Daftar desain model yang bisa dibangun: manekin uji (charagen.testModels) dan tokoh
// yang sudah punya desain model (characters[].model). Tanpa daftar manual.
export function listDesigns(registry) {
  const cfg = registry.config('charagen');
  const out = [];
  for (const [id, design] of Object.entries(cfg.testModels)) out.push({ id, name: design.name ?? id, source: 'uji', design });
  for (const c of registry.list('characters')) {
    if (c.model) out.push({ id: c.id, name: c.name, source: 'tokoh', design: c.model });
  }
  return out;
}
