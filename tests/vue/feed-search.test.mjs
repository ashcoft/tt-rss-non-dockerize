import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { feedMatchesQuery, feedAutocompleteMatches, filterFeedGroupsByQuery } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/feedSearch.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

const feeds = [
  { id: 1, title: 'Xylophone Weekly', feed_url: 'https://rss.test/one.xml', site_url: 'https://site-one.test', cat_id: 10 },
  { id: 2, title: 'Ars Technica', feed_url: 'https://rss.test/two.xml', site_url: 'https://site-two.test', cat_id: 20 },
  { id: 3, title: 'Local News', feed_url: 'https://rss.test/three.xml', site_url: 'https://site-three.test', cat_id: 10 },
];

const categoryTitle = (feed) => (feed.cat_id === 10 ? 'Science' : 'Technology');

test('a single typed character matches the title', () => {
  assert.equal(feedMatchesQuery(feeds[0], 'k', categoryTitle(feeds[0])), true);
  assert.equal(feedMatchesQuery(feeds[1], 'k', categoryTitle(feeds[1])), false);
  assert.equal(feedMatchesQuery(feeds[2], 'k', categoryTitle(feeds[2])), false);
});

test('matching is case-insensitive and trims surrounding space', () => {
  assert.equal(feedMatchesQuery(feeds[1], '  ARS  ', categoryTitle(feeds[1])), true);
});

test('the feed URL is searchable on its own', () => {
  assert.equal(feedMatchesQuery(feeds[0], 'one.xml'), true);
  assert.equal(feedMatchesQuery(feeds[1], 'one.xml'), false);
});

test('the site URL is searchable on its own', () => {
  assert.equal(feedMatchesQuery(feeds[2], 'site-three.test'), true);
  assert.equal(feedMatchesQuery(feeds[1], 'site-three.test'), false);
});

test('the category name is searchable', () => {
  assert.equal(feedMatchesQuery(feeds[0], 'science', categoryTitle(feeds[0])), true);
  assert.equal(feedMatchesQuery(feeds[1], 'science', categoryTitle(feeds[1])), false);
});

test('a cleared or null query matches every feed', () => {
  assert.equal(feedMatchesQuery(feeds[0], '   '), true);
  assert.equal(feedMatchesQuery(feeds[0], null), true);
});

test('a feed with optional URL fields does not break matching', () => {
  assert.equal(feedMatchesQuery({ id: 4, title: 'Bare Feed' }, 'bare'), true);
  assert.equal(feedMatchesQuery({ id: 4, title: 'Bare Feed' }, 'missing'), false);
});

test('the autocomplete filter unwraps the internal item', () => {
  assert.equal(
    feedAutocompleteMatches('Xylophone Weekly', 'k', { raw: feeds[0] }, null, categoryTitle),
    true
  );
  assert.equal(
    feedAutocompleteMatches('Xylophone Weekly', 'ars', { raw: feeds[0] }, null, categoryTitle),
    false
  );
});

test('the autocomplete keeps the selected feed pinned when it stops matching', () => {
  assert.equal(
    feedAutocompleteMatches('Ars Technica', 'xylophone', { raw: feeds[1] }, 2, categoryTitle),
    true
  );
});

const groups = [
  { key: 'cat-1', title: 'Science', depth: 0, count: 2, feeds: [feeds[0]] },
  { key: 'cat-1-child', title: 'Physics', depth: 1, count: 1, feeds: [feeds[2]] },
  { key: 'cat-2', title: 'Technology', depth: 0, count: 1, feeds: [feeds[1]] },
];

test('a matched parent category keeps its whole subtree', () => {
  const result = filterFeedGroupsByQuery(groups, 'science', categoryTitle);
  assert.deepEqual(result.map(group => group.key), ['cat-1', 'cat-1-child']);
});

test('a matched child category keeps only that child group', () => {
  const result = filterFeedGroupsByQuery(groups, 'physics', categoryTitle);
  assert.deepEqual(result.map(group => group.key), ['cat-1-child']);
});

test('a feed match keeps only the matching feeds in its group', () => {
  const result = filterFeedGroupsByQuery(groups, 'ars', categoryTitle);
  assert.deepEqual(result.map(group => group.key), ['cat-2']);
  assert.deepEqual(result[0].feeds.map(feed => feed.id), [2]);
  assert.equal(result[0].count, 1);
});

test('a matched parent does not swallow the next top-level category', () => {
  const result = filterFeedGroupsByQuery(groups, 'science', categoryTitle);
  assert.equal(result.some(group => group.key === 'cat-2'), false);
});

test('a parent header counts matching feeds in its retained children', () => {
  const result = filterFeedGroupsByQuery(groups, 'rss.test', categoryTitle);
  const parent = result.find(group => group.key === 'cat-1');
  const child = result.find(group => group.key === 'cat-1-child');
  assert.equal(parent.count, 2, 'parent count includes the matching child feed');
  assert.equal(child.count, 1);
});

test('a null group query restores the whole tree', () => {
  assert.equal(filterFeedGroupsByQuery(groups, null, categoryTitle).length, groups.length);
});

test('filtered groups recompute unread from matching feeds only', () => {
  const groupsWithUnread = [
    { key: 'cat-1', title: 'Science', depth: 0, count: 2, unread: 7, feeds: [{ ...feeds[0], unread: 2 }] },
    { key: 'cat-1-child', title: 'Physics', depth: 1, count: 1, unread: 5, feeds: [{ ...feeds[2], unread: 5 }] },
    { key: 'cat-2', title: 'Technology', depth: 0, count: 1, unread: 3, feeds: [{ ...feeds[1], unread: 3 }] },
  ];

  const titleOnly = filterFeedGroupsByQuery(groupsWithUnread, 'k', categoryTitle);
  const parent = titleOnly.find(group => group.key === 'cat-1');
  assert.equal(parent.count, 1);
  assert.equal(parent.unread, 2, 'hidden child feeds must not contribute unread');

  const both = filterFeedGroupsByQuery(groupsWithUnread, 'rss.test', categoryTitle);
  assert.equal(both.find(group => group.key === 'cat-1').unread, 7);
});
