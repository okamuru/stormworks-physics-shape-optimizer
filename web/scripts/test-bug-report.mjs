import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bugReportUrl } from '../lib/bug-report.ts';

for (const language of ['ja', 'en']) {
  test(`bug report opens a localized draft without sending data (${language})`, () => {
    const url = new URL(bugReportUrl(language));
    assert.equal(url.origin, 'https://github.com');
    assert.equal(url.pathname, '/okamuru/stormworks-physics-shape-optimizer/issues/new');
    assert.deepEqual([...url.searchParams.keys()], ['title', 'body']);
    assert.equal(url.searchParams.get('title'), '[Web] ');
    assert.ok(url.searchParams.get('body').includes(language === 'ja' ? '再現手順' : 'Steps to reproduce'));
    assert.ok(url.searchParams.get('body').includes(language === 'ja' ? '公開されます' : 'Reports are public'));
  });
}
