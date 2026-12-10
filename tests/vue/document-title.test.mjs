import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { formatDocumentTitle } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/documentTitle.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

test('formatDocumentTitle prefixes the unread count', () => {
  assert.equal(formatDocumentTitle(12), '(12) Tiny Tiny RSS');
});

test('formatDocumentTitle leaves the title plain with no unread articles', () => {
  assert.equal(formatDocumentTitle(0), 'Tiny Tiny RSS');
  assert.equal(formatDocumentTitle(-1), 'Tiny Tiny RSS');
});
