/**
 * Guards around the reader's place: the view a reload may touch and the row the
 * cursor returns to.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { viewKey, cursorRestoreCandidates, shouldAnnounceArticle } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/readerPlace.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

const ALL = -4;

test('the view key separates feeds and the combined/three-panel mode', () => {
  assert.equal(viewKey(5, false, ALL), viewKey(5, false, ALL));
  assert.notEqual(viewKey(5, false, ALL), viewKey(6, false, ALL), 'another feed is another view');
  assert.notEqual(viewKey(5, false, ALL), viewKey(5, true, ALL), 'a category is another view');
});

test('a view key treats an unset feed as All Articles', () => {
  assert.equal(viewKey(null, false, ALL), viewKey(ALL, false, ALL));
});

test('three-panel mode prefers the open article, then the cursor row', () => {
  assert.deepEqual(cursorRestoreCandidates({ combined: false, cursorId: 2, articleId: 1 }), [1, 2]);
  assert.deepEqual(cursorRestoreCandidates({ combined: false, cursorId: 2, articleId: null }), [2]);
});

test('combined mode prefers the cursor row, since expanded rows are not opened', () => {
  assert.deepEqual(cursorRestoreCandidates({ combined: true, cursorId: 2, articleId: 1 }), [2, 1]);
  assert.deepEqual(cursorRestoreCandidates({ combined: true, cursorId: null, articleId: 1 }), [1]);
  assert.deepEqual(cursorRestoreCandidates({ combined: true, cursorId: null, articleId: null }), []);
});

test('only the article still on screen is announced', () => {
  assert.equal(shouldAnnounceArticle(7, 7), true);
  assert.equal(shouldAnnounceArticle(7, 8), false, 'a newer article won the pane');
  assert.equal(shouldAnnounceArticle(7, null), false, 'loadArticle left no article');
});
