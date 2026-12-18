import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { describeVersion } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/updateVersion.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

test('the backend answer is the current version', () => {
  const display = describeVersion('1.18.13', '1.18.12', '1.18.11');
  assert.deepEqual(display, { value: '1.18.13', label: 'Current version', source: 'backend' });
});

test('the shell version is shown before the backend answers', () => {
  // The panel opens before checkforupdates() resolves; this is what used to
  // read "unknown" on the first visit.
  const display = describeVersion(undefined, '', '1.18.12');
  assert.equal(display.value, '1.18.12');
  assert.equal(display.label, 'Page loaded with version');
  assert.equal(display.source, 'page');
});

test('a finished update reports what was installed, labelled as such', () => {
  // Another tab or this one just upgraded the server: the tag is newer than the
  // page, but it is the last web update, not a live reading of the server.
  const display = describeVersion('', '1.18.13', '1.18.12');
  assert.deepEqual(display, { value: '1.18.13', label: 'Updated to', source: 'update' });
});

test('the backend wins over a stale update tag', () => {
  // A manual deployment moved past the last web update; only the backend knows.
  assert.equal(describeVersion('1.18.14', '1.18.13', '1.18.12').value, '1.18.14');
});

test('a failed release check never leaves an unverified value labelled current', () => {
  const display = describeVersion('', '', '1.18.12');
  assert.notEqual(display.label, 'Current version');
  assert.equal(display.label, 'Page loaded with version');
});

test('nothing known falls back to the literal unknown', () => {
  assert.deepEqual(describeVersion('', '', ''), {
    value: 'unknown',
    label: 'Page loaded with version',
    source: 'page',
  });
  assert.equal(describeVersion(undefined, undefined, undefined).value, 'unknown');
});

test('whitespace around any source is ignored', () => {
  assert.equal(describeVersion(' 1.18.13 ', '', '').value, '1.18.13');
  assert.equal(describeVersion('', ' 1.18.13 ', '').value, '1.18.13');
  assert.equal(describeVersion('', '', ' 1.18.13 ').value, '1.18.13');
  assert.equal(describeVersion('  ', '  ', '  ').value, 'unknown');
});
