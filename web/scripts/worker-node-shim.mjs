// Test-only worker transport. No browser, page, DOM or visual inspection.
import { parentPort } from 'node:worker_threads';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
globalThis.require = createRequire(import.meta.url);
globalThis.__dirname = fileURLToPath(
  new URL('../public/runtime/', import.meta.url),
);
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (url, options) =>
  String(url).startsWith('file:')
    ? new Response(await readFile(new URL(url)))
    : nativeFetch(url, options);
globalThis.self = globalThis;
globalThis.postMessage = (message, transfers) =>
  parentPort.postMessage(message, transfers);
await import('../public/engine-worker.mjs');
parentPort.on('message', (data) => globalThis.onmessage({ data }));
