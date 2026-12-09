import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { inactiveFeedColor, isInactiveFeed, inactiveFeedStyle } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/feedStatus.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

test('inactive feed color is theme-aware', () => {
  assert.equal(inactiveFeedColor(false), '#8a6d00');
  assert.equal(inactiveFeedColor(true), '#e6c84f');
});

test('an inactive feed is marked yellow', () => {
  assert.equal(isInactiveFeed({ id: 1 }, new Set([1])), true);
  assert.equal(isInactiveFeed({ id: 2 }, new Set([1])), false);
});

test('an inactive feed with an update error stays red', () => {
  assert.equal(isInactiveFeed({ id: 1, error: 'timeout' }, new Set([1])), false);
});

test('inactive feed style uses the theme color', () => {
  assert.deepEqual(inactiveFeedStyle({ id: 1 }, new Set([1]), false), { color: '#8a6d00' });
  assert.deepEqual(inactiveFeedStyle({ id: 1 }, new Set([1]), true), { color: '#e6c84f' });
});

test('an inactive feed with an error has no yellow style', () => {
  assert.equal(inactiveFeedStyle({ id: 1, error: 'timeout' }, new Set([1]), true), undefined);
});
