import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const {
  SAVED_SEARCHES_STORAGE_KEY,
  normalizeSavedSearches,
  addSavedSearch,
  removeSavedSearch,
  readSavedSearches,
  writeSavedSearches,
} = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/savedSearches.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

const search = (overrides = {}) => ({
  id: 's1',
  name: 'Svelte',
  query: 'svelte',
  feedId: null,
  isCat: false,
  ...overrides,
});

test('normalizeSavedSearches drops malformed entries and duplicate ids', () => {
  const list = normalizeSavedSearches([
    { id: 'a', name: 'Alpha', query: 'alpha', feedId: 7, isCat: false },
    { id: 'a', name: 'Duplicate', query: 'dupe', feedId: null, isCat: false },
    { id: 'b', query: '  beta  ' },
    { id: 'c', query: '   ' },
    null,
    'nope',
    { id: 'd', query: 'gamma', feedId: 'cat-3', isCat: true },
  ]);

  assert.deepEqual(list, [
    { id: 'a', name: 'Alpha', query: 'alpha', feedId: 7, isCat: false },
    { id: 'b', name: 'beta', query: 'beta', feedId: null, isCat: false },
    { id: 'd', name: 'gamma', query: 'gamma', feedId: 'cat-3', isCat: true },
  ]);
});

test('normalizeSavedSearches rejects non-array input', () => {
  assert.deepEqual(normalizeSavedSearches(null), []);
  assert.deepEqual(normalizeSavedSearches({ query: 'x' }), []);
});

test('addSavedSearch defaults the name to the query and prepends', () => {
  const result = addSavedSearch([search()], { query: '  css grid  ', id: 'new' });

  assert.deepEqual(result[0], {
    id: 'new',
    name: 'css grid',
    query: 'css grid',
    feedId: null,
    isCat: false,
  });
  assert.equal(result[1].id, 's1');
});

test('addSavedSearch updates an existing query and scope in place', () => {
  const existing = search({ language: 'english' });
  const result = addSavedSearch([existing], {
    name: 'Svelte articles',
    query: 'svelte',
    language: 'simple',
  });

  assert.equal(result.length, 1);
  assert.deepEqual(result[0], {
    id: 's1',
    name: 'Svelte articles',
    query: 'svelte',
    language: 'simple',
    feedId: null,
    isCat: false,
  });
});

test('addSavedSearch keeps the same query for a different scope', () => {
  const result = addSavedSearch([search()], {
    query: 'svelte',
    feedId: 12,
    isCat: false,
    id: 'feed-12',
  });

  assert.equal(result.length, 2);
  assert.equal(result[0].id, 'feed-12');
  assert.equal(result[1].id, 's1');
});

test('addSavedSearch ignores an empty query', () => {
  const list = [search()];
  assert.equal(addSavedSearch(list, { query: '   ' }), list);
});

test('removeSavedSearch drops only the matching id', () => {
  const result = removeSavedSearch([search(), search({ id: 's2', name: 'CSS' })], 's1');
  assert.deepEqual(result.map((item) => item.id), ['s2']);
});

test('readSavedSearches round-trips through storage', () => {
  const store = new Map();
  const storage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  };

  writeSavedSearches([search()], storage);
  assert.ok(store.has(SAVED_SEARCHES_STORAGE_KEY));
  assert.deepEqual(readSavedSearches(storage), [search()]);
});

test('readSavedSearches tolerates corrupt storage and missing storage', () => {
  const corrupt = { getItem: () => '{not json' };
  assert.deepEqual(readSavedSearches(corrupt), []);
  assert.deepEqual(readSavedSearches(null), []);
});

test('writeSavedSearches ignores a storage that refuses the write', () => {
  const storage = {
    setItem: () => {
      throw new Error('quota exceeded');
    },
  };
  assert.doesNotThrow(() => writeSavedSearches([search()], storage));
});
