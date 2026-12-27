/**
 * Regression tests for the grid card list.
 *
 * A card is far narrower than the list pane it sits in, so the two sizes have
 * to be kept apart: the column floor must not exceed the pane (a wider column
 * is clipped past the right edge on a phone), and the header has to be measured
 * against the card, otherwise the headline collapses into a narrow middle
 * column while the fixed cells keep their room.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileScopedCss, componentPath, ruleBody } from './helpers/sfc-style.mjs';

const LIST = componentPath('HeadlinesList.vue');
const css = () => compileScopedCss(LIST).replaceAll(/\s+/g, ' ');

test('the card column floor never exceeds the pane it is drawn in', () => {
  const grid = ruleBody(css(), '.headlines-grid[data-v-test] {');
  assert.ok(grid, 'the grid needs a rule');

  const columns = grid.match(/grid-template-columns:\s*([^;]+);/);
  assert.ok(columns, 'the grid needs a column template');
  assert.match(
    columns[1],
    /minmax\(\s*min\([^)]*100%\)/,
    'the column floor has to be clamped to the container width'
  );
});

test('the card column floor matches the list minimum width', () => {
  const grid = ruleBody(css(), '.headlines-grid[data-v-test] {');
  const columns = grid.match(/grid-template-columns:\s*([^;]+);/);
  const floor = columns[1].match(/minmax\(\s*min\(\s*(\d+)px/);

  assert.ok(floor, 'the floor has to be a pixel value');
  assert.ok(
    Number(floor[1]) <= 420,
    `a ${floor[1]}px floor tiles one card per row in the list pane`
  );
});

test('a card measures its header against itself', () => {
  const card = ruleBody(css(), '.headlines-grid > .v-list-item[data-v-test] {');
  const open = ruleBody(css(), '.headlines-grid > .v-list-item[data-v-test]:not(.expanded) {');

  assert.ok(card, 'the card rule has to exist');
  assert.ok(open, 'an open row needs its own rule');
  assert.match(open, /container-type:\s*inline-size/, 'the header query needs a container on the card');
  assert.doesNotMatch(
    card,
    /container-type:/,
    'an open row must stay out of the container: layout containment would trap the article it positions'
  );
});
