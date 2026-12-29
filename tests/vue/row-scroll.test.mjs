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

test('a row just above the viewport gets its top margin', () => {
  assert.equal(rowScrollOffset(view(80)), -20 - 48);
});

test('a row below the viewport is brought up with context above it', () => {
  // Row ends at 740, viewport ends at 700.
  assert.equal(rowScrollOffset(view(700)), 600 - 48);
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
});
