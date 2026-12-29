/**
 * Regression tests for headline store cursor navigation.
 *
 * Exercises the real store (`src/vue/stores/headlines.ts`). `pinia` and `vue`
 * are replaced with minimal stand-ins so the setup function can run outside a
 * component; everything else, including the API client, is the shipping code.
 * No network calls are made by these tests.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStoreLoader } from './helpers/store-loader.mjs';

const loadTsModule = createStoreLoader();
const { useHeadlinesStore } = loadTsModule('stores/headlines.ts');

function headline(id) {
  return { id, title: `Article ${id}`, is_read: false, feed_id: 1 };
}

/** Build a store with a fixed headline list, bypassing any network access. */
function storeWith(ids) {
  const store = useHeadlinesStore();
  store.headlines.value = ids.map(headline);
  return store;
}

test('cursor starts unset and moves to the first entry on forward navigation', () => {
  const store = storeWith([10, 20, 30]);

  assert.equal(store.cursorId.value, null);
  assert.equal(store.cursorIndex.value, -1);

  const moved = store.moveCursor(1);

  assert.equal(store.cursorId.value, 10);
  assert.equal(moved.id, 10);
  assert.equal(store.cursorIndex.value, 0);
});

test('backward navigation from unset lands on the last entry', () => {
  const store = storeWith([10, 20, 30]);

  store.moveCursor(-1);

  assert.equal(store.cursorId.value, 30);
  assert.equal(store.cursorIndex.value, 2);
});

test('cursor movement is clamped at both ends', () => {
  const store = storeWith([10, 20, 30]);

  store.moveCursor(1); // 10
  store.moveCursor(1); // 20
  store.moveCursor(1); // 30
  assert.equal(store.cursorId.value, 30);

  store.moveCursor(1); // still 30
  assert.equal(store.cursorId.value, 30, 'must not run past the end');

  store.moveCursor(-1);
  store.moveCursor(-1);
  store.moveCursor(-1); // 10
  store.moveCursor(-1); // still 10
  assert.equal(store.cursorId.value, 10, 'must not run before the start');
});

test('deselecting a batch keeps the rows the reader selected meanwhile', () => {
  const store = storeWith([10, 20, 30]);

  store.selectHeadlinesBy('all');
  store.deselectHeadlineIds([10, 20]);

  assert.deepEqual([...store.selectedHeadlineIds.value], [30], 'only the acted rows leave');
});

test('deselecting with an empty selection is a no-op', () => {
  const store = storeWith([10, 20]);

  store.deselectHeadlineIds([10]);

  assert.equal(store.selectedHeadlineIds.value.size, 0);
});

test('only a foreground load advances the load generation', async () => {
  globalThis.window = { __csrf_token: 't', location: { href: 'http://localhost/index.php' } };
  globalThis.document = { createElement: () => ({ sandbox: true }) };
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        headlines: {
          content: [{ id: 99, title: 'Article 99', unread: false, marked: false, feed_id: 5 }],
          first_id: 99,
        },
        'headlines-info': { count: 1 },
      }),
  });

  const store = useHeadlinesStore();
  const start = store.loadGeneration.value;

  assert.equal(await store.loadHeadlines(5), true, 'a landed page reports success');
  assert.equal(store.loadGeneration.value, start + 1, 'a foreground load is a new page');

  await store.loadHeadlines(5, false, false, { background: true });
  assert.equal(store.loadGeneration.value, start + 1, 'a background merge keeps the page');
});

test('a rejected page reports that it did not land', async () => {
  globalThis.window = { __csrf_token: 't', location: { href: 'http://localhost/index.php' } };
  globalThis.document = { createElement: () => ({ sandbox: true }) };
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ error: { code: 'E_HEADLINES_FAILED' } }),
  });

  const store = useHeadlinesStore();
  const consoleError = console.error;
  console.error = () => {};

  try {
    assert.equal(await store.loadHeadlines(5), false, 'the caller must not restore a cursor on it');
  } finally {
    console.error = consoleError;
  }
});

test('reset() discards a response that arrives afterwards', async () => {
  globalThis.window = { __csrf_token: 't', location: { href: 'http://localhost/index.php' } };
  globalThis.document = { createElement: () => ({ sandbox: true }) };
  let release;
  globalThis.fetch = () => new Promise((resolve) => {
    release = () => resolve({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          headlines: {
            content: [{ id: 99, title: 'Article 99', unread: false, marked: false, feed_id: 5 }],
            first_id: 99,
          },
          'headlines-info': { count: 1 },
        }),
    });
  });

  const store = useHeadlinesStore();
  const pending = store.loadHeadlines(5);
  // Let the request reach fetch, then drop it while the response is outstanding.
  await new Promise(resolve => setImmediate(resolve));
  store.reset();
  release();
  await pending;

  assert.equal(store.error.value, null);
  assert.deepEqual(store.headlines.value, []);
  assert.equal(store.loading.value, false);
});

test('reset() clears the list and the loading flags', () => {
  const store = storeWith([10, 20]);
  store.loading.value = true;
  store.loadingMore.value = true;
  store.selectedArticle.value = headline(10);

  store.reset();

  assert.deepEqual(store.headlines.value, []);
  assert.equal(store.selectedArticle.value, null);
  // A load still in flight must not leave the view stuck as loading.
  assert.equal(store.loading.value, false);
  assert.equal(store.loadingMore.value, false);
});

test('cursorHeadline returns the entry under the cursor', () => {
  const store = storeWith([10, 20, 30]);

  store.setCursor(20);

  assert.equal(store.cursorHeadline.value.id, 20);
  assert.equal(store.cursorHeadline.value.title, 'Article 20');
});

test('cursorHeadline is null when the cursor points at a missing entry', () => {
  const store = storeWith([10, 20]);

  store.setCursor(999);

  assert.equal(store.cursorHeadline.value, null);
  assert.equal(store.cursorIndex.value, -1);
});

test('moving the cursor in an empty list is a no-op', () => {
  const store = storeWith([]);

  assert.equal(store.moveCursor(1), null);
  assert.equal(store.cursorId.value, null);
});

test('toggleStarred splits a mixed selection into star and unstar calls', async () => {
  // The store issues one RPC/markSelected per mode, so a mixed selection must
  // become two requests (mode 2 for the unstarred ids, mode 0 for the starred).
  const calls = [];
  globalThis.window = { __csrf_token: 't', location: { href: 'http://localhost/index.php' } };
  globalThis.document = { createElement: () => ({ sandbox: true }) };
  globalThis.fetch = async (_url, options = {}) => {
    calls.push(options.body ?? '');
    return { ok: true, status: 200, text: async () => '' };
  };

  const store = storeWith([10, 20, 30]);
  store.headlines.value[0].is_marked = false;
  store.headlines.value[1].is_marked = true; // 20 already starred
  store.headlines.value[2].is_marked = false;

  await store.toggleStarred([10, 20]);

  // The store also refreshes counters after the mutation, so filter to the
  // markSelected requests before asserting the split.
  const modes = calls
    .map((body) => /cmode=(\d+)/.exec(body)?.[1])
    .filter((mode) => mode !== undefined);
  assert.equal(modes.length, 2, `expected two markSelected calls, got ${modes.length}`);
  assert.deepEqual(modes.sort(), ['0', '2']);
  assert.equal(store.headlines.value[0].is_marked, true);
  assert.equal(store.headlines.value[1].is_marked, false);
  // 30 is outside the selection, so it must be untouched.
  assert.equal(store.headlines.value[2].is_marked, false);
});

test('a rejected star request leaves the rows as they were', async () => {
  globalThis.window = { __csrf_token: 't', location: { href: 'http://localhost/index.php' } };
  globalThis.document = { createElement: () => ({ sandbox: true }) };
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    // A backend rejection arrives as an `error` object, not a transport error.
    text: async () => JSON.stringify({ error: { code: 'E_MARK_SELECTED_FAILED' } }),
  });

  const store = storeWith([10]);
  store.headlines.value[0].is_marked = false;
  const consoleError = console.error;
  console.error = () => {};

  try {
    await assert.rejects(() => store.toggleStarred([10]), /E_MARK_SELECTED_FAILED/);
  } finally {
    console.error = consoleError;
  }

  assert.equal(store.headlines.value[0].is_marked, false);
});

test('a batch that succeeded still shows when the other one fails', async () => {
  globalThis.window = { __csrf_token: 't', location: { href: 'http://localhost/index.php' } };
  globalThis.document = { createElement: () => ({ sandbox: true }) };
  globalThis.fetch = async (_url, options = {}) => {
    const body = options.body ?? '';
    const rejected = /cmode=0/.test(body);
    return {
      ok: true,
      status: 200,
      text: async () => (rejected ? JSON.stringify({ error: { code: 'E_MARK_SELECTED_FAILED' } }) : ''),
    };
  };

  const store = storeWith([10, 20]);
  store.headlines.value[0].is_marked = false; // 10 has to be starred
  store.headlines.value[1].is_marked = true; // 20 has to be unstarred
  const consoleError = console.error;
  console.error = () => {};

  try {
    await assert.rejects(() => store.toggleStarred([10, 20]), /E_MARK_SELECTED_FAILED/);
  } finally {
    console.error = consoleError;
  }

  assert.equal(store.headlines.value[0].is_marked, true, 'the accepted star must show');
  assert.equal(store.headlines.value[1].is_marked, true, 'the rejected unstar must be left alone');
});

test('a half-applied batch names the rows the server accepted', async () => {
  globalThis.window = { __csrf_token: 't', location: { href: 'http://localhost/index.php' } };
  globalThis.document = { createElement: () => ({ sandbox: true }) };
  globalThis.fetch = async (_url, options = {}) => {
    const rejected = /cmode=0/.test(options.body ?? '');
    return {
      ok: true,
      status: 200,
      text: async () => (rejected ? JSON.stringify({ error: { code: 'E_MARK_SELECTED_FAILED' } }) : ''),
    };
  };

  const store = storeWith([10, 20]);
  store.headlines.value[0].is_marked = false;
  store.headlines.value[1].is_marked = true;
  const consoleError = console.error;
  console.error = () => {};

  try {
    await assert.rejects(
      () => store.toggleStarred([10, 20]),
      (err) => {
        // The caller must be able to drop only the accepted rows from the
        // selection, so a retry cannot toggle them back.
        assert.equal(err.name, 'PartialBatchError');
        assert.deepEqual(err.applied, [10]);
        return true;
      }
    );
  } finally {
    console.error = consoleError;
  }
});

test('a second star press while the first write is in flight keeps the requested value', async () => {
  globalThis.window = { __csrf_token: 't', location: { href: 'http://localhost/index.php' } };
  globalThis.document = { createElement: () => ({ sandbox: true }) };

  const releases = [];
  globalThis.fetch = () => {
    const ok = { ok: true, status: 200, text: async () => '' };
    // Hold only the two mutations; the counter refresh resolves immediately.
    if (releases.length < 2) return new Promise((resolve) => releases.push(() => resolve(ok)));
    return Promise.resolve(ok);
  };

  const store = storeWith([10]);
  store.headlines.value[0].is_marked = false;
  const first = store.toggleStarred([10]);
  const second = store.toggleStarred([10]);

  // Wait until both write requests are in flight before answering them.
  for (let i = 0; i < 100 && releases.length < 2; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  assert.equal(releases.length, 2, 'both presses should have sent a write');

  for (const release of releases) release();
  await Promise.all([first, second]);

  // Both presses asked to star, so the row must not flip twice back to unstarred.
  assert.equal(store.headlines.value[0].is_marked, true);
});

test('unreadRelativeTo returns only the unread ids on the requested side', () => {
  const store = storeWith([10, 20, 30, 40]);
  // Mark 10 and 30 as read.
  store.headlines.value[0].is_read = true;
  store.headlines.value[2].is_read = true;

  // Above 30: 10 (read) and 20 (unread) -> only 20.
  assert.deepEqual(store.unreadRelativeTo(30, true), [20]);
  // Below 20: 30 (read) and 40 (unread) -> only 40.
  assert.deepEqual(store.unreadRelativeTo(20, false), [40]);
  // Unknown id yields nothing.
  assert.deepEqual(store.unreadRelativeTo(999, true), []);
});

test('reset clears the cursor', () => {
  const store = storeWith([10, 20]);
  store.setCursor(20);

  store.reset();

  assert.equal(store.cursorId.value, null);
});

test('loadMore offsets by the rows still in an unread-only view', async () => {
  const calls = [];
  globalThis.window = { __csrf_token: 't', location: { href: 'http://localhost/index.php' } };
  globalThis.document = { createElement: () => ({ sandbox: true }) };
  globalThis.fetch = async (_url, options = {}) => {
    calls.push(options.body ?? '');
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          headlines: { content: [], first_id: 0 },
          'headlines-info': { count: 45 },
        }),
    };
  };

  const store = storeWith(Array.from({ length: 30 }, (_, index) => index + 1));
  store.viewMode.value = 'adaptive';
  store.hasMore.value = true;

  await store.loadMore(6, false);
  assert.match(calls.at(-1), /skip=30/);

  // Read-on-scroll can mark loaded rows read before the next page is asked for.
  // Only the five still-unread rows remain in an adaptive result set.
  store.headlines.value.slice(0, 25).forEach(headline => {
    headline.is_read = true;
  });
  store.hasMore.value = true;

  await store.loadMore(6, false);
  assert.match(calls.at(-1), /skip=5/);
});

test('loadMore stops when the backend reports new articles at the top', async () => {
  globalThis.window = { __csrf_token: 't', location: { href: 'http://localhost/index.php' } };
  globalThis.document = { createElement: () => ({ sandbox: true }) };
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        headlines: { content: [headline(31)], first_id: 999, first_id_changed: true },
        'headlines-info': { count: 1 },
      }),
  });

  const store = storeWith([1, 2, 3]);
  store.hasMore.value = true;

  await store.loadMore(6, false);

  assert.equal(store.headlines.value.length, 3);
  assert.equal(store.firstIdChanged.value, true);
  assert.equal(store.hasMore.value, false);
});

test('loadMore steps past a full page that brought only rows already held', async () => {
  const calls = [];
  globalThis.window = { __csrf_token: 't', location: { href: 'http://localhost/index.php' } };
  globalThis.document = { createElement: () => ({ sandbox: true }) };
  globalThis.fetch = async (_url, options = {}) => {
    calls.push(options.body ?? '');
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          headlines: {
            content: Array.from({ length: 30 }, (_, index) => headline(index + 1)),
            first_id: 1,
          },
          'headlines-info': { count: 30 },
        }),
    };
  };

  const store = storeWith(Array.from({ length: 30 }, (_, index) => index + 1));
  store.hasMore.value = true;

  await store.loadMore(6, false);

  // The rows the server sent back are the ones already on screen: asking for the
  // same offset again would return them forever, and stopping would hide the
  // rows behind them.
  assert.equal(store.headlines.value.length, 30);
  assert.equal(store.hasMore.value, true);

  store.hasMore.value = true;
  await store.loadMore(6, false);

  assert.match(calls.at(-1), /skip=60/);
});

test('loadMore stops paging after a request failure', async () => {
  globalThis.window = { __csrf_token: 't', location: { href: 'http://localhost/index.php' } };
  globalThis.document = { createElement: () => ({ sandbox: true }) };
  globalThis.fetch = async () => {
    throw new Error('network down');
  };

  const store = storeWith(Array.from({ length: 30 }, (_, index) => index + 1));
  store.hasMore.value = true;

  await store.loadMore(6, false);

  assert.equal(store.headlines.value.length, 30);
  assert.equal(store.hasMore.value, false);
});


test('toggleFullText still sees an article retained after its row was refreshed away', async () => {
  const store = useHeadlinesStore();
  store.headlines.value = [];
  store.selectedArticle.value = {
    id: 5,
    content: '',
    link: 'https://www.youtube.com/watch?v=abcdefghijk',
    enclosures: [{
      content_url: 'https://www.youtube.com/watch?v=abcdefghijk',
      content_type: 'video/youtube',
      title: '',
      duration: '',
      width: 0,
      height: 0,
      youtube_id: 'abcdefghijk',
    }],
  };

  await assert.rejects(
    store.toggleFullText(5),
    /video/,
    'the retained article must reach the video check instead of returning silently'
  );
});

test('toggleFullText reports an article that is no longer loaded', async () => {
  const store = useHeadlinesStore();
  store.headlines.value = [];
  store.selectedArticle.value = null;

  await assert.rejects(store.toggleFullText(99), /no longer loaded/);
});

test('toggleFullText ignores a second request while the first is in flight', async () => {
  const store = useHeadlinesStore();
  store.headlines.value = [{ ...headline(5), content: 'readable text' }];

  const first = store.toggleFullText(5);
  const second = store.toggleFullText(5);

  await assert.rejects(first, /network down/);
  await second;
});

// The badge above the articles counts the loaded rows for the selections the
// server does not count per feed (starred, published, notes) and for labels.
function viewStore(mode, rows) {
  const store = useHeadlinesStore();
  store.headlines.value = rows;
  store.viewMode.value = mode;
  return store;
}

const mixedRows = [
  { id: 1, is_read: false, is_marked: false, is_published: false, note: '' },
  { id: 2, is_read: true, is_marked: true, is_published: false, note: '' },
  { id: 3, is_read: false, is_marked: false, is_published: true, note: 'look at this' },
];

test('the unread view counts unread headlines and drops as they are read', () => {
  const store = viewStore('unread', mixedRows.map(row => ({ ...row })));

  assert.equal(store.viewCount.value, 2);

  store.headlines.value[0].is_read = true;

  assert.equal(store.viewCount.value, 1, 'marking a row read lowers the badge');
});

test('the starred and published views count their own selection', () => {
  assert.equal(viewStore('marked', mixedRows).viewCount.value, 1);
  assert.equal(viewStore('published', mixedRows).viewCount.value, 1);
});

test('the note view counts headlines with a note', () => {
  assert.equal(viewStore('has_note', mixedRows).viewCount.value, 1);
});

// Feeds.php counts any non-empty note; a note of only whitespace is still a
// note there, so the badge must not trim it away.
test('the note view counts a whitespace-only note like the server does', () => {
  const rows = [{ id: 9, is_read: false, is_marked: false, is_published: false, note: '\u00a0' }];

  assert.equal(viewStore('has_note', rows).viewCount.value, 1);
});

test('adaptive and all count every loaded headline', () => {
  assert.equal(viewStore('adaptive', mixedRows).viewCount.value, 3);
  assert.equal(viewStore('all_articles', mixedRows).viewCount.value, 3);
});

test('showing an article leaves its read state alone', () => {
  const store = storeWith([10, 20, 30]);

  const shown = store.showArticle(20);

  assert.equal(shown.id, 20);
  assert.equal(store.selectedArticle.value.id, 20);
  assert.equal(store.headlines.value[1].is_read, false, 'the row keeps its flag');
  assert.equal(store.selectedArticle.value.is_read, false, 'the pane shows what the row shows');
});

test('showing a row that is not loaded reports the error instead of a blank pane', () => {
  const store = storeWith([10]);

  assert.equal(store.showArticle(99), null);
  assert.match(String(store.error.value), /not loaded/);
});
