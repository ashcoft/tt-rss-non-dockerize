/**
 * Regression test for the headline in a card-view tile.
 *
 * Card view tiles the expanded rows into 340-520px columns. The combined header
 * is a five-column grid (controls, title, feed pill, date, actions) whose fixed
 * cells take ~350px, so in a tile the title track collapsed to a sliver: the
 * article rendered without a visible headline. Above the phone breakpoint a
 * tile has to stack the headline under the controls, like the phone layout.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { componentCss, mediaBlock, ruleBody, withoutMediaQueries } from './helpers/sfc-style.mjs';

const compiledScopedCss = () => componentCss('HeadlinesList.vue');

// The source wraps this selector over two lines, so match the unique head of it.
const gridHeaderSelector = "#headlines-frame[data-enable-grid='true']";

test('a card-view tile puts the headline on its own row', () => {
  const css = compiledScopedCss();
  const wide = mediaBlock(css, '@media not all and (max-width: 900px)');
  assert.ok(wide, 'the tile header belongs to the complement of the phone breakpoint');

  const body = ruleBody(wide, gridHeaderSelector);
  assert.ok(body, 'the grid-mode header has to restate its template');
  assert.match(body, /title title title title/, 'the headline needs the full tile width');
  assert.match(
    body,
    /grid-template-columns:\s*auto\s+minmax\(0,\s*1fr\)\s+auto\s+auto\s*!important/,
    'four tracks: the controls, a flexing title, the date and the actions'
  );
});

test('a collapsed tile keeps the headline off the controls row', () => {
  const css = compiledScopedCss();
  const wide = mediaBlock(css, '@media not all and (max-width: 900px)');

  // The feedly theme pins `.titleWrap` to the first row of a collapsed card,
  // which would put the headline back on top of the controls and the date.
  // The selector wraps over two lines in the compiled block, so match the tail.
  const body = ruleBody(wide, '.titleWrap[data-v-test]');
  assert.ok(body, 'the tile title needs its row stated');
  assert.match(body, /grid-row-start:\s*2\s*!important/, 'the headline belongs on the second row');
});

test('a full-width combined row keeps its one-line header', () => {
  const css = withoutMediaQueries(compiledScopedCss());
  const body = ruleBody(css, '#content-wrap#content-wrap .headlines-list-content > .cdm > .header[data-v-test]');
  assert.ok(body, 'the combined header rule is still there');
  assert.match(
    body,
    /grid-template-areas:\s*"left title feed updated right"/,
    'a wide row shows the feed, the headline and the date on one line'
  );
});
