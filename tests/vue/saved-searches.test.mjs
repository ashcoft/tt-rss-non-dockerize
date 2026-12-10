import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const {
  SAVED_SEARCHES_STORAGE_KEY,
  LABEL_BASE_INDEX,
  labelIdFromFeedId,
  savedSearchesStorageKey,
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

test('savedSearchesStorageKey namespaces the list by account', () => {
  assert.equal(
    savedSearchesStorageKey(42),
    `${SAVED_SEARCHES_STORAGE_KEY}:42`
  );
  assert.notEqual(savedSearchesStorageKey(42), savedSearchesStorageKey(43));
});

test('labelIdFromFeedId reverses the synthetic label feed id', () => {
  assert.equal(labelIdFromFeedId(LABEL_BASE_INDEX - 1 - 12), 12);
  assert.equal(labelIdFromFeedId(LABEL_BASE_INDEX - 1 - 0), 0);
  assert.equal(labelIdFromFeedId(-4), null, 'special feeds are not labels');
  assert.equal(labelIdFromFeedId(7), null, 'regular feeds are not labels');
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
  const first = search({ id: 'first', name: 'First', query: 'first' });
  const existing = search({ language: 'english' });
  const last = search({ id: 'last', name: 'Last', query: 'last' });
  const result = addSavedSearch([first, existing, last], {
    name: 'Svelte articles',
    query: 'svelte',
    language: 'english',
  });

  assert.deepEqual(result.map((item) => item.id), ['first', 's1', 'last']);
  assert.deepEqual(result[1], {
    id: 's1',
    name: 'Svelte articles',
    query: 'svelte',
    language: 'english',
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
  assert.deepEqual(result[0], {
    id: 'feed-12',
    name: 'svelte',
    query: 'svelte',
    feedId: 12,
    isCat: false,
  });
  assert.equal(result[1].id, 's1');
});

test('addSavedSearch treats a different stemming language as a separate search', () => {
  const result = addSavedSearch([search({ language: 'english' })], {
    query: 'svelte',
    language: 'simple',
    id: 'simple',
  });

  assert.equal(result.length, 2);
  assert.equal(result[0].id, 'simple');
  assert.equal(result[0].language, 'simple');
  assert.equal(result[1].language, 'english');
});

test('addSavedSearch ignores an empty query', () => {
  const list = [search()];
  assert.equal(addSavedSearch(list, { query: '   ' }), list);
});

test('removeSavedSearch drops only the matching id and leaves the rest intact', () => {
  const survivor = search({ id: 's2', name: 'CSS', query: 'css grid', feedId: 7, isCat: false });
  const result = removeSavedSearch([search(), survivor], 's1');

  assert.deepEqual(result, [survivor]);
});

test('readSavedSearches round-trips through storage and a custom key', () => {
  const store = new Map();
  const storage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  };
  const key = savedSearchesStorageKey(42);

  assert.equal(writeSavedSearches([search()], storage, key), true);
  assert.ok(store.has(key));
  assert.deepEqual(readSavedSearches(storage, key), [search()]);
  assert.deepEqual(readSavedSearches(storage), [], 'the unscoped key stays empty');
});

test('readSavedSearches tolerates corrupt storage and missing storage', () => {
  const corrupt = { getItem: () => '{not json' };
  assert.deepEqual(readSavedSearches(corrupt), []);
  assert.deepEqual(readSavedSearches(null), []);
});

test('writeSavedSearches reports a refused write', () => {
  const storage = {
    setItem: () => {
      throw new Error('quota exceeded');
    },
  };
  assert.equal(writeSavedSearches([search()], storage), false);
});
