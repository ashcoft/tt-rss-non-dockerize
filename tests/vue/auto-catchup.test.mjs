import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { catchUpIds, catchupEnabled, passedDuringScroll } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/autoCatchup.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

const row = (overrides) => ({
  id: 1,
  isIntersecting: false,
  wasVisible: true,
  height: 40,
  bottom: 10,
  isRead: false,
  ...overrides,
});

test('a row scrolled past the top is caught up', () => {
  assert.deepEqual(catchUpIds([row({ id: 7, bottom: 10 })], 120), [7]);
});

test('a row still inside the viewport is left alone', () => {
  assert.deepEqual(catchUpIds([row({ isIntersecting: true, bottom: 10 })], 120), []);
});

test('a row below the top edge is left alone', () => {
  assert.deepEqual(catchUpIds([row({ bottom: 200 })], 120), []);
});

test('an already read row is not caught up again', () => {
  assert.deepEqual(catchUpIds([row({ isRead: true })], 120), []);
});

test('a row with no headline id is ignored', () => {
  assert.deepEqual(catchUpIds([row({ id: Number.NaN })], 120), []);
});

// Regression: reloading the list swaps the rows for the loading state, so every
// observed row unmounts with an empty box. That used to be read as "scrolled
// past" and marked the first unread articles of the previous view read — which
// is what happened after moving a feed to another category.
test('a row that left the DOM is not caught up', () => {
  const removed = row({ id: 3, height: 0, bottom: 0 });

  assert.deepEqual(catchUpIds([removed], 120), []);
});

// Regression: a reload keeps the scroll position, so the freshly fetched
// articles land above the viewport without anyone having read them.
test('a row inserted above the viewport is not caught up', () => {
  const inserted = row({ id: 4, wasVisible: false, bottom: 20 });

  assert.deepEqual(catchUpIds([inserted], 120), []);
});

test('a batch keeps only the rows that really scrolled past', () => {
  const rows = [
    row({ id: 1, isIntersecting: true, bottom: 130 }),
    row({ id: 2, height: 0, bottom: 0 }),
    row({ id: 3, bottom: 40 }),
    row({ id: 4, bottom: 300 }),
    row({ id: 5, bottom: 0, isRead: true }),
    row({ id: 6, wasVisible: false, bottom: 40 }),
  ];

  assert.deepEqual(catchUpIds(rows, 120), [3]);
});

test('a row the scroll crossed is passed', () => {
  // Midpoint sat below the old offset and is above the new one.
  assert.equal(passedDuringScroll(140, 200, 100), true);
});

test('a row that was already above the viewport is not passed', () => {
  // Reload case: the fresh page sits above the preserved scroll position.
  assert.equal(passedDuringScroll(40, 200, 100), false);
});

test('a row still below the viewport is not passed', () => {
  assert.equal(passedDuringScroll(260, 200, 100), false);
});

test('scrolling up does not pass rows', () => {
  assert.equal(passedDuringScroll(140, 100, 200), false);
});

// The unread view clears the unread queue, so it marks rows read on scroll even
// when CDM_AUTO_CATCHUP is off and the reader is not in combined mode.
test('the unread view catches up without combined mode or the preference', () => {
  assert.equal(catchupEnabled({ unreadView: true, autoCatchup: false, combined: false }), true);
});

test('combined mode still needs CDM_AUTO_CATCHUP', () => {
  assert.equal(catchupEnabled({ unreadView: false, autoCatchup: false, combined: true }), false);
  assert.equal(catchupEnabled({ unreadView: false, autoCatchup: true, combined: true }), true);
});

test('the standard view leaves rows alone', () => {
  assert.equal(catchupEnabled({ unreadView: false, autoCatchup: true, combined: false }), false);
});
