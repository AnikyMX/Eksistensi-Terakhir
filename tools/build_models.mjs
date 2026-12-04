// Bangun model VRM dari desain JSON -> public/models/<id>.vrm + public/models/index.json (manifest otomatis).
// Pemakaian: node tools/build_models.mjs [id ...]   (tanpa id = semua desain)
// Butuh Playwright (Chromium). Alternatif manual: buka /tools/vrm-builder.html di `npm run dev`, tombol "Unduh .vrm".
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright tidak ditemukan. Pasang Playwright + Chromium, atau pakai /tools/vrm-builder.html (tombol "Unduh .vrm").');
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'models');
const only = process.argv.slice(2);

const server = await createServer({ root, logLevel: 'error', server: { port: 0 } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let failed = false;
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(new URL('tools/vrm-builder.html', base).href);
  await page.waitForFunction(() => window.__builder?.ready, null, { timeout: 60000 });
  const designs = await page.evaluate(() => window.__builder.list());
  const unknown = only.filter((id) => !designs.some((d) => d.id === id));
  if (unknown.length) throw new Error(`desain tidak dikenal: ${unknown.join(', ')}`);
  const targets = only.length ? designs.filter((d) => only.includes(d.id)) : designs;
  fs.mkdirSync(outDir, { recursive: true });
  const manifestPath = path.join(outDir, 'index.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { models: {} };
  for (const d of targets) {
    const { summary, data } = await page.evaluate((id) => window.__builder.exportBase64(id), d.id);
    const file = `${d.id}.vrm`;
    fs.writeFileSync(path.join(outDir, file), Buffer.from(data, 'base64'));
    manifest.models[d.id] = { file, source: d.source, name: d.name, bytes: summary.bytes, triangles: summary.tris };
    console.log(`${file}: ${(summary.bytes / 1024).toFixed(0)} KB, ${summary.tris} segitiga, ${summary.humanBones} tulang, ekspresi ${summary.expressions.length}, ${summary.ms} ms`);
  }
  // buang entri yang desainnya sudah tidak ada atau filenya hilang
  for (const id of Object.keys(manifest.models)) {
    if (!designs.some((d) => d.id === id) || !fs.existsSync(path.join(outDir, manifest.models[id].file))) delete manifest.models[id];
  }
  manifest.note = 'Dibuat otomatis oleh tools/build_models.mjs — jangan disunting manual.';
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  if (errors.length) {
    failed = true;
    console.error('Error di halaman builder:\n' + errors.join('\n'));
  }
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
