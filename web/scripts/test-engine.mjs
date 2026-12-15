import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPyodide } from 'pyodide';
import { createEngine } from '../public/engine-runtime.mjs';

process.on('uncaughtException', (error) => {
  console.error(String(error.message));
  process.exit(1);
});
process.on('unhandledRejection', (error) => {
  console.error(String(error?.message || error));
  process.exit(1);
});

const web = fileURLToPath(new URL('../', import.meta.url));
const engine = await createEngine({
  loadPyodide,
  indexURL: resolve(web, 'node_modules/pyodide') + '/',
  archive: await readFile(resolve(web, 'public/runtime/spso-engine.zip')),
  wasm: await readFile(resolve(web, 'public/runtime/swphysics_native.wasm')),
  onProgress: (percent, message) => {
    if (percent % 20 === 0) console.log(percent, message);
  },
});

for (const name of ['test_native_merge', 'test_native_merge_abi_v3']) {
  engine.python.FS.writeFile(
    '/engine/' + name + '.py',
    new Uint8Array(
      await readFile(resolve(web, 'scripts/fixtures/' + name + '.py')),
    ),
  );
}
engine.python.runPython(`
import unittest, gc
from swphysics.surface_graph import _SearchEdgeContainer, _insert_search_edge, _remove_search_edge

class FlooderEdgeTests(unittest.TestCase):
    def test_removed_edges_do_not_retain_the_rest_of_the_walk(self):
        ring = _SearchEdgeContainer()
        first = last = _insert_search_edge(ring, None, ((0, 0, 0), 0))
        for i in range(1, 10001):
            last = _insert_search_edge(ring, last, ((i, 0, 0), 0))
        # Keep the first edge alive like a local in the surface crawl.
        # A stale next link would retain a chain of thousands of removed edges.
        for i in range(10000):
            edge = ring.first
            self.assertEqual(edge.key[0][0], i)
            _remove_search_edge(ring, edge)
            self.assertIsNone(edge.previous)
            self.assertIsNone(edge.next)
        self.assertIs(ring.first, last)
        self.assertIs(last.previous, last)
        self.assertIs(last.next, last)
        _remove_search_edge(ring, last)
        self.assertIsNone(ring.first)
        self.assertIsNone(last.previous)
        self.assertIsNone(last.next)
        del first

from test_native_merge import NativeMergeTests
from test_native_merge_abi_v3 import NativeMergeAbiV3Tests
import test_native_merge_abi_v3 as abi_cases
from web_native import WasmPreparedEvaluator
abi_cases.NativePreparedMergeEvaluator = WasmPreparedEvaluator
suite = unittest.TestSuite()
suite.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(FlooderEdgeTests))
for name in ('test_random_geometry_and_orders_match_python_reference',
             'test_overlap_latest_winner_matches_python_for_both_orders',
             'test_overlap_seed_plane_and_triple_winner_match_python'):
    suite.addTest(NativeMergeTests(name))
for name in ('test_singular_overlap_winner_rules_match_python_reference',
             'test_scale_shear_and_singular_use_native_binary_goldens',
             'test_random_integer_transforms_match_python_reference',
             'test_native_layer_reject_trigger_uses_only_new_planes',
             'test_grid_wedge_finalization_matches_python_rejected_shape'):
    suite.addTest(NativeMergeAbiV3Tests(name))
tested = unittest.TextTestRunner(verbosity=1).run(suite)
assert tested.wasSuccessful(), 'WASM differs from the shared geometry reference'
gc.collect()
`);
assert.equal(engine.native.stats().liveHandles, 0);

engine.demo();
let result = engine.analyze('demo.xml', 'standard', true);
assert.equal(result.components, 7);
assert.ok(result.optimized <= result.current);
assert.ok(result.runtime.scoreCalls > 0, 'Rust must actually score candidates');
let saved = engine.export([]);
assert.equal(
  engine.native.stats().scoreCalls,
  result.runtime.scoreCalls,
  'Saving must not run the search again',
);
assert.equal(saved.name, 'demo_optimized.xml');
engine.vehicle(saved.name, saved.data);
// Keep the generated definition to verify saved output independently.
const demoDefinition = engine.python.FS.readFile('/engine/demo-cube.xml');
await engine.definitions([{ name: '01_block.xml', data: demoDefinition }]);
let reloaded = engine.analyze(saved.name, 'standard', false, 1);
assert.equal(reloaded.current, result.optimized);
assert.equal(engine.native.stats().liveHandles, 0);
// The Web file picker also accepts mixed-case extensions. Verify the archive
// itself on the case-sensitive filesystem used by the browser worker.
const attachments = [
  { name: 'one.bin', data: Uint8Array.of(0, 255, 7) },
  { name: 'two.BIN', data: Uint8Array.of(1, 0, 2) },
  { name: 'three.BiN', data: Uint8Array.of(3, 5, 8) },
];
engine.vehicle('demo.xml', saved.data, attachments);
const packaged = engine.paint('demo.xml');
assert.equal(packaged.name, 'demo_paint.zip');
engine.python.runPython(`
from zipfile import ZipFile
from pathlib import Path
with ZipFile('/spso-data/work/demo_paint.zip') as z:
    assert sorted(z.namelist()) == sorted([
        'demo_paint.xml', 'demo_paint/one.bin', 'demo_paint/two.BIN', 'demo_paint/three.BiN'
    ])
    for filename in ('one.bin', 'two.BIN', 'three.BiN'):
        assert z.read('demo_paint/' + filename) == (Path('/spso-data/work/demo') / filename).read_bytes()
`);
console.log(
  JSON.stringify({
    test: 'demo-roundtrip',
    before: result.current,
    after: result.optimized,
    runtime: result.runtime,
  }),
);

// The same module runs in a browser Worker; Node only supplies local test files.
const [vehiclePath, definitionsPath, evaluationText] = process.argv.slice(2);
if (vehiclePath && definitionsPath) {
  const files = [];
  for (const name of await readdir(definitionsPath)) {
    if (name.endsWith('.xml') && !name.startsWith('._'))
      files.push({
        name,
        data: await readFile(resolve(definitionsPath, name)),
      });
  }
  await engine.definitions(files);
  const name = basename(vehiclePath);
  const source = await readFile(vehiclePath);
  const packages = [];
  const packagePath = vehiclePath.replace(/\.xml$/i, '');
  for (const name of await readdir(packagePath).catch(() => [])) {
    if (/\.bin$/i.test(name) && !name.startsWith('._'))
      packages.push({ name, data: await readFile(resolve(packagePath, name)) });
  }
  engine.vehicle(name, source, packages);
  const beforePaint = engine.native.stats().scoreCalls;
  const paintOnly = engine.paint(name);
  assert.equal(engine.native.stats().scoreCalls, beforePaint);
  result = engine.analyze(
    name,
    'standard',
    false,
    Number(evaluationText || 64),
  );
  saved = engine.export([]);
  const scoreCount = engine.native.stats().scoreCalls;
  const painted = engine.paint(name);
  if (painted.name.endsWith('.xml'))
    assert.deepEqual(painted.data, paintOnly.data);
  assert.equal(engine.native.stats().scoreCalls, scoreCount);
  assert.equal(painted.input, source.length);
  if (painted.name.endsWith('.xml')) {
    assert.equal(painted.input - painted.saved, painted.data.length);
    const lockedPaint = engine.paint(
      name,
      result.bodies.map((body) => body.index),
    );
    assert.deepEqual(Buffer.from(lockedPaint.data), source);
  }
  console.log('Paint-only savings:', painted.saved);
  const allExcluded = engine.export(result.bodies.map((body) => body.index));
  if (allExcluded.name.endsWith('.xml'))
    assert.deepEqual(Buffer.from(allExcluded.data), source);
  if (saved.name.endsWith('.xml')) {
    engine.vehicle(saved.name, saved.data, packages);
    reloaded = engine.analyze(saved.name, 'standard', false, 1);
    assert.equal(reloaded.current, result.optimized);
  }
  assert.equal(engine.native.stats().liveHandles, 0);
  console.log(
    JSON.stringify({
      test: 'vehicle-roundtrip',
      name,
      current: result.current,
      optimized: result.optimized,
      components: result.components,
      seconds: result.seconds,
      bodies: result.bodies.map(({ index, current, optimized, fill }) => ({
        index,
        current,
        optimized,
        fill,
      })),
      runtime: result.runtime,
      outputBytes: saved.data.byteLength,
      warnings: result.warnings,
    }),
  );
}
