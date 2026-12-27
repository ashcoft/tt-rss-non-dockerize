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
import { loadStores } from './helpers/stores-in-test.mjs';

const { useHeadlinesStore, useFeedsStore, api } = loadStores();

function headline(id, feedId = 7) {
  return { id, title: `Article ${id}`, is_read: false, feed_id: feedId };
}

/**
 * A page with a backend that answers nothing: the CSRF token the legacy bridge
 * reads, and an empty list for the re-read a failed write makes. Tests that
 * care what the server holds stub `getHeadlines` after this.
 */
function freshBackend() {
  globalThis.window = { __csrf_token: 't', location: { href: 'http://localhost/index.php' } };
  // A failed write re-reads the list. Answering with the rows already on screen
  // leaves it alone; a test that cares what the server holds stubs its own.
  const store = useHeadlinesStore();
  api.getHeadlines = async () => pageResponse([...store.headlines.value]);
}

/** A catch-up that stays in flight until the test releases it. */
function deferCatchup() {
  let release;
  api.catchupArticles = () => new Promise((resolve) => {
    release = (ok = true) => resolve(ok ? { status: 0, content: true } : { status: 1, content: false });
  });

  return (ok) => release(ok);
}

/** A backend that refuses the read and the counter refresh after it. */
function refuseReads() {
  api.catchupArticles = async () => ({ status: 1, content: false });
  api.getCounters = async () => ({ status: 1, content: null });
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

/** A feed tree answer whose one feed holds `feed` unread articles. */
function feedTreeResponse({ feed }) {
  return {
    status: 0,
    content: {
      feeds: [{ id: 7, title: 'Feed', unread: feed, cat_id: null }],
      categories: [],
      special: { '-3': feed },
      specialAux: {},
      specialMeta: undefined,
      runtime: null,
    },
  };
}

/** A headline page holding `rows`. */
function pageResponse(rows) {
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

test('marking a row read moves the counters before the request returns', async () => {
  const feedsStore = feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10), headline(11)];
  const release = deferCatchup();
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
    release = () => resolve(feedTreeResponse({ feed: 5 }));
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
  api.getFeedTree = async () => feedTreeResponse({ feed: 2 });

  await feedsStore.loadFeeds();

  assert.equal(feedsStore.feeds.value[0].unread, 2, 'another client read three articles');
  assert.equal(feedsStore.specialCounters.value['-3'], 2);
});

test('a counter snapshot taken while a read is in flight is dropped', async () => {
  const feedsStore = feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  const release = deferCatchup();
  // The server has not applied the read yet, so its numbers are the old ones.
  api.getCounters = async () => countersResponse({ feed: 5, global: 12 });

  const pending = store.markAsRead([10]);
  await feedsStore.refreshCounters();

  assert.equal(feedsStore.feeds.value[0].unread, 4, 'a snapshot that overlaps a mutation must not land');
  assert.equal(feedsStore.globalUnread.value, 11);

  release();
  await pending;
});

test('a catch-up the server answers with an error is rolled back', async () => {
  const feedsStore = feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  // `wrap` answers a failed request with a status instead of rejecting.
  api.catchupArticles = async () => ({ status: 1, content: false });
  api.getCounters = async () => countersResponse();

  await assert.rejects(() => store.markAsRead([10]));

  assert.equal(store.headlines.value[0].is_read, false, 'the row goes back to unread');
  assert.equal(feedsStore.feeds.value[0].unread, 5, 'the badges are re-read from the server');
  assert.equal(feedsStore.globalUnread.value, 12);
});

test('a failed catch-up does not push a badge that was already zero', async () => {
  const feedsStore = feedsWithUnread();
  feedsStore.feeds.value[0].unread = 0;
  feedsStore.specialCounters.value = { '-3': 0 };
  feedsStore.globalUnread.value = 0;
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  api.catchupArticles = async () => {
    throw new Error('backend said no');
  };
  api.getCounters = async () => countersResponse({ feed: 0, global: 0 });

  await assert.rejects(() => store.markAsRead([10]));

  assert.equal(feedsStore.feeds.value[0].unread, 0, 'nothing was subtracted, so nothing may be added back');
  assert.equal(feedsStore.globalUnread.value, 0);
});

test('a page requested before a read cannot put the row back to unread', async () => {
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  const release = deferCatchup();
  api.getCounters = async () => countersResponse();

  const pending = store.markAsRead([10]);

  // A refresh that started before the catch-up still carries `is_read: false`.
  api.getHeadlines = async () => pageResponse([{ ...headline(10), is_read: false }]);
  await store.loadHeadlines(7, false, false, { background: true });

  assert.equal(store.headlines.value[0].is_read, true, 'the pending read has to survive the merge');

  release();
  await pending;
});

test('a background page that lands after the reader scrolled away is dropped', async () => {
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  api.getHeadlines = async () => pageResponse([headline(20)]);

  await store.loadHeadlines(7, false, false, { background: true, shouldApply: () => false });

  assert.deepEqual(store.headlines.value.map(row => row.id), [10], 'the list the reader is reading stays put');
});

test('a failed open leaves the row the list now shows unread', async () => {
  freshBackend();
  const feedsStore = feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  const release = deferCatchup();
  api.getCounters = async () => countersResponse();

  const opening = store.loadArticle(10);

  // A page the server answered before the read still carries `is_read: false`,
  // and it replaces the row the open captured. Applying the pending overlay to
  // that replacement is fine; leaving it there after the failure is not.
  api.getHeadlines = async () => pageResponse([{ ...headline(10), title: 'Replaced' }]);
  await store.loadHeadlines(7, false, false, { background: true });
  assert.equal(store.headlines.value[0].is_read, true, 'the open owns the row while it runs');

  release(false);
  await opening.catch(() => {});

  assert.equal(store.headlines.value[0].is_read, false, 'the replacement row is unread again');
  assert.equal(store.headlines.value[0].title, 'Replaced', 'the newer copy is the one repaired');
  assert.equal(feedsStore.feeds.value[0].unread, 5);
});

test('a failed read leaves the rows that were already read alone', async () => {
  freshBackend();
  feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [{ ...headline(10), is_read: true }, headline(11)];
  api.catchupArticles = async () => ({ status: 1, content: false });
  api.getCounters = async () => countersResponse({ feed: 4 });

  await store.markAsRead([10, 11]).catch(() => {});

  assert.equal(store.headlines.value[0].is_read, true, 'the server never had it unread');
  assert.equal(store.headlines.value[1].is_read, false, 'the read that failed is undone');
});

test('a failed read keeps the decrease of a read that succeeded', async () => {
  freshBackend();
  const feedsStore = feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10), headline(11)];
  let calls = 0;
  api.catchupArticles = async () => {
    calls += 1;

    return calls === 1 ? { status: 0, content: true } : { status: 1, content: false };
  };
  api.getCounters = async () => ({ status: 1, content: null });

  await store.markAsRead([10]);
  await store.markAsRead([11]).catch(() => {});

  // The rollback may only take back what the failed request moved: the read that
  // landed keeps its decrease.
  assert.equal(feedsStore.feeds.value[0].unread, 4);
});

test('a failed read after a logout leaves the next session alone', async () => {
  freshBackend();
  const feedsStore = feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  const release = deferCatchup();
  api.getCounters = async () => ({ status: 1, content: null });

  const opening = store.markAsRead([10]);
  feedsStore.reset();
  release(false);
  await opening.catch(() => {});

  assert.equal(feedsStore.globalUnread.value, 0, 'the previous session does not come back');
  assert.deepEqual(feedsStore.feeds.value, []);
  assert.deepEqual(feedsStore.specialCounters.value, {});
});

test('a row that arrives during a failed read is undone too', async () => {
  freshBackend();
  feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [];
  const release = deferCatchup();
  api.getCounters = async () => ({ status: 1, content: null });

  // A plugin can mark an article read before the list holds it.
  const opening = store.markAsRead([10]);
  api.getHeadlines = async () => pageResponse([headline(10)]);
  await store.loadHeadlines(7, false, false, { background: true });
  assert.equal(store.headlines.value[0].is_read, true, 'the overlay flags the row when it arrives');

  release(false);
  await opening.catch(() => {});

  assert.equal(store.headlines.value[0].is_read, false, 'the failed read is undone on the new row');
});

test('a failed read that moved nothing leaves the badges alone', async () => {
  freshBackend();
  const feedsStore = feedsWithUnread();
  const store = useHeadlinesStore();
  // The row is already read, so this request has nothing to move.
  store.headlines.value = [{ ...headline(10), is_read: true }];
  refuseReads();

  await store.markAsRead([10]).catch(() => {});

  assert.equal(feedsStore.feeds.value[0].unread, 5);
  assert.equal(feedsStore.globalUnread.value, 12);
});

test('a failed read leaves a row that arrived already read alone', async () => {
  freshBackend();
  feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [];
  const release = deferCatchup();
  api.getCounters = async () => ({ status: 1, content: null });

  const opening = store.markAsRead([10]);
  // The page brings the row already read: the overlay changed nothing, so the
  // failure has nothing to undo.
  api.getHeadlines = async () => pageResponse([{ ...headline(10), is_read: true }]);
  await store.loadHeadlines(7, false, false, { background: true });

  release(false);
  await opening.catch(() => {});

  assert.equal(store.headlines.value[0].is_read, true, 'the server had it read');
});

test('a failed read does not raise a badge that was already empty', async () => {
  freshBackend();
  const feedsStore = feedsWithUnread();
  feedsStore.feeds.value = [{ id: 7, title: 'Feed', unread: 0, cat_id: null }];
  feedsStore.specialCounters.value = { '-3': 0 };
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  refuseReads();

  await store.markAsRead([10]).catch(() => {});

  // The decrement was clamped at zero, so there is nothing to put back.
  assert.equal(store.headlines.value[0].is_read, false);
  assert.equal(feedsStore.feeds.value[0].unread, 0);
});

test('a failed open does not undo a read that took the row over', async () => {
  freshBackend();
  const feedsStore = feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  // The re-read after the failure answers with the server's flag.
  api.getHeadlines = async () => pageResponse([{ ...headline(10), is_read: true }]);
  const releases = [];
  api.catchupArticles = () => new Promise((resolve) => {
    releases.push((ok) => resolve(ok ? { status: 0, content: true } : { status: 1, content: false }));
  });
  // The server holds the row as read once the second request lands.
  api.getCounters = async () => countersResponse({ feed: 4 });

  const opening = store.loadArticle(10);

  // A page replaces the row, then the reader marks it read again: that write
  // owns the row from then on, so the open failing late must leave it alone.
  api.getHeadlines = async () => pageResponse([{ ...headline(10), title: 'Replaced' }]);
  await store.loadHeadlines(7, false, false, { background: true });
  const reread = store.markAsRead([10]);
  // The re-read after the failure reports the flag the newer write left.
  api.getHeadlines = async () => pageResponse([{ ...headline(10), title: 'Replaced', is_read: true }]);

  releases[1](true);
  await reread;
  releases[0](false);
  await opening.catch(() => {});

  assert.equal(store.headlines.value[0].is_read, true, 'the newer read stands');
  assert.equal(feedsStore.feeds.value[0].unread, 4);
});

test('two failed writes for the same row put the row back once', async () => {
  freshBackend();
  feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  const releases = [];
  api.catchupArticles = () => new Promise((resolve) => {
    releases.push((ok) => resolve(ok ? { status: 0, content: true } : { status: 1, content: false }));
  });
  api.getCounters = async () => ({ status: 1, content: null });
  // Neither write reached the server, so the re-read still has the row unread.
  api.getHeadlines = async () => pageResponse([headline(10)]);

  // A plugin repeats the request while the first is still in flight: the
  // second write changes nothing, so only the last failure can undo the flag.
  const first = store.markAsRead([10]);
  const second = store.markAsRead([10]);
  assert.equal(store.headlines.value[0].is_read, true);

  releases[0](false);
  await first.catch(() => {});
  assert.equal(store.headlines.value[0].is_read, true, 'the second write still owns the row');

  releases[1](false);
  await second.catch(() => {});
  assert.equal(store.headlines.value[0].is_read, false, 'both writes failed, so the row is unread again');
});

test('a failed read repairs the row the pane still shows', async () => {
  freshBackend();
  feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  store.selectedArticle.value = headline(10);
  const release = deferCatchup();
  api.getCounters = async () => ({ status: 1, content: null });

  const pending = store.markAsRead([10]);
  // A refresh drops the row from the list while the pane keeps its copy.
  store.headlines.value = [];

  release(false);
  await pending.catch(() => {});

  assert.equal(store.selectedArticle.value.is_read, false, 'the pane shows the row unread again');
});

test('a failed open corrects the badge when the counters request fails too', async () => {
  freshBackend();
  const feedsStore = feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  refuseReads();

  await store.loadArticle(10).catch(() => {});

  assert.equal(store.headlines.value[0].is_read, false);
  assert.equal(feedsStore.feeds.value[0].unread, 5, 'the badge takes the read back without the server');
});

test('an older read settling does not clear the overlay of a newer one', async () => {
  freshBackend();
  const feedsStore = feedsWithUnread();
  const store = useHeadlinesStore();
  store.headlines.value = [headline(10)];
  const releases = [];
  api.catchupArticles = () => new Promise((resolve) => {
    releases.push((read) => resolve(read ? { status: 0, content: true } : { status: 1, content: false }));
  });
  api.getCounters = async () => countersResponse();

  // Open marks the row read, the reader then toggles it unread: two requests,
  // the older one settling last.
  const opening = store.loadArticle(10);
  const toggling = store.markAsUnread([10]);
  await Promise.resolve();
  api.getHeadlines = async () => pageResponse([{ ...headline(10), is_read: true }]);

  releases[0](true);
  await opening;
  await store.loadHeadlines(7, false, false, { background: true });
  assert.equal(store.headlines.value[0].is_read, false, 'the newer unread survives the older answer');

  releases[1](false);
  await toggling.catch(() => {});
  assert.equal(store.headlines.value[0].is_read, true, 'the failed newer request is rolled back');
  assert.equal(feedsStore.feeds.value[0].unread, 5);
});
