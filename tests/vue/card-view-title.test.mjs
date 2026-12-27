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
import { compileScopedCss, componentPath, ruleBody, withoutMediaQueries } from './helpers/sfc-style.mjs';

const compiledScopedCss = () => compileScopedCss(componentPath('HeadlinesList.vue'));

/** Body of the first `query { ... }` block, or null when the query is absent. */
function mediaBlock(css, query) {
  const start = css.indexOf(query);
  if (start === -1) return null;
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  return null;
}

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
