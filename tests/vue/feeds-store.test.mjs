/**
 * Tests for the feeds store's two removal paths.
 *
 * `removeFeed` is the unsubscribe: the backend keeps starred articles in
 * Archived. `deleteFeed` must ask for `purge` so the articles go with the feed.
 * The API client, plugin bridge and Pinia are replaced with stand-ins; the
 * store itself is the shipping code.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const vueStub = {
  ref: (value) => ({ value }),
  computed: (fn) => ({ get value() { return fn(); } }),
};

const piniaStub = { defineStore: (_id, setup) => setup };

// The store asks subscribeFailure() for the reader alert, so the test loads the
// real mapping rather than a stub of it.
function loadSubscribeFailure() {
  const filename = fileURLToPath(new URL('../../src/vue/utils/subscribeFailure.ts', import.meta.url));
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(() => {
    throw new Error('subscribeFailure must not import anything');
  }, module, module.exports);
  return module.exports;
}

const subscribeFailureModule = loadSubscribeFailure();

function loadFeedsStore(apiStub) {
  const filename = fileURLToPath(new URL('../../src/vue/stores/feeds.ts', import.meta.url));
  const source = readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });

  const localRequire = (id) => {
    switch (id) {
      case 'vue':
        return vueStub;
      case 'pinia':
        return piniaStub;
      case '../api/client':
        // Marked as an ES module so the default import is not double-wrapped.
        return { __esModule: true, default: apiStub };
      case '../api/legacy':
        return { LegacyApiError: class LegacyApiError extends Error {} };
      case '../utils/subscribeFailure':
        return subscribeFailureModule;
      case '../utils/pluginHost':
        return { HOOKS: {}, runPluginHook: () => {} };
      case '../utils/legacyPlugins':
        return { syncLegacyCounters: () => {}, syncLegacyInitParams: () => {} };
      case '../utils/headlinePageSize':
        return { setHeadlinePageSize: () => {} };
      default:
        throw new Error(`Refusing to require unexpected module: ${id}`);
    }
  };

  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return module.exports.useFeedsStore();
}

/** API stand-in that records how removal was requested. */
function removalApi() {
  const calls = [];
  return {
    calls,
    removeFeed: async (feedId, purgeArticles) => {
      calls.push({ feedId, purgeArticles });
      return { status: 0, content: true };
    },
  };
}

const feeds = [{ id: 5, title: 'Example', cat_id: null }, { id: 6, title: 'Other', cat_id: null }];

test('removeFeed unsubscribes without purging articles', async () => {
  const api = removalApi();
  const store = loadFeedsStore(api);
  store.feeds.value = [...feeds];

  const ok = await store.removeFeed(5);

  assert.equal(ok, true);
  assert.deepEqual(api.calls, [{ feedId: 5, purgeArticles: false }]);
  assert.deepEqual(store.feeds.value.map(feed => feed.id), [6]);
});

test('deleteFeed purges the articles along with the feed', async () => {
  const api = removalApi();
  const store = loadFeedsStore(api);
  store.feeds.value = [...feeds];

  const ok = await store.deleteFeed(5);

  assert.equal(ok, true);
  assert.deepEqual(api.calls, [{ feedId: 5, purgeArticles: true }]);
  assert.deepEqual(store.feeds.value.map(feed => feed.id), [6]);
});

test('a refused removal keeps the feed and reports the backend error', async () => {
  const api = {
    removeFeed: async () => ({ status: 1, content: false, error: 'E_OPERATION_FAILED' }),
  };
  const store = loadFeedsStore(api);
  store.feeds.value = [...feeds];

  const ok = await store.deleteFeed(5);

  assert.equal(ok, false);
  assert.equal(store.error.value, 'E_OPERATION_FAILED');
  assert.deepEqual(store.feeds.value.map(feed => feed.id), [5, 6]);
});

function catchupApi() {
  return {
    catchupFeed: async () => ({ status: 0, content: true }),
    getCounters: async () => ({ status: 1, content: null }),
  };
}

test('updateFeedUnread updates direct and ancestor category counters', () => {
  const store = loadFeedsStore({});
  store.feeds.value = [{ id: 5, title: 'Feed', cat_id: 10, unread: 2 }];
  store.categories.value = [
    { id: 10, title: 'Child', unread: 2, parent_id: 20 },
    { id: 20, title: 'Parent', unread: 5, parent_id: null },
  ];

  store.updateFeedUnread(5, -1);

  assert.equal(store.feeds.value[0].unread, 1);
  assert.equal(store.categories.value[0].unread, 1);
  assert.equal(store.categories.value[1].unread, 4);
});

test('category catchup clears its feeds, subcategories and ancestor total', async () => {
  const store = loadFeedsStore(catchupApi());
  store.feeds.value = [
    { id: 5, title: 'Feed 5', cat_id: 10, unread: 2 },
    { id: 6, title: 'Feed 6', cat_id: 11, unread: 3 },
    { id: 7, title: 'Feed 7', cat_id: 20, unread: 4 },
  ];
  store.categories.value = [
    { id: 10, title: 'Child', unread: 2, parent_id: 20 },
    { id: 11, title: 'Grandchild', unread: 3, parent_id: 10 },
    { id: 20, title: 'Parent', unread: 9, parent_id: null },
  ];

  const ok = await store.catchupFeed(10, true);

  assert.equal(ok, true);
  assert.deepEqual(store.feeds.value.map(feed => [feed.id, feed.unread]), [[5, 0], [6, 0], [7, 4]]);
  assert.deepEqual(store.categories.value.map(cat => [cat.id, cat.unread]), [[10, 0], [11, 0], [20, 4]]);
});

test('windowed category catchup leaves local counts for the server refresh', async () => {
  const store = loadFeedsStore(catchupApi());
  store.feeds.value = [
    { id: 5, title: 'Feed 5', cat_id: 10, unread: 2 },
    { id: 6, title: 'Feed 6', cat_id: 11, unread: 3 },
  ];
  store.categories.value = [
    { id: 10, title: 'Child', unread: 2, parent_id: 20 },
    { id: 11, title: 'Grandchild', unread: 3, parent_id: 10 },
    { id: 20, title: 'Parent', unread: 5, parent_id: null },
  ];

  const ok = await store.catchupFeed(10, true, '1day');

  assert.equal(ok, true);
  assert.deepEqual(store.feeds.value.map(feed => [feed.id, feed.unread]), [[5, 2], [6, 3]]);
  assert.deepEqual(store.categories.value.map(cat => [cat.id, cat.unread]), [[10, 2], [11, 3], [20, 5]]);
});

test('a repeated decrement at zero does not reduce category counters twice', () => {
  const store = loadFeedsStore({});
  store.feeds.value = [{ id: 5, title: 'Feed', cat_id: 10, unread: 2 }];
  store.categories.value = [
    { id: 10, title: 'Child', unread: 2, parent_id: 20 },
    { id: 20, title: 'Parent', unread: 6, parent_id: null },
  ];

  store.updateFeedUnread(5, -2);
  assert.deepEqual(
    [store.feeds.value[0].unread, store.categories.value[0].unread, store.categories.value[1].unread],
    [0, 0, 4]
  );

  store.updateFeedUnread(5, -2);
  assert.deepEqual(
    [store.feeds.value[0].unread, store.categories.value[0].unread, store.categories.value[1].unread],
    [0, 0, 4],
    'the clamped second decrement must not reduce the ancestor again'
  );
});

test('catchupFeed accepts a string feed id', async () => {
  const store = loadFeedsStore(catchupApi());
  store.feeds.value = [{ id: 5, title: 'Feed', cat_id: 10, unread: 2 }];
  store.categories.value = [{ id: 10, title: 'Child', unread: 2, parent_id: null }];

  const ok = await store.catchupFeed('5', false, 'all');

  assert.equal(ok, true);
  assert.equal(store.feeds.value[0].unread, 0);
  assert.equal(store.categories.value[0].unread, 0);
});

test('loadFeedDetails maps a missing feed to a readable message', async () => {
  const api = { getFeedDetails: async () => ({ status: 1, error: 'E_FEED_NOT_FOUND' }) };
  const store = loadFeedsStore(api);

  const details = await store.loadFeedDetails(5);

  assert.equal(details, null);
  assert.equal(store.error.value, 'Feed not found. It may have been removed.');
});

test('loadFeedDetails clears a previous not-found error on success', async () => {
  let call = 0;
  const api = {
    getFeedDetails: async () => (++call === 1
      ? { status: 1, error: 'E_FEED_NOT_FOUND' }
      : { status: 0, content: { id: 5 } }),
  };
  const store = loadFeedsStore(api);

  assert.equal(await store.loadFeedDetails(5), null);
  assert.equal(store.error.value, 'Feed not found. It may have been removed.');

  const details = await store.loadFeedDetails(5);
  assert.deepEqual(details, { id: 5 });
  assert.equal(store.error.value, null);
});

function saveApi(error) {
  const state = { reloads: 0 };
  return {
    state,
    saveFeed: async () => ({ status: 1, error }),
    getFeedTree: async () => {
      state.reloads++;
      throw new Error('saveFeed should not reload feeds after an error');
    },
  };
}

test('saveFeed maps a duplicate feed URL to a readable message', async () => {
  const api = saveApi('E_DUPLICATE_FEED {"feed_url":"https://rss.dony.me/feed/5"}');
  const store = loadFeedsStore(api);

  const ok = await store.saveFeed(5, {});

  assert.equal(ok, false);
  assert.equal(store.error.value, 'A feed with this URL already exists.');
  assert.equal(api.state.reloads, 0);
});

test('saveFeed keeps an unrelated backend error', async () => {
  const api = saveApi('E_OPERATION_FAILED');
  const store = loadFeedsStore(api);

  const ok = await store.saveFeed(5, {});

  assert.equal(ok, false);
  assert.equal(store.error.value, 'E_OPERATION_FAILED');
  assert.equal(api.state.reloads, 0);
});

test('currentFeed carries the archived total when nothing is unread', () => {
  const store = loadFeedsStore({});
  store.currentFeedId.value = 0;
  store.specialCounters.value = { 0: 0 };
  store.specialAuxCounters.value = { 0: 12 };

  const feed = store.currentFeed.value;

  assert.equal(feed.title, 'Archived articles');
  assert.equal(feed.unread, 0);
  assert.equal(feed.aux, 12);
});

// Virtual feed counters (All articles, Fresh, Starred...) only arrive from
// getAllCounters, so catch-up has to lower them locally or the toolbar badge
// sits still while the reader scrolls.
test('a virtual feed counter follows the catch-up deltas', () => {
  const store = loadFeedsStore({});
  store.specialCounters.value = { [-4]: 7 };

  store.updateSpecialUnread(-4, -2);
  assert.equal(store.specialCounters.value[-4], 5, 'two rows read lower it by two');

  store.updateSpecialUnread(-4, -10);
  assert.equal(store.specialCounters.value[-4], 0, 'the counter stops at zero');

  store.updateSpecialUnread(-3, -1);
  assert.equal(store.specialCounters.value[-3], undefined, 'a no-op must not invent an entry');
});

test('addFeed reports the backend sentence, not the serialised legacy error', async () => {
  const api = {
    addFeed: async () => ({
      status: 1,
      content: { code: 3, feeds: [] },
      error: 'E_FEED_SUBSCRIBE_FAILED {"code":3,"message":"This page does not advertise a feed."}',
      code: 3,
      message: 'This page does not advertise a feed.',
    }),
  };
  const store = loadFeedsStore(api);

  const result = await store.addFeed('https://teknologi.id/');

  assert.equal(result.ok, false);
  assert.equal(result.code, 3);
  assert.equal(result.message, 'This page does not advertise a feed.');
  // store.error feeds the reader alert, so it carries the readable sentence.
  assert.equal(store.error.value, 'This page does not advertise a feed.');
});

test('addFeed shows the identifier of a failure that has no legacy code', async () => {
  const api = {
    addFeed: async () => ({ status: 1, content: { code: -1, feeds: [] }, error: 'E_SCHEMA_MISMATCH' }),
  };
  const store = loadFeedsStore(api);

  const result = await store.addFeed('https://example.com/');

  assert.equal(result.code, -1);
  assert.equal(result.message, 'E_SCHEMA_MISMATCH');
  assert.equal(store.error.value, 'E_SCHEMA_MISMATCH');
});

test('addFeed drops the JSON payload of a codeless failure', async () => {
  const api = {
    addFeed: async () => ({
      status: 1,
      content: { code: -1, feeds: [] },
      error: 'E_UNAUTHORIZED {"info":"session expired"}',
    }),
  };
  const store = loadFeedsStore(api);

  const result = await store.addFeed('https://example.com/');

  assert.equal(result.message, 'E_UNAUTHORIZED');
  assert.equal(store.error.value, 'E_UNAUTHORIZED');
});

test('addFeed never leaves the reader alert empty', async () => {
  const api = {
    addFeed: async () => ({ status: 1, content: { code: 3, feeds: [] }, error: '', code: 3, message: '' }),
  };
  const store = loadFeedsStore(api);

  const result = await store.addFeed('https://example.com/');

  assert.equal(result.message, '');
  assert.equal(store.error.value, "Specified URL doesn't seem to contain any feeds.");
});

test('addFeed keeps the serialised error out of the dialog when there is no sentence', async () => {
  const api = {
    addFeed: async () => ({ status: 1, content: { code: 5, feeds: [] }, error: 'E_FEED_SUBSCRIBE_FAILED', code: 5 }),
  };
  const store = loadFeedsStore(api);

  const result = await store.addFeed('https://example.com/');

  assert.equal(result.code, 5);
  // Nothing human to show: subscribeFailure() supplies the code's own sentence.
  assert.equal(result.message, '');
  // ...and the reader alert shows that sentence, not the serialised error.
  assert.equal(store.error.value, "Couldn't download the specified URL.");
});

const treeContent = (title) => ({
  status: 0,
  content: {
    feeds: [{ id: 5, title, unread: 0, cat_id: null }],
    categories: [],
    special: { '-3': 0 },
    specialAux: {},
    runtime: null,
  },
});

test('a slow tree answer cannot put an older sidebar back', async () => {
  const state = { calls: 0, answers: [] };
  let releaseFirst;
  const api = {
    getFeedTree: () => new Promise((resolve) => {
      state.calls += 1;
      if (state.calls === 1) releaseFirst = () => resolve(treeContent('Before'));
      else resolve(treeContent('After'));
    }),
  };
  const store = loadFeedsStore(api);

  const slow = store.loadFeeds({ background: true });
  await store.loadFeeds();
  assert.equal(store.feeds.value[0].title, 'After');

  releaseFirst();
  await slow;

  assert.equal(store.feeds.value[0].title, 'After', 'the answer that started first is dropped');
});

test('a failed background refresh keeps the reader alert empty', async () => {
  const api = { getFeedTree: async () => ({ status: 1, error: 'tree unavailable' }) };
  const store = loadFeedsStore(api);

  await store.loadFeeds({ background: true });

  assert.equal(store.error.value, null, 'a poll must not push a banner into the headline list');
});

test('a failed foreground refresh still explains itself', async () => {
  const api = { getFeedTree: async () => ({ status: 1, error: 'tree unavailable' }) };
  const store = loadFeedsStore(api);

  await store.loadFeeds();

  assert.equal(store.error.value, 'tree unavailable');
});

test('reset drops an answer that outlives the session', async () => {
  let release;
  const api = {
    getFeedTree: () => new Promise((resolve) => {
      release = () => resolve(treeContent('Previous session'));
    }),
  };
  const store = loadFeedsStore(api);

  const pending = store.loadFeeds();
  store.reset();
  release();
  await pending;

  assert.deepEqual(store.feeds.value, [], 'the sidebar stays empty after logout');
});

test('a background refresh retires the banner of a failed load', async () => {
  const state = { fail: true };
  const api = {
    getFeedTree: async () => (
      state.fail ? { status: 1, error: 'tree unavailable' } : treeContent('Restored')
    ),
  };
  const store = loadFeedsStore(api);

  await store.loadFeeds();
  assert.equal(store.error.value, 'tree unavailable');

  // The sidebar is healthy again: the banner that says otherwise must go.
  state.fail = false;
  await store.loadFeeds({ background: true });
  assert.equal(store.error.value, null);
});

test('a poll cannot invalidate the reload a subscription waits for', async () => {
  const state = { answers: [] };
  const api = {
    getFeedTree: () => new Promise((resolve) => {
      state.answers.push(resolve);
    }),
  };
  const store = loadFeedsStore(api);

  // The reload after a subscription, then a poll that would answer first and
  // fail: the reload is the one whose answer the caller is waiting for.
  const reload = store.loadFeeds();
  const poll = store.loadFeeds({ background: true });

  state.answers[0](treeContent('Subscribed'));
  await reload;
  await poll;

  assert.equal(store.feeds.value[0].title, 'Subscribed', 'the new feed reaches the sidebar');
  assert.equal(state.answers.length, 1, 'the poll did not start a request of its own');
});

test('a load reset invalidated does not leave the spinner on', async () => {
  let release;
  const api = {
    getFeedTree: () => new Promise((resolve) => {
      release = () => resolve(treeContent('Slow'));
    }),
  };
  const store = loadFeedsStore(api);

  const slow = store.loadFeeds();
  store.reset();

  release();
  await slow;

  assert.equal(store.loading.value, false, 'the sidebar does not stay stuck loading');
});
