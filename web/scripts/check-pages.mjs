import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = 'dist/client';
const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
const html = readFileSync(join(root, 'index.html'), 'utf8');
assert(html.includes('<title>SPSO</title>'));
assert(html.includes('Stormworks Physics Shape Optimizer</h1>'));
for (const id of ['physics', 'paint']) {
  assert(html.includes(`aria-controls="${id}-panel"`));
  assert(html.includes(`aria-labelledby="${id}-tab"`));
}
for (const match of html.matchAll(/(?:src|href)="(\/[^"\s]+)"/g)) {
  const url = match[1];
  assert(url.startsWith(`${base}/`), `Asset outside deployment path: ${url}`);
  const file = decodeURIComponent(url.slice(base.length + 1).split(/[?#]/)[0]);
  assert(existsSync(join(root, file)), `Missing asset: ${file}`);
}
for (const file of ['engine-worker.mjs', 'engine-runtime.mjs', 'runtime/pyodide.mjs',
  'runtime/pyodide.asm.wasm', 'runtime/python_stdlib.zip', 'runtime/spso-engine.zip',
  'runtime/swphysics_native.wasm', 'spso-logo.png', 'favicon.ico', 'source.zip', 'LICENSE.txt']) {
  assert(existsSync(join(root, file)), `Missing runtime/source asset: ${file}`);
}
console.log(`Deployment asset checks passed for ${base || '/'}`);
