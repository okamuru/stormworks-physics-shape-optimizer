import test from 'node:test';
import assert from 'node:assert/strict';
import {
  selectVehicleFiles,
  removeVehicleFile,
  XML_LIMIT,
  BIN_LIMIT,
} from '../lib/vehicle-files.ts';
const file = (name, size = 10) => ({ name, size });
const xml = file('boat.xml'),
  a = file('A.bin'),
  b = file('B.BIN');
test('remove one BIN preserves vehicle and other attachments without modifying inputs', () => {
  const existing = [a, b];
  assert.deepEqual(removeVehicleFile(xml, existing, a.name), {
    vehicle: xml,
    packages: [b],
  });
  assert.deepEqual(existing, [a, b]);
  assert.deepEqual(removeVehicleFile(xml, existing), {
    vehicle: null,
    packages: [],
  });
  assert.deepEqual(removeVehicleFile(xml, existing, 'absent.bin'), {
    vehicle: xml,
    packages: existing,
  });
});
test('XML + multiple BINs can be dropped in any order', () => {
  for (const files of [
    [xml, a, b],
    [b, xml, a],
  ]) {
    const result = selectVehicleFiles(files, null, []);
    assert.equal(result.vehicle, xml);
    assert.equal(result.packages.length, 2);
  }
});
test('BIN-only drops append, same-name replacement does not duplicate', () => {
  assert.deepEqual(selectVehicleFiles([b], xml, [a]).packages, [a, b]);
  const replacement = file('a.BIN', 20);
  assert.deepEqual(selectVehicleFiles([replacement], xml, [a, b]).packages, [
    replacement,
    b,
  ]);
});
test('new XML discards previous vehicle BINs; mixed drop retains incoming BINs', () => {
  const next = file('new.xml');
  assert.deepEqual(selectVehicleFiles([next], xml, [a]).packages, []);
  assert.deepEqual(selectVehicleFiles([next, b], xml, [a]).packages, [b]);
});
test('reject absent vehicle, multiple XMLs, invalid types and ambiguous BIN names', () => {
  assert.throws(() => selectVehicleFiles([a], null, []), /VEHICLE_REQUIRED/);
  assert.throws(() => selectVehicleFiles([xml, xml], null, []), /MULTIPLE_XML/);
  assert.throws(
    () => selectVehicleFiles([xml, file('no.exe')], null, []),
    /FILE_TYPE/,
  );
  assert.throws(
    () => selectVehicleFiles([a, file('a.BIN')], xml, []),
    /DUPLICATE_BIN/,
  );
  assert.throws(() => selectVehicleFiles([xml], xml, [], true), /FILE_TYPE/);
});
test('validate cumulative limits without mutating current packages', () => {
  const existing = [file('big.bin', BIN_LIMIT)];
  assert.throws(() => selectVehicleFiles([a], xml, existing), /BIN_SIZE/);
  assert.equal(existing.length, 1);
  assert.throws(
    () => selectVehicleFiles([file('big.xml', XML_LIMIT + 1)], xml, existing),
    /XML_SIZE/,
  );
  assert.equal(selectVehicleFiles([existing[0]], xml, []).packages.length, 1);
});
test('Apple metadata is ignored; empty selection cannot clear packages', () => {
  assert.deepEqual(selectVehicleFiles([file('._A.bin'), a], xml, []).packages, [
    a,
  ]);
  assert.throws(() => selectVehicleFiles([], xml, [a]), /NO_FILES/);
});
