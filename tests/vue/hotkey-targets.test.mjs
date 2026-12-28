/**
 * Article hotkey targets: the ids a toggle applies to, the pane the scroll keys
 * drive, and the cursor move that opens (and therefore reads) the next article.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { hotkeyArticleIds, scrollPaneFor, moveCursorAndOpen } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/hotkeyTargets.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

test('a toggle hotkey acts on the selection when rows are selected', () => {
  assert.deepEqual(hotkeyArticleIds([3, 7], 42), [3, 7]);
});

test('a toggle hotkey falls back to the row under the cursor', () => {
  assert.deepEqual(hotkeyArticleIds([], 42), [42]);
});

test('a toggle hotkey with no selection and no cursor targets nothing', () => {
  assert.deepEqual(hotkeyArticleIds(new Set(), null), []);
});

test('tree-panel scrolling drives the reading pane once an article is open', () => {
  assert.equal(scrollPaneFor(false, true), 'article');
});

test('an empty reading pane leaves the scroll keys on the headline list', () => {
  assert.equal(scrollPaneFor(false, false), 'headlines');
});

test('combined mode scrolls the headline list', () => {
  assert.equal(scrollPaneFor(true, true), 'headlines');
});

test('a cursor move outside combined mode opens the row, which marks it read', () => {
  const calls = [];
  const opened = moveCursorAndOpen(
    {
      cursorId: 7,
      moveCursor: (delta) => {
        calls.push(delta);
        return { id: 42 };
      },
      openCursor: () => calls.push('open'),
      combined: false,
    },
    1
  );

  assert.equal(opened, true);
  assert.deepEqual(calls, [1, 'open']);
});

test('a cursor move in combined mode only expands, never opens the pane', () => {
  const calls = [];
  const opened = moveCursorAndOpen(
    {
      cursorId: 7,
      moveCursor: (delta) => {
        calls.push(delta);
        return { id: 42 };
      },
      openCursor: () => calls.push('open'),
      combined: true,
    },
    1
  );

  assert.equal(opened, false);
  assert.deepEqual(calls, [1]);
});

test('a move past the end of the list opens nothing', () => {
  const calls = [];
  const opened = moveCursorAndOpen(
    {
      cursorId: 7,
      moveCursor: () => null,
      openCursor: () => calls.push('open'),
      combined: false,
    },
    1
  );

  assert.equal(opened, false);
  assert.deepEqual(calls, []);
});

test('a move the store clamps at the end of the list reopens nothing', () => {
  const calls = [];
  const opened = moveCursorAndOpen(
    {
      cursorId: 42,
      moveCursor: () => ({ id: 42 }),
      openCursor: () => calls.push('open'),
      combined: false,
    },
    1
  );

  assert.equal(opened, false);
  assert.deepEqual(calls, []);
});
