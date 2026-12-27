/**
 * Regression test for infinite scroll in the unread views.
 *
 * Feeds/view answers -1 instead of a page when the first article of the result
 * set is not the one the client names (`fid`). An unread view (Adaptive, Fresh,
 * Unread) drops every row that is read while scrolling, so its first article
 * legitimately changes and the check stopped paging after the first page: the
 * list ended on "New articles found, reload feed to continue." A view whose
 * result set does change must not send the check at all.
 *
 * The real store runs here; only `api.getHeadlines` is replaced.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadStores } from './helpers/stores-in-test.mjs';

const { useHeadlinesStore, useFeedsStore, api } = loadStores();

const FEED = -3;
const pageSize = 30;

function headline(id) {
  return { id, title: `Article ${id}`, is_read: false, feed_id: 1 };
}

function page(rows) {
  const ids = rows.map(row => row.id);
  return {
    status: 0,
    content: {
      headlines: rows,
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

/** A store holding one full page of unread rows. */
function storeWithPage(viewMode, { readIds = [] } = {}) {
  const feedsStore = useFeedsStore();
  feedsStore.reset();
  feedsStore.selectFeed(FEED, false);
  const store = useHeadlinesStore();
  store.viewMode.value = viewMode;
  store.headlines.value = Array.from({ length: pageSize }, (_, index) => {
    const row = headline(100 + index);
    if (readIds.includes(row.id)) row.is_read = true;
    return row;
  });
  store.hasMore.value = true;
  return store;
}

test('paging an unread view does not send the first-article check', async () => {
  // Rows 100-104 were read while scrolling, so the server's first unread row
  // is 105 while the client's list starts at 100.
  const store = storeWithPage('adaptive', { readIds: [100, 101, 102, 103, 104] });
  const sent = [];
  api.getHeadlines = async (_feedId, options) => {
    sent.push(options);
    return page([headline(130), headline(131)]);
  };

  await store.loadMore(FEED, false);

  assert.equal(sent.length, 1);
  assert.equal(sent[0].skip, 25, 'the offset counts the rows that still match the view');
  assert.equal(sent[0].firstId, undefined, 'an unread view has no stable first article to check');

  // The page it asked for is appended instead of the list ending in the
  // "new articles found" prompt.
  assert.deepEqual(store.headlines.value.slice(-2).map(row => row.id), [130, 131]);
  assert.equal(store.firstIdChanged.value, false);
});

test('paging a view with a stable result set still checks the first article', async () => {
  const store = storeWithPage('all_articles');
  const sent = [];
  api.getHeadlines = async (_feedId, options) => {
    sent.push(options);
    return page([headline(130)]);
  };

  await store.loadMore(FEED, false);

  assert.equal(sent[0].skip, pageSize);
  assert.equal(sent[0].firstId, 100, 'new articles above the page must still be noticed');
});

test('the next offset keeps the slot of a row whose read is still in flight', async () => {
  // The server still counts those rows: the catch-up has not reached it yet, so
  // skipping them would ask for rows the client already has.
  const store = storeWithPage('adaptive');
  let release;
  api.catchupArticles = () => new Promise((resolve) => { release = () => resolve({ status: 0, content: true }); });
  api.getCounters = async () => ({ status: 1, content: null });

  const pending = store.markAsRead([100, 101, 102, 103, 104]);

  const sent = [];
  api.getHeadlines = async (_feedId, options) => {
    sent.push(options);
    return page([headline(130)]);
  };

  await store.loadMore(FEED, false);
  assert.equal(sent[0].skip, pageSize, 'a row that is still on the server keeps its slot');

  release();
  await pending;
});
