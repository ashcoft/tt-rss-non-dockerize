import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { feedMatchesQuery, filterFeedsByQuery, filterFeedGroupsByQuery } = loadTsModule(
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

test('a single typed character already narrows the list by title', () => {
  const result = filterFeedsByQuery(feeds, 'k', null, categoryTitle);
  assert.deepEqual(result.map(feed => feed.id), [1]);
});

test('matching is case-insensitive and trims surrounding space', () => {
  const result = filterFeedsByQuery(feeds, '  ARS  ', null, categoryTitle);
  assert.deepEqual(result.map(feed => feed.id), [2]);
});

test('the feed URL is searchable on its own', () => {
  assert.deepEqual(
    filterFeedsByQuery(feeds, 'one.xml', null, categoryTitle).map(feed => feed.id),
    [1]
  );
});

test('the site URL is searchable on its own', () => {
  assert.deepEqual(
    filterFeedsByQuery(feeds, 'site-three.test', null, categoryTitle).map(feed => feed.id),
    [3]
  );
});

test('the category name is searchable', () => {
  const result = filterFeedsByQuery(feeds, 'science', null, categoryTitle);
  assert.deepEqual(result.map(feed => feed.id), [1, 3]);
});

test('a cleared or null query restores every feed', () => {
  assert.equal(filterFeedsByQuery(feeds, '   ', null, categoryTitle).length, feeds.length);
  assert.equal(filterFeedsByQuery(feeds, null, null, categoryTitle).length, feeds.length);
});

test('the current selection stays visible even when it no longer matches', () => {
  const result = filterFeedsByQuery(feeds, 'xylophone', 2, categoryTitle);
  assert.deepEqual(result.map(feed => feed.id), [2, 1]);
});

test('a feed with optional URL fields does not break matching', () => {
  assert.equal(feedMatchesQuery({ id: 4, title: 'Bare Feed' }, 'bare'), true);
  assert.equal(feedMatchesQuery({ id: 4, title: 'Bare Feed' }, 'missing'), false);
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
