import { loadPyodide } from './runtime/pyodide.mjs';
import { createEngine } from './engine-runtime.mjs';

let engine;
let busy = false;
let activeId;
async function bytes(url) {
  const response = await fetch(new URL(url, import.meta.url));
  if (!response.ok)
    throw new Error(`Engine download failed (${response.status})`);
  return response.arrayBuffer();
}
self.onmessage = async ({ data: message }) => {
  const { id, action, payload = {} } = message;
  if (busy) {
    self.postMessage({ id, error: 'Analysis is already running' });
    return;
  }
  busy = true;
  activeId = id;
  try {
    if (!engine) {
      const [archive, wasm] = await Promise.all([
        bytes('./runtime/spso-engine.zip'),
        bytes('./runtime/swphysics_native.wasm'),
      ]);
      engine = await createEngine({
        loadPyodide,
        indexURL: new URL('./runtime/', import.meta.url).href,
        archive,
        wasm,
        onProgress: (percent, message) =>
          self.postMessage({
            id: activeId,
            event: 'progress',
            percent,
            message,
          }),
      });
    }
    let result;
    if (action === 'init') result = { ready: true };
    else if (action === 'definitions')
      result = await engine.definitions(payload.files || [], payload.archive);
    else if (action === 'analyze') {
      if (payload.demo) engine.demo();
      else engine.vehicle(payload.name, payload.data, payload.packages);
      result = engine.analyze(
        payload.demo ? 'demo.xml' : payload.name,
        payload.mode,
        !!payload.demo,
      );
    } else if (action === 'paint') {
      if (payload.data) engine.vehicle(payload.name, payload.data, payload.packages);
      result = engine.paint(payload.name, payload.excluded);
    } else if (action === 'export') {
      result = engine.export(payload.excluded);
    } else throw new Error('Unknown operation');
    const transfers = result.data ? [result.data.buffer] : [];
    self.postMessage({ id, result }, transfers);
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) });
  } finally {
    busy = false;
  }
};
