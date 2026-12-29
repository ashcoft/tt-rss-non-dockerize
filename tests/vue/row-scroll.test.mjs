import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { rowScrollOffset } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/rowScroll.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

/** A 600px viewport starting at y=100 with 40px rows. */
const view = (rowTop) => ({
  containerTop: 100,
  containerHeight: 600,
  rowTop,
  rowHeight: 40,
});

test('a row already inside the viewport is left alone', () => {
  assert.equal(rowScrollOffset(view(300)), null);
});

test('a row above the viewport is brought in with context above it', () => {
  assert.equal(rowScrollOffset(view(80)), -20 - 48);
});

test('a row below the viewport moves only by its overflow plus context', () => {
  // The row ends 40px below the viewport, so it needs 40 + 48.
  assert.equal(rowScrollOffset(view(700)), 40 + 48);
});

test('a row one step below the edge does not jump a page', () => {
  // Stepping down from the last visible row must scroll by about a row.
  assert.equal(rowScrollOffset(view(661)), 1 + 48);
});

test('a row flush with both edges counts as visible', () => {
  assert.equal(rowScrollOffset(view(100)), null);
  assert.equal(rowScrollOffset(view(660)), null);
});

test('a row taller than the viewport aligns its top', () => {
  assert.equal(
    rowScrollOffset({ containerTop: 100, containerHeight: 300, rowTop: 400, rowHeight: 500 }),
    300
  );
  assert.equal(
    rowScrollOffset({ containerTop: 100, containerHeight: 300, rowTop: 100, rowHeight: 500 }),
    null
  );
});
