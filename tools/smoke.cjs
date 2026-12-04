// Uji jalan (smoke test) build produksi di Chromium headless.
// Pemakaian: node tools/smoke.cjs <url> [folderScreenshot] [langkah...]
//   langkah: "key:<KeyboardEvent.code>", "wait:<ms>", "shot:<nama>"
// Gagal (exit 1) bila: aplikasi tidak siap, model gagal dimuat, ada error konsol/halaman, atau frame tidak berjalan.
const { chromium } = require('playwright');

(async () => {
  const [url = 'http://localhost:4173/', outDir = '.', ...steps] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  // Pesan driver GL milik Chromium (mis. 'GPU stall due to ReadPixels' saat screenshot) bukan berasal dari aplikasi.
  const isDriverNoise = (text) => /GL Driver Message/.test(text);
  page.on('console', (m) => {
    if ((m.type() === 'error' || m.type() === 'warning') && !isDriverNoise(m.text())) errors.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(url);
  await page.waitForFunction(() => window.__ET && 'ready' in window.__ET, null, { timeout: 15000 });
  const ready = await page.evaluate(() => window.__ET.ready);
  // tunggu model VRM tokoh selesai dimuat (atau gagal)
  if (ready) await page.waitForFunction(() => window.__ET.models || window.__ET.modelError, null, { timeout: 60000 });
  const modelError = await page.evaluate(() => window.__ET.modelError);
  if (modelError) errors.push(`modelError: ${modelError}`);
  const f0 = await page.evaluate(() => window.__ET.app?.frameCount ?? 0);
  await page.waitForTimeout(500);
  const f1 = await page.evaluate(() => window.__ET.app?.frameCount ?? 0);
  for (const step of steps) {
    const [kind, arg] = step.split(':');
    if (kind === 'key') await page.keyboard.press(arg);
    else if (kind === 'wait') await page.waitForTimeout(Number(arg));
    else if (kind === 'shot') await page.screenshot({ path: `${outDir}/${arg}.png` });
  }
  const info = await page.evaluate(() => {
    const a = window.__ET.app;
    return a && { mode: a.cameraRig.mode, light: a.lighting.name, frames: a.frameCount, canvas: [a.renderer.domElement.width, a.renderer.domElement.height], models: window.__ET.models };
  });
  console.log(JSON.stringify({ ready, framesAdvanced: f1 > f0, info, errors }, null, 1));
  await browser.close();
  process.exit(ready && f1 > f0 && errors.length === 0 ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
