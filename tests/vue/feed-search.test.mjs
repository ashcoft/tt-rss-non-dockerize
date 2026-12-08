import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { feedMatchesQuery, filterFeedsByQuery } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/feedSearch.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

const feeds = [
  { id: 1, title: 'Quanta Magazine', feed_url: 'https://example.com/quanta.xml', site_url: 'https://quanta.example', cat_id: 10 },
  { id: 2, title: 'Ars Technica', feed_url: 'https://arstechnica.com/feed', site_url: 'https://arstechnica.com', cat_id: 20 },
  { id: 3, title: 'Local News', feed_url: 'https://local.example/rss', site_url: 'https://local.example', cat_id: 10 },
];

const categoryTitle = (feed) => (feed.cat_id === 10 ? 'Science' : 'Technology');

test('a single typed character already narrows the list', () => {
  const result = filterFeedsByQuery(feeds, 'q', null, categoryTitle);
  assert.deepEqual(result.map(feed => feed.id), [1]);
});

test('matching is case-insensitive and trims surrounding space', () => {
  const result = filterFeedsByQuery(feeds, '  ARS  ', null, categoryTitle);
  assert.deepEqual(result.map(feed => feed.id), [2]);
});

test('the feed URL and site URL are searchable', () => {
  assert.deepEqual(
    filterFeedsByQuery(feeds, 'local.example', null, categoryTitle).map(feed => feed.id),
    [3]
  );
  assert.deepEqual(
    filterFeedsByQuery(feeds, 'arstechnica.com/feed', null, categoryTitle).map(feed => feed.id),
    [2]
  );
});

test('the category name is searchable', () => {
  const result = filterFeedsByQuery(feeds, 'science', null, categoryTitle);
  assert.deepEqual(result.map(feed => feed.id), [1, 3]);
});

test('an empty query restores every feed', () => {
  assert.equal(filterFeedsByQuery(feeds, '   ', null, categoryTitle).length, feeds.length);
});

test('the current selection stays visible even when it no longer matches', () => {
  const result = filterFeedsByQuery(feeds, 'quanta', 2, categoryTitle);
  assert.deepEqual(result.map(feed => feed.id), [2, 1]);
});

test('a feed with optional URL fields does not break matching', () => {
  assert.equal(feedMatchesQuery({ id: 4, title: 'Bare Feed' }, 'bare'), true);
  assert.equal(feedMatchesQuery({ id: 4, title: 'Bare Feed' }, 'missing'), false);
});
