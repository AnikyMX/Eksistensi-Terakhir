import './style.css';
import { loadRegistry } from './core/data.js';
import { App } from './core/app.js';
import { Sandbox } from './dev/sandbox.js';

const container = document.getElementById('app');

try {
  const registry = loadRegistry();
  const app = new App(container, registry);
  const sandbox = new Sandbox(app);
  app.start();
  window.__ET = { ready: true, app, sandbox, registry, models: null, modelError: null };
  sandbox.ready.then((models) => (window.__ET.models = models)).catch((e) => {
    console.error(e);
    window.__ET.modelError = String(e);
  });
} catch (err) {
  console.error(err);
  const pre = document.createElement('pre');
  pre.className = 'boot-error';
  pre.textContent = `Gagal memulai: ${err.message}`;
  container.replaceChildren(pre);
  window.__ET = { ready: false, error: String(err) };
}
