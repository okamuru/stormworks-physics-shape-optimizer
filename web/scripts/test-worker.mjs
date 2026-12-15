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
        worker.off('error', reject);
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
  assert.ok(
    result.bodies.every((body) => typeof body.protectedBody === 'boolean'),
  );
  assert.ok(progress.some((event) => event.id === 2 && event.percent === 100));
  const scores = result.runtime.scoreCalls;
  const output = await request(3, 'export', { excluded: [] });
  assert.ok(output.data instanceof Uint8Array);
  assert.ok(new TextDecoder().decode(output.data).includes('<vehicle'));
  const cleaned = await request(31, 'paint', {
    name: 'demo.xml',
    excluded: [],
  });
  assert.ok(cleaned.saved > 0);
  assert.equal(cleaned.name, 'demo_paint.xml');
  assert.equal(cleaned.input, output.data.length);
  assert.equal(output.data.length - cleaned.data.length, cleaned.saved);
  const locked = await request(32, 'paint', {
    name: 'demo.xml',
    excluded: [0],
  });
  assert.equal(locked.saved, 0);
  assert.deepEqual(
    (await request(33, 'export', { excluded: [] })).data,
    output.data,
  );
  const def = new TextEncoder().encode(
    '<definition type="0"><voxels><voxel flags="1"><position/></voxel></voxels><surfaces>' +
      [4, 5, 2, 3, 1, 0]
        .map(
          (i) => `<surface orientation="${i}" shape="1"><position/></surface>`,
        )
        .join('') +
      '</surfaces></definition>',
  );
  await request(34, 'definitions', {
    files: [{ name: '01_block.xml', data: def.buffer }],
  });
  const raw =
    '<vehicle data_version="3"><bodies><body><components><c><o bc="AA0000" sc="6,123456,123456,123456,123456,123456,123456"><vp/></o></c><c d="missing"><o><vp x="4"/></o></c></components></body></bodies></vehicle>';
  const solo = await request(35, 'paint', {
    name: 'solo.xml',
    data: new TextEncoder().encode(raw).buffer,
  });
  assert.equal(
    new TextDecoder().decode(solo.data),
    raw.replace('AA0000', '123456').replace(',123456'.repeat(6), ''),
  );
  await assert.rejects(request(36, 'export'), /Analyze a vehicle first/);
  // A failed physics analysis must not prevent paint-only export on the same vehicle.
  await assert.rejects(
    request(37, 'analyze', {
      name: 'solo.xml',
      data: new TextEncoder().encode(raw).buffer,
      mode: 'standard',
    }),
    /component definition not found/,
  );
  const recoveredPaint = await request(38, 'paint', {
    name: 'solo.xml',
    data: new TextEncoder().encode(raw).buffer,
  });
  assert.deepEqual(recoveredPaint.data, solo.data);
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
