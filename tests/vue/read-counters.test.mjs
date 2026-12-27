/**
 * Regression tests for the unread counters while the reader scrolls.
 *
 * Reading rows has to move the badges at once, and no server snapshot may put
 * an older number back. Server snapshots (getAllCounters, the feed tree) are
 * taken when the request starts, so a read that lands while one is in flight
 * makes that answer stale; applying it made the counters flick back up.
 *
 * The real stores run here; only `api` is replaced.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStoreLoader } from './helpers/store-loader.mjs';

// One instance per store id: the headlines store asks the feeds store for the
// counters it has to move, so both have to see the same state.
const instances = new Map();
const piniaStub = {
  defineStore: (id, setup) => () => {
    if (!instances.has(id)) instances.set(id, setup());
    return instances.get(id);
  },
};

const loadTsModule = createStoreLoader({ stubs: { pinia: piniaStub } });
const moduleCache = new Map();
const { useHeadlinesStore } = loadTsModule('stores/headlines.ts', moduleCache);
const { useFeedsStore } = loadTsModule('stores/feeds.ts', moduleCache);
const { api } = loadTsModule('api/client.ts', moduleCache);

function headline(id, feedId = 7) {
  return { id, title: `Article ${id}`, is_read: false, feed_id: feedId };
}

/** A feed tree with one feed holding five unread articles. */
function feedsWithUnread() {
  const feedsStore = useFeedsStore();
  feedsStore.reset();
  feedsStore.feeds.value = [{ id: 7, title: 'Feed', unread: 5, cat_id: null }];
  feedsStore.categories.value = [];
  feedsStore.specialCounters.value = { '-3': 5 };
  feedsStore.globalUnread.value = 12;
  return feedsStore;
}

function countersResponse({ feed = 5, global = 12 } = {}) {
  return {
    status: 0,
    content: {
      special: { '-3': feed },
      specialAux: {},
      feeds: { 7: feed },
      categories: {},
      global,
      runtime: null,
    },
  };
}

test('marking a row read moves the counters before the request returns', async () => {
  const feedsStore = feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10), headline(11)];
  let release;
  api.catchupArticles = () => new Promise((resolve) => { release = () => resolve({ status: 0, content: true }); });
  api.getCounters = async () => countersResponse();

  const pending = store.markAsRead([10]);

  // Still in flight: the row and every badge already show the new state.
  assert.equal(store.headlines.value[0].is_read, true, 'the row has to look read at once');
  assert.equal(feedsStore.feeds.value[0].unread, 4, 'the feed badge has to drop at once');
  assert.equal(feedsStore.globalUnread.value, 11, 'the title counter has to drop at once');

  release();
  await pending;
});

test('a rejected catch-up puts the row and its counters back', async () => {
  const feedsStore = feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  api.catchupArticles = async () => {
    throw new Error('backend said no');
  };
  api.getCounters = async () => countersResponse();

  await assert.rejects(() => store.markAsRead([10]));

  assert.equal(store.headlines.value[0].is_read, false);
  assert.equal(feedsStore.feeds.value[0].unread, 5);
  assert.equal(feedsStore.globalUnread.value, 12);
});

test('a counter snapshot taken before a read is dropped, and one re-read follows', async () => {
  const feedsStore = feedsWithUnread();
  let release;
  let calls = 0;
  api.getCounters = () => {
    calls += 1;
    if (calls === 1) {
      return new Promise((resolve) => { release = () => resolve(countersResponse({ feed: 5, global: 12 })); });
    }
    return Promise.resolve(countersResponse({ feed: 4, global: 11 }));
  };

  const first = feedsStore.refreshCounters();
  // The reader marks a row read while the snapshot is in flight.
  feedsStore.updateFeedUnread(7, -1);

  release();
  await first;
  // The stale answer was dropped: the badges still show the read.
  assert.equal(feedsStore.feeds.value[0].unread, 4);
  assert.equal(feedsStore.globalUnread.value, 11);

  // The queued re-read then answers with the server's own numbers.
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  assert.equal(calls, 2, 'a stale answer has to trigger a re-read');
  assert.equal(feedsStore.feeds.value[0].unread, 4);
});

test('a feed tree snapshot taken before a read keeps the local counters', async () => {
  const feedsStore = feedsWithUnread();
  let release;
  api.getFeedTree = () => new Promise((resolve) => {
    release = () => resolve({
      status: 0,
      content: {
        feeds: [{ id: 7, title: 'Feed', unread: 5, cat_id: null }],
        categories: [],
        special: { '-3': 5 },
        specialAux: {},
        specialMeta: undefined,
        runtime: null,
      },
    });
  });

  const pending = feedsStore.loadFeeds();
  feedsStore.updateFeedUnread(7, -1);
  release();
  await pending;

  assert.equal(feedsStore.feeds.value[0].unread, 4, 'the tree must not resurrect the read count');
  assert.equal(feedsStore.globalUnread.value, 11);
});

test('a feed tree snapshot with no read in flight is applied as it arrives', async () => {
  const feedsStore = feedsWithUnread();
  api.getFeedTree = async () => ({
    status: 0,
    content: {
      feeds: [{ id: 7, title: 'Feed', unread: 2, cat_id: null }],
      categories: [],
      special: { '-3': 2 },
      specialAux: {},
      specialMeta: undefined,
      runtime: null,
    },
  });

  await feedsStore.loadFeeds();

  assert.equal(feedsStore.feeds.value[0].unread, 2, 'another client read three articles');
  assert.equal(feedsStore.specialCounters.value['-3'], 2);
});
