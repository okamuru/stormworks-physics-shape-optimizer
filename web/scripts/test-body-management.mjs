import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initialBodyHistory,
  bodyManagerReducer as reduce,
  bodyRows,
  optimizedCount,
  warningLevel,
  actionTargets,
  groupEnabled,
  bodyColor,
  canManageOptimization,
} from '../lib/body-management.ts';

const ids = (set) => [...set].sort((a, b) => a - b);
const pick = (index, extra = {}) => ({ type: 'pick', index, ...extra });
const fixture = (index, props = {}) => ({
  index,
  id: String(index),
  current: 10,
  optimized: 7,
  components: 50,
  voxels: 10,
  canOptimize: true,
  protectedBody: false,
  reason: '',
  fill: 0,
  excludedComponents: 0,
  flooderExcluded: false,
  evaluations: 0,
  beforeMeshes: [],
  afterMeshes: [],
  ...props,
});

test('plain clicks select only one Body; clicking it again clears it', () => {
  let h = reduce(initialBodyHistory(), pick(1));
  h = reduce(h, pick(2));
  assert.deepEqual(ids(h.selection.selected), [2]);
  h = reduce(h, pick(2));
  assert.deepEqual(ids(h.selection.selected), []);
  assert.equal(h.selection.anchor, null);
});
test('additive clicks toggle, background with modifiers preserves selection', () => {
  let h = reduce(initialBodyHistory(), pick(1));
  h = reduce(h, pick(3, { add: true }));
  assert.deepEqual(ids(h.selection.selected), [1, 3]);
  assert.equal(reduce(h, pick(null, { add: true })), h);
  assert.equal(reduce(h, pick(null, { cycle: true })), h);
  h = reduce(h, pick(3, { add: true }));
  assert.equal(h.selection.anchor, 1);
  assert.deepEqual(ids(reduce(h, pick(null)).selection.selected), []);
});
test('Shift range follows the filtered sort order and keeps its original anchor', () => {
  const order = [5, 2, 8, 1];
  let h = reduce(initialBodyHistory(), pick(2));
  h = reduce(h, pick(1, { range: true, order }));
  assert.deepEqual(ids(h.selection.selected), [1, 2, 8]);
  assert.equal(h.selection.anchor, 2);
  h = reduce(h, pick(5, { range: true, order }));
  assert.deepEqual(ids(h.selection.selected), [2, 5]);
  h = reduce(h, pick(8, { range: true, order: [8, 1] }));
  assert.deepEqual(ids(h.selection.selected), [8]);
  assert.equal(h.selection.anchor, 8);
});
test('Ctrl+Shift adds a range without removing Bodies outside the filter', () => {
  let h = reduce(initialBodyHistory(), pick(99));
  h = reduce(h, pick(2, { add: true }));
  h = reduce(h, pick(4, { add: true, range: true, order: [2, 3, 4] }));
  assert.deepEqual(ids(h.selection.selected), [2, 3, 4, 99]);
});
test('Alt 3D selection does not toggle off the only hit', () => {
  let h = reduce(initialBodyHistory(), pick(1));
  assert.equal(reduce(h, pick(1, { cycle: true })), h);
  h = reduce(h, pick(2, { cycle: true }));
  assert.deepEqual(ids(h.selection.selected), [2]);
  h = reduce(h, pick(1, { cycle: true, add: true }));
  assert.deepEqual(ids(h.selection.selected), [1, 2]);
});
test('select filtered replaces; invert filtered preserves selection outside the filter', () => {
  let h = reduce(initialBodyHistory(), { type: 'select', ids: [1, 3, 8] });
  h = reduce(h, { type: 'select', ids: [1, 2], invert: true });
  assert.deepEqual(ids(h.selection.selected), [2, 3, 8]);
  h = reduce(h, { type: 'select', ids: [4, 5] });
  assert.deepEqual(ids(h.selection.selected), [4, 5]);
});
test('a clicked selected row targets the whole group, other rows only themselves', () => {
  let h = reduce(initialBodyHistory(), { type: 'select', ids: [1, 3] });
  assert.deepEqual(actionTargets(h.selection, 1), [1, 3]);
  assert.deepEqual(actionTargets(h.selection, 2), [2]);
  h = reduce(h, { type: 'toggle', kind: 'hidden', index: 1, eligible: [] });
  assert.deepEqual(ids(h.selection.hidden), [1, 3]);
  h = reduce(h, { type: 'toggle', kind: 'hidden', index: 2, eligible: [] });
  assert.deepEqual(ids(h.selection.hidden), [1, 2, 3]);
  assert.deepEqual(ids(h.selection.selected), [1, 3]);
});
test('mixed visibility becomes all visible no matter which selected row is clicked', () => {
  let h = reduce(initialBodyHistory(), { type: 'select', ids: [1, 2] });
  h = reduce(h, { type: 'visibility', ids: [1], visible: false });
  assert.equal(groupEnabled(h.selection.hidden, [1, 2]), null);
  for (const index of [1, 2]) {
    const next = reduce(h, {
      type: 'toggle',
      kind: 'hidden',
      index,
      eligible: [],
    });
    assert.deepEqual(ids(next.selection.hidden), []);
  }
});
test('mixed optimization becomes all included and protected Bodies stay fixed', () => {
  const bodies = [
    fixture(1),
    fixture(2),
    fixture(3, { protectedBody: true }),
    fixture(4, { canOptimize: false }),
  ];
  const eligible = bodies
    .filter(canManageOptimization)
    .map((body) => body.index);
  let h = reduce(initialBodyHistory(), { type: 'select', ids: [1, 2, 3, 4] });
  h = reduce(h, { type: 'optimization', ids: [1], optimize: false });
  assert.equal(groupEnabled(h.selection.excluded, eligible), null);
  h = reduce(h, { type: 'toggle', kind: 'excluded', index: 2, eligible });
  assert.deepEqual(ids(h.selection.excluded), []);
  h = reduce(h, { type: 'toggle', kind: 'excluded', index: 1, eligible });
  assert.deepEqual(ids(h.selection.excluded), [1, 2]);
});
test('hide / hide others / show all do not alter selection or optimization', () => {
  let h = reduce(initialBodyHistory(), { type: 'select', ids: [1, 2] });
  h = reduce(h, { type: 'optimization', ids: [1], optimize: false });
  h = reduce(h, { type: 'visibility', ids: [3, 4], visible: false });
  h = reduce(h, { type: 'visibility', ids: [1, 2], visible: false });
  h = reduce(h, { type: 'visibility', ids: [1, 2, 3, 4], visible: true });
  assert.deepEqual(ids(h.selection.selected), [1, 2]);
  assert.deepEqual(ids(h.selection.hidden), []);
  assert.deepEqual(ids(h.selection.excluded), [1]);
});
test('undo and redo restore selection anchor, visibility and exclusions', () => {
  const one = reduce(initialBodyHistory(), pick(1));
  const two = reduce(one, pick(2, { add: true }));
  const hidden = reduce(two, {
    type: 'visibility',
    ids: [1, 2],
    visible: false,
  });
  const excluded = reduce(hidden, {
    type: 'optimization',
    ids: [1, 2],
    optimize: false,
  });
  let h = reduce(excluded, { type: 'undo' });
  assert.deepEqual(h.selection, hidden.selection);
  h = reduce(h, { type: 'undo' });
  assert.deepEqual(h.selection, two.selection);
  h = reduce(h, { type: 'undo' });
  assert.deepEqual(h.selection, one.selection);
  h = reduce(h, { type: 'redo' });
  assert.deepEqual(h.selection, two.selection);
  h = reduce(h, { type: 'redo' });
  assert.deepEqual(h.selection, hidden.selection);
  h = reduce(h, { type: 'redo' });
  assert.deepEqual(h.selection, excluded.selection);
});
test('no-ops preserve redo; real new edits invalidate it; history has a 50-step cap', () => {
  let h = reduce(reduce(initialBodyHistory(), pick(1)), pick(2));
  h = reduce(h, { type: 'undo' });
  assert.equal(reduce(h, { type: 'visibility', ids: [3], visible: true }), h);
  h = reduce(h, pick(4));
  assert.equal(h.redo.length, 0);
  for (let index = 0; index < 100; index++) h = reduce(h, pick(index));
  assert.equal(h.undo.length, 50);
});
test('reset display and exclusions preserves selection and can be undone; a new analysis clears history', () => {
  let h = reduce(initialBodyHistory(), pick(1));
  h = reduce(h, { type: 'visibility', ids: [1], visible: false });
  h = reduce(h, { type: 'optimization', ids: [1], optimize: false });
  const restored = reduce(h, { type: 'restore' });
  assert.deepEqual(ids(restored.selection.selected), [1]);
  assert.deepEqual(ids(restored.selection.hidden), []);
  assert.deepEqual(ids(restored.selection.excluded), []);
  assert.deepEqual(reduce(restored, { type: 'undo' }).selection, h.selection);
  assert.deepEqual(reduce(h, { type: 'reset' }), initialBodyHistory());
});
test('60 Bodies: all filters, numeric sort, direction and effective counts', () => {
  const bodies = Array.from({ length: 60 }, (_, index) =>
    fixture(index, { components: 100 - index }),
  );
  bodies[0].optimized = 10;
  bodies[1].canOptimize = false;
  let h = reduce(initialBodyHistory(), { type: 'select', ids: [2, 11] });
  h = reduce(h, { type: 'visibility', ids: [3], visible: false });
  h = reduce(h, { type: 'optimization', ids: [4], optimize: false });
  const rows = (filter, sort = 'id', desc = false) =>
    bodyRows(bodies, h.selection, filter, sort, desc).map((body) => body.index);
  assert.equal(rows('all').length, 60);
  assert.deepEqual(rows('selected'), [2, 11]);
  assert.deepEqual(rows('hidden'), [3]);
  assert.equal(rows('visible').length, 59);
  assert.deepEqual(rows('excluded'), [4]);
  assert.equal(rows('included').length, 59);
  assert.deepEqual(rows('zero'), [0, 4]);
  assert.deepEqual(rows('warning'), [0, 1, 4]);
  assert.deepEqual(rows('all').slice(8, 12), [8, 9, 10, 11]);
  assert.equal(rows('all', 'id', true)[0], 59);
  assert.equal(rows('all', 'components', true)[0], 0);
  assert.equal(rows('all', 'reduction')[0], 0);
  assert.equal(rows('all', 'optimized', true)[0], 0);
  assert.equal(rows('all', 'warning', true)[0], 1);
  assert.equal(rows('all', 'visible')[0], 3);
  assert.equal(rows('all', 'optimize')[0], 4);
  assert.equal(optimizedCount(bodies[4], h.selection), 10);
  assert.equal(
    optimizedCount(fixture(100, { optimized: null }), h.selection),
    10,
  );
});
test('descending sort keeps equal-value Body numbers ascending, as in desktop', () => {
  const bodies = [fixture(8), fixture(1), fixture(12)];
  assert.deepEqual(
    bodyRows(
      bodies,
      initialBodyHistory().selection,
      'all',
      'current',
      true,
    ).map((b) => b.index),
    [1, 8, 12],
  );
});
test('warning ranking and Body colors match desktop conventions', () => {
  const s = initialBodyHistory().selection;
  assert.equal(warningLevel(fixture(0), s), 0);
  assert.equal(warningLevel(fixture(0, { optimized: 10 }), s), 1);
  assert.equal(warningLevel(fixture(0, { excludedComponents: 2 }), s), 2);
  assert.equal(warningLevel(fixture(0, { flooderExcluded: true }), s), 3);
  assert.equal(warningLevel(fixture(0, { protectedBody: true }), s), 4);
  assert.equal(bodyColor(0), '#22a98d');
  assert.equal(bodyColor(1), '#e4782f');
  for (let index = 0; index < 600; index++)
    assert.match(bodyColor(index), /^#[a-f0-9]{6}$/);
  assert.notEqual(bodyColor(10), bodyColor(0));
});
