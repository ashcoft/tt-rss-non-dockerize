import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { resolveCurrentVersion } = loadTsModule(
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
