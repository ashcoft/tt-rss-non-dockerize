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

// Pinia keeps one instance per store id; the shared stub creates a new one per
// call, which would hide the selected feed from the store under test.
const instances = new Map();
const piniaStub = {
  defineStore: (id, setup) => () => {
    if (!instances.has(id)) instances.set(id, setup());
    return instances.get(id);
  },
};

const loadTsModule = createStoreLoader({ stubs: { pinia: piniaStub } });
// One shared module cache: the store must see the same `api` instance the test
// replaces, otherwise the stub never reaches the code under test.
const moduleCache = new Map();
const { useHeadlinesStore } = loadTsModule('stores/headlines.ts', moduleCache);
const { useFeedsStore } = loadTsModule('stores/feeds.ts', moduleCache);
const { api } = loadTsModule('api/client.ts', moduleCache);
const { getHeadlines } = loadTsModule('api/legacyEndpoints.ts', moduleCache);

const FEED = -3;

/** Select the feed the store under test refreshes, as the app would. */
function selectFeed() {
  useFeedsStore().selectFeed(FEED, false);
}

function headline(id) {
  return { id, title: `Article ${id}`, is_read: false, feed_id: 1, content: `body ${id}` };
}

function page(rows) {
  const ids = rows.map(row => (typeof row === 'number' ? row : row.id));
  return {
    status: 0,
    content: {
      headlines: rows.map(row => (typeof row === 'number' ? headline(row) : row)),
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

/** Build a store on a selected feed with the given rows already rendered. */
function storeWith(ids) {
  selectFeed();
  const store = useHeadlinesStore();
  store.headlines.value = ids.map(headline);
  return store;
}

const range = (start, count) => Array.from({ length: count }, (_, index) => start + index);

test('a background refresh that returns the same page keeps the rendered rows', async () => {
  const ids = range(100, 32);
  const store = storeWith(ids);
  const rendered = store.headlines.value;

  api.getHeadlines = async () => page(ids.slice(0, 30));
  await store.loadHeadlines(FEED, false, false, { background: true });

  // Same array instance: Vue sees no change and does not re-render the rows,
  // and the page loaded past row 30 is still there.
  assert.equal(store.headlines.value, rendered);
  assert.equal(store.headlines.value.length, 32);
});

test('a background refresh applies fields changed in another client', async () => {
  const store = storeWith([10, 20]);
  const row = store.headlines.value[0];

  const updated = headline(10);
  updated.is_marked = true;
  updated.title = 'Edited elsewhere';
  updated.content = 'server body';
  api.getHeadlines = async () => page([updated, headline(20)]);

  await store.loadHeadlines(FEED, false, false, { background: true });

  assert.equal(store.headlines.value[0], row);
  assert.equal(row.is_marked, true);
  assert.equal(row.title, 'Edited elsewhere');
  // The body is left alone: it is what the card view and full text render into.
  assert.equal(row.content, 'body 10');
});

test('a background refresh restarts from page one when the page moves', async () => {
  const store = storeWith([100, 101, 102]);

  // One new article arrives at the top; the reader is still inside page one.
  api.getHeadlines = async () => page([99, 100, 101]);
  await store.loadHeadlines(FEED, false, false, { background: true });

  assert.deepEqual(store.headlines.value.map(row => row.id), [99, 100, 101]);
});

test('a background refresh leaves a paged reader where they are', async () => {
  const ids = range(100, 32);
  const store = storeWith(ids);
  store.setCursor(110);

  // A new article arrives while the reader is well past page one. Replacing the
  // list would drop the cursor and the pages they scrolled through.
  api.getHeadlines = async () => page([99, ...range(100, 29)]);
  await store.loadHeadlines(FEED, false, false, { background: true });

  assert.equal(store.headlines.value.length, 32);
  assert.equal(store.cursorId.value, 110);
});

test('a background refresh keeps the cursor when its row survives', async () => {
  const store = storeWith([10, 20]);
  store.setCursor(20);

  api.getHeadlines = async () => page([5, 10, 20]);
  await store.loadHeadlines(FEED, false, false, { background: true });

  assert.equal(store.cursorId.value, 20);
});

test('a background refresh never blanks the list', async () => {
  const store = storeWith([10]);

  let loadingDuringRequest = null;
  api.getHeadlines = async () => {
    loadingDuringRequest = store.loading.value;
    return page([10]);
  };
  await store.loadHeadlines(FEED, false, false, { background: true });

  assert.equal(loadingDuringRequest, false);
  assert.equal(store.loading.value, false);
});

test('overlapping background refreshes keep refreshing until both finish', async () => {
  const store = storeWith([10]);
  const resolvers = [];
  api.getHeadlines = () => new Promise((resolve) => resolvers.push(resolve));

  const first = store.loadHeadlines(FEED, false, false, { background: true });
  const second = store.loadHeadlines(FEED, false, false, { background: true });
  assert.equal(store.refreshing.value, true);

  resolvers[0](page([10]));
  await first;
  assert.equal(store.refreshing.value, true);

  resolvers[1](page([10]));
  await second;
  assert.equal(store.refreshing.value, false);
});

test('a background refresh for a feed the user left is ignored', async () => {
  const store = storeWith([10]);
  let resolveBackground;
  api.getHeadlines = () => new Promise((done) => { resolveBackground = done; });

  const pending = store.loadHeadlines(FEED, false, false, { background: true });

  // The user switches feed while the poll is still in flight.
  api.getHeadlines = async () => page([7]);
  await store.loadHeadlines(-4);

  resolveBackground(page([99, 98]));
  await pending;

  assert.deepEqual(store.headlines.value.map(row => row.id), [7]);
});

test('a foreground load still shows the loading state', async () => {
  const store = storeWith([]);

  let loadingDuringRequest = null;
  api.getHeadlines = async () => {
    loadingDuringRequest = store.loading.value;
    return page([10, 20]);
  };
  await store.loadHeadlines(FEED);

  assert.equal(loadingDuringRequest, true);
  assert.equal(store.loading.value, false);
});

test('a background refresh keeps the selection of the rows it retains', async () => {
  const store = storeWith([100, 101, 102]);
  store.selectedHeadlineIds.value = new Set([100, 102]);

  api.getHeadlines = async () => page([99, 100, 101]);
  await store.loadHeadlines(FEED, false, false, { background: true });

  // 100 is still on the page, 102 is not.
  assert.deepEqual([...store.selectedHeadlineIds.value], [100]);
});

test('a background refresh that returns an empty page clears the list', async () => {
  const store = storeWith([10, 20]);

  api.getHeadlines = async () => page([]);
  await store.loadHeadlines(FEED, false, false, { background: true });

  assert.deepEqual(store.headlines.value, []);
});

test('a background refresh leaves a collapsed reader collapsed', async () => {
  const store = storeWith([10, 20]);
  store.setCursor(null);

  api.getHeadlines = async () => page([10, 20]);
  await store.loadHeadlines(FEED, false, false, { background: true });

  assert.equal(store.cursorId.value, null);
});

test('only an explicit refresh replaces article bodies', async () => {
  const store = storeWith([10]);
  const row = store.headlines.value[0];

  const updated = headline(10);
  updated.content = 'server body';
  updated.excerpt = 'server preview';
  api.getHeadlines = async () => page([updated]);

  await store.loadHeadlines(FEED, false, false, { background: true });
  assert.equal(row.content, 'body 10', 'a poll must not re-render the body');
  assert.equal(row.excerpt, undefined);

  await store.loadHeadlines(FEED, false, true, { background: true });
  assert.equal(row.content, 'server body');
  assert.equal(row.excerpt, 'server preview');
});

test('a foreground load still clears the selection', async () => {
  const store = storeWith([10]);
  store.selectedHeadlineIds.value = new Set([10]);

  api.getHeadlines = async () => page([10]);
  await store.loadHeadlines(FEED);

  assert.deepEqual([...store.selectedHeadlineIds.value], []);
});

test('a background refresh that changes the page order replaces the list', async () => {
  const store = storeWith([10, 20]);

  api.getHeadlines = async () => page([20, 10]);
  await store.loadHeadlines(FEED, false, false, { background: true });

  assert.deepEqual(store.headlines.value.map(row => row.id), [20, 10]);
});

test('an explicit pull-to-refresh bumps the refresh token', async () => {
  const store = storeWith([10]);

  api.getHeadlines = async () => page([10]);
  const before = store.refreshToken.value;
  await store.loadHeadlines(FEED, false, true, { background: true });

  assert.equal(store.refreshToken.value, before + 1);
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

  const result = await getHeadlines(backend, FEED);

  assert.equal(result.headlinesBefore, '<p>plugin markup</p>');
});
