import test from 'node:test';
import assert from 'node:assert/strict';
import { missingDefinitionId, analysisErrorMessage } from '../lib/analysis-error.ts';

const id = '7d3867761adab7cb10fee085521d8707';
const traceback = `Traceback (most recent call last):\nFileNotFoundError: component definition not found: /spso-data/definitions/${id}.xml package roots [/spso-data/work/vehicle]\n`;
test('missing definition gets actionable Japanese and English guidance', () => {
  assert.equal(missingDefinitionId(traceback), id);
  for (const lang of ['ja', 'en']) {
    const message = analysisErrorMessage(traceback, lang);
    for (const word of [id, 'BIN', 'Definitions']) assert.ok(message.includes(word));
    assert.ok(!message.includes('Traceback'));
  }
});
test('ordinary legacy definition and Windows path are recognized', () => {
  assert.equal(missingDefinitionId('component definition not found: C:\\data\\definitions\\turbine.xml'), 'turbine');
});
test('unrelated errors retain their full details', () => {
  const error = 'FileNotFoundError: /engine/runtime.zip';
  assert.equal(missingDefinitionId(error), null);
  assert.equal(analysisErrorMessage(error, 'ja'), error);
});
