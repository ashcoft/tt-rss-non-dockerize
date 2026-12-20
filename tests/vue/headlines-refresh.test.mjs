/**
 * Regression tests for the background refresh path.
 *
 * Polling used to call the foreground loader, which blanked the list behind a
 * spinner and replaced the array even when the server returned the same page,
 * so every tick re-rendered every row. These tests pin the background contract:
 * the rows stay mounted, an unchanged page is not swapped in, and the selection
 * survives a refresh that does add rows.
 *
 * The real store is exercised; only `api.getHeadlines` is replaced.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStoreLoader } from './helpers/store-loader.mjs';

const loadTsModule = createStoreLoader();
// One shared module cache: the store must see the same `api` instance the test
// replaces, otherwise the stub never reaches the code under test.
const moduleCache = new Map();
const { useHeadlinesStore } = loadTsModule('stores/headlines.ts', moduleCache);
const { api } = loadTsModule('api/client.ts', moduleCache);
const { getHeadlines } = loadTsModule('api/legacyEndpoints.ts', moduleCache);

function headline(id) {
  return { id, title: `Article ${id}`, is_read: false, feed_id: 1 };
}

function page(ids) {
  return {
    status: 0,
    content: {
      headlines: ids.map(headline),
      count: ids.length,
      first_id: ids[0] ?? 0,
      message: null,
      feedError: null,
      feedSiteUrl: '',
      firstIdChanged: false,
      pluginMenuItems: [],
      headlinesBefore: '',
      isVfeed: false,
      feedsWithErrors: 0,
    },
  };
}

test('a background refresh that returns the same page keeps the rendered rows', async () => {
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10), headline(20), headline(30)];
  const rendered = store.headlines.value;

  api.getHeadlines = async () => page([10, 20, 30]);
  await store.loadHeadlines(-3, false, false, { background: true });

  // Same array instance: Vue sees no change and does not re-render the rows.
  assert.equal(store.headlines.value, rendered);
});

test('a background refresh never blanks the list', async () => {
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];

  let loadingDuringRequest = null;
  api.getHeadlines = async () => {
    loadingDuringRequest = store.loading.value;
    return page([10]);
  };
  await store.loadHeadlines(-3, false, false, { background: true });

  assert.equal(loadingDuringRequest, false);
  assert.equal(store.loading.value, false);
});

test('a foreground load still shows the loading state', async () => {
  const store = useHeadlinesStore();

  let loadingDuringRequest = null;
  api.getHeadlines = async () => {
    loadingDuringRequest = store.loading.value;
    return page([10, 20]);
  };
  await store.loadHeadlines(-3);

  assert.equal(loadingDuringRequest, true);
  assert.equal(store.loading.value, false);
});

test('a background refresh that adds rows replaces the list and keeps the surviving selection', async () => {
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10), headline(20)];
  store.selectedHeadlineIds.value = new Set([10, 20]);

  api.getHeadlines = async () => page([5, 10]);
  await store.loadHeadlines(-3, false, false, { background: true });

  assert.deepEqual(store.headlines.value.map(row => row.id), [5, 10]);
  assert.deepEqual([...store.selectedHeadlineIds.value], [10]);
});

test('a foreground load still clears the selection', async () => {
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  store.selectedHeadlineIds.value = new Set([10]);

  api.getHeadlines = async () => page([10]);
  await store.loadHeadlines(-3);

  assert.deepEqual([...store.selectedHeadlineIds.value], []);
});

test('a background refresh that changes the page order replaces the list', async () => {
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10), headline(20)];

  api.getHeadlines = async () => page([20, 10]);
  await store.loadHeadlines(-3, false, false, { background: true });

  assert.deepEqual(store.headlines.value.map(row => row.id), [20, 10]);
});

test('Feeds/view plugin markup is read from the headlines object', async () => {
  const backend = {
    call: async () => ({
      body: {
        headlines: {
          content: [],
          first_id: 0,
          headlines_before: '<p>plugin markup</p>',
          toolbar: {},
        },
        'headlines-info': { count: 0 },
      },
      raw: '{}',
    }),
  };

  const result = await getHeadlines(backend, -3);

  assert.equal(result.headlinesBefore, '<p>plugin markup</p>');
});
