import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { createSanitizeCache } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/sanitizeCache.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

test('the same body is only sanitized once', () => {
  const cache = createSanitizeCache();
  let calls = 0;
  const compute = () => {
    calls += 1;
    return '<p>clean</p>';
  };

  assert.equal(cache.get(1, '<p>raw</p>', false, compute), '<p>clean</p>');
  assert.equal(cache.get(1, '<p>raw</p>', false, compute), '<p>clean</p>');
  assert.equal(calls, 1);
});

test('a replaced body is sanitized again', () => {
  const cache = createSanitizeCache();
  const values = ['<p>first</p>', '<p>second</p>'];
  let calls = 0;
  const compute = () => values[calls++];

  cache.get(1, 'body-a', false, compute);
  assert.equal(cache.get(1, 'body-b', false, compute), '<p>second</p>');
  assert.equal(calls, 2);
});

test('toggling media re-sanitizes, because the output differs', () => {
  const cache = createSanitizeCache();
  let calls = 0;
  const compute = () => `<p>${calls++}</p>`;

  cache.get(1, 'body', false, compute);
  cache.get(1, 'body', true, compute);
  assert.equal(calls, 2);
});

test('forget drops one article', () => {
  const cache = createSanitizeCache();
  let calls = 0;
  const compute = () => `v${calls++}`;

  cache.get(1, 'body', false, compute);
  cache.forget(1);
  cache.get(1, 'body', false, compute);
  assert.equal(calls, 2);
});

test('the oldest article is evicted past the limit', () => {
  const cache = createSanitizeCache(2);
  const compute = () => 'html';

  cache.get(1, 'a', false, compute);
  cache.get(2, 'b', false, compute);
  cache.get(3, 'c', false, compute);

  assert.equal(cache.size, 2);
  assert.equal(cache.get(1, 'a', false, () => 'recomputed'), 'recomputed');
});

test('re-reading an article keeps it out of the eviction path', () => {
  const cache = createSanitizeCache(2);
  const compute = () => 'html';

  cache.get(1, 'a', false, compute);
  cache.get(2, 'b', false, compute);
  cache.get(1, 'a', false, compute);
  cache.get(3, 'c', false, compute);

  assert.equal(cache.get(1, 'a', false, () => 'recomputed'), 'html');
});
