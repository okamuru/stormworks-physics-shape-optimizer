import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';

let worker;
try {
  worker = new Worker(new URL('./worker-node-shim.mjs', import.meta.url));
  const progress = [];
  function request(id, action, payload = {}) {
    return new Promise((resolve, reject) => {
      const onMessage = (message) => {
        if (message.id !== id) return;
        if (message.event === 'progress') {
          progress.push(message);
          return;
        }
        worker.off('message', onMessage);
        if (message.error) reject(new Error(message.error));
        else resolve(message.result);
      };
      worker.on('message', onMessage);
      worker.once('error', reject);
      worker.postMessage({ id, action, payload });
    });
  }
  assert.equal((await request(1, 'init')).ready, true);
  const result = await request(2, 'analyze', { demo: true, mode: 'standard' });
  assert.equal(result.components, 7);
  assert.ok(result.bodies.every((body) => typeof body.protectedBody === 'boolean'));
  assert.ok(progress.some((event) => event.id === 2 && event.percent === 100));
  const scores = result.runtime.scoreCalls;
  const output = await request(3, 'export', { excluded: [] });
  assert.ok(output.data instanceof Uint8Array);
  assert.ok(new TextDecoder().decode(output.data).includes('<vehicle'));
  await assert.rejects(
    request(4, 'definitions', {
      files: [{ name: '../bad.xml', data: new ArrayBuffer(0) }],
    }),
    /Invalid file name/,
  );
  await assert.rejects(request(5, 'definitions', { files: [] }), /01_block/);
  await assert.rejects(
    request(6, 'analyze', { demo: true, mode: 'not-a-mode' }),
    /Invalid search mode/,
  );
  const recovery = await request(7, 'analyze', { demo: true, mode: 'deep' });
  assert.equal(recovery.current, result.current);
  assert.ok(recovery.runtime.scoreCalls > scores);
  const stopped = new Promise((resolve, reject) => {
    worker.on('message', (message) => {
      if (message.id === 8 && message.event === 'progress')
        worker.terminate().then(resolve, reject);
    });
    worker.postMessage({
      id: 8,
      action: 'analyze',
      payload: { demo: true, mode: 'thorough' },
    });
  });
  await stopped;
  console.log(
    'Worker tests passed: progress routing, transfer, invalid files/modes, recovery, terminate during analysis.',
  );
} catch (error) {
  console.error(String(error.message));
  process.exitCode = 1;
} finally {
  await worker?.terminate();
}
