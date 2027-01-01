/**
 * Tests for the configurable headline page size.
 *
 * The client decides whether another page exists by comparing the rows it got
 * against the page size the server used, so the two have to agree. These pin the
 * clamp (which mirrors Feeds::clamp_headline_page_size) and the store wiring that
 * replaces the old hard-coded 30.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadStores } from './helpers/stores-in-test.mjs';

const { useHeadlinesStore, useFeedsStore, api, load } = loadStores();
const {
  clampHeadlinePageSize,
  setHeadlinePageSize,
  HEADLINE_PAGE_SIZE_DEFAULT,
  HEADLINE_PAGE_SIZE_MIN,
  HEADLINE_PAGE_SIZE_MAX,
} = load('utils/headlinePageSize.ts');

const FEED = -3;

/** A Feeds/view page of `count` rows, carrying the fields the list reads. */
function page(count) {
  const headlines = Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    title: `Article ${index + 1}`,
    is_read: false,
    feed_id: 1,
  }));

  return { status: 0, content: { headlines, count, first_id: 1, firstIdChanged: false } };
}

/** Load a feed whose server page holds `rows` articles. */
async function loadWith(pageSize, rows) {
  setHeadlinePageSize(pageSize);
  useFeedsStore().selectFeed(FEED, false);
  api.getHeadlines = async () => page(rows);
  const store = useHeadlinesStore();
  await store.loadHeadlines(FEED, false, false);
  return store;
}

test('the clamp keeps a size inside the supported range', () => {
  assert.equal(clampHeadlinePageSize(50), 50);
  assert.equal(clampHeadlinePageSize(HEADLINE_PAGE_SIZE_MIN), HEADLINE_PAGE_SIZE_MIN);
  assert.equal(clampHeadlinePageSize(HEADLINE_PAGE_SIZE_MAX), HEADLINE_PAGE_SIZE_MAX);
});

test('the clamp raises and lowers out-of-range sizes to the bounds', () => {
  assert.equal(clampHeadlinePageSize(5), HEADLINE_PAGE_SIZE_MIN);
  assert.equal(clampHeadlinePageSize(5000), HEADLINE_PAGE_SIZE_MAX);
});

test('unset or nonsensical sizes fall back to the default', () => {
  assert.equal(clampHeadlinePageSize(0), HEADLINE_PAGE_SIZE_DEFAULT);
  assert.equal(clampHeadlinePageSize(-5), HEADLINE_PAGE_SIZE_DEFAULT);
  assert.equal(clampHeadlinePageSize(Number.NaN), HEADLINE_PAGE_SIZE_DEFAULT);
});

test('a page as large as the configured size leaves more to load', async () => {
  const store = await loadWith(50, 50);

  assert.equal(store.headlines.value.length, 50);
  assert.equal(store.hasMore.value, true);
});

test('a short page at the configured size ends the list', async () => {
  const store = await loadWith(50, 30);

  // 30 rows is a full page at the old hard-coded size, so this is the case the
  // constant got wrong: it would have claimed another page existed.
  assert.equal(store.hasMore.value, false);
});

test('the default size still reports more when a full page arrives', async () => {
  const store = await loadWith(HEADLINE_PAGE_SIZE_DEFAULT, HEADLINE_PAGE_SIZE_DEFAULT);

  assert.equal(store.hasMore.value, true);
});
