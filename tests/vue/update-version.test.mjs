import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { confirmedUpdateVersion, describeVersionLabel, resolveCurrentVersion } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/updateVersion.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

test('the backend answer wins once it arrives', () => {
  assert.equal(resolveCurrentVersion('1.18.12', '1.18.11'), '1.18.12');
});

test('the page version is shown before the backend answers', () => {
  // The update panel opens before checkforupdates() resolves; this is what used
  // to read "unknown" on the first visit.
  assert.equal(resolveCurrentVersion(undefined, '1.18.12'), '1.18.12');
  assert.equal(resolveCurrentVersion(null, '1.18.12'), '1.18.12');
  assert.equal(resolveCurrentVersion('', '1.18.12'), '1.18.12');
  assert.equal(resolveCurrentVersion('   ', '1.18.12'), '1.18.12');
});

test('an empty backend answer does not blank the panel', () => {
  // checkForUpdates() falls back to an empty current_version when the request
  // fails; the panel must keep showing the running version.
  assert.equal(resolveCurrentVersion('', ''), 'unknown');
  assert.equal(resolveCurrentVersion(undefined, undefined), 'unknown');
});

test('whitespace around either value is ignored', () => {
  assert.equal(resolveCurrentVersion(' 1.18.12 ', ''), '1.18.12');
  assert.equal(resolveCurrentVersion('', ' 1.18.12 '), '1.18.12');
});

test('a finished update confirms the installed version', () => {
  // Another tab upgraded the server; the backend has not answered yet in this
  // one, but the status poll already knows which tag was installed.
  assert.equal(confirmedUpdateVersion('', '1.18.13'), '1.18.13');
  assert.equal(confirmedUpdateVersion(undefined, '1.18.13'), '1.18.13');
  assert.equal(confirmedUpdateVersion('1.18.14', '1.18.13'), '1.18.14', 'the backend wins when it answers');
});

test('nothing confirmed stays empty instead of guessing', () => {
  assert.equal(confirmedUpdateVersion('', ''), '');
  assert.equal(confirmedUpdateVersion(undefined, undefined), '');
  assert.equal(confirmedUpdateVersion('  ', '  '), '');
});

test('the shell fallback is not labelled as the current version', () => {
  assert.equal(describeVersionLabel(''), 'Page loaded with version');
  assert.equal(describeVersionLabel('1.18.13'), 'Current version');
});
