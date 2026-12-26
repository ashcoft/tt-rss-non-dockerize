/**
 * Regression test for the wide-screen pane split.
 *
 * Wide-screen mode hides the feed tree behind a drawer, so the headline list
 * used to grow into the tree's 20% as well and filled half the row. On a desktop
 * that reads as an oversized title list next to a cramped article - the phone
 * layout never showed it because the article pane covers the list there.
 *
 * Legacy kept the tree in flow and gave the list 40% of the row. The list keeps
 * that share, capped for ultrawide monitors, and the floor is the same one the
 * splitter enforces so the default and a dragged pane never disagree.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { compileScopedCss, ruleBody } from './helpers/sfc-style.mjs';

const APP_VUE = fileURLToPath(new URL('../../src/vue/App.vue', import.meta.url));

/** Compiled scoped CSS with every run of whitespace collapsed. */
const appCss = () => compileScopedCss(APP_VUE).replaceAll(/\s+/g, ' ');

const rule = (css, selector) => ruleBody(css, selector);

test('the headline list keeps the legacy share of the wide-screen row', () => {
  const body = rule(appCss(), '.wide-screen .content[data-v-test]');

  assert.ok(body, 'the list pane needs a wide-screen flex rule');
  assert.match(body.replaceAll(/\s+/g, ' '), /flex: (?:1 1 )?40%/, 'the list should keep the 40% legacy gave it, not half the row');
});

test('the reading pane takes the rest of the row up to the list cap', () => {
  const body = rule(appCss(), '.wide-screen .article-panel[data-v-test]');

  assert.ok(body, 'the article pane needs a wide-screen flex rule');

  const flex = body.match(/flex:\s*([^;]+);/);
  assert.ok(flex, 'the pane has to be sized by flex');
  assert.match(
    flex[1].replaceAll(/\s+/g, ' '),
    /^0 0 calc\(100% - clamp\(\d+px, 40%, \d+px\)\)$/,
    'the pane should fill what the list leaves, bounded by the list floor and cap'
  );
});

test('the list floor is the width the splitter already treats as the minimum', () => {
  const source = readFileSync(APP_VUE, 'utf8');
  const floor = source.match(/const ARTICLE_MIN_LIST_WIDTH = (\d+);/);
  assert.ok(floor, 'the splitter should keep its minimum list width in one constant');

  const body = rule(appCss(), '.wide-screen .article-panel[data-v-test]') ?? '';
  assert.match(
    body.replaceAll(/\s+/g, ' '),
    new RegExp(`clamp\\(${floor[1]}px, 40%,`),
    'the CSS floor and ARTICLE_MIN_LIST_WIDTH have to be the same number'
  );
});

test('phones keep the reading pane at the viewport width', () => {
  const css = appCss();
  const phoneStart = css.indexOf('@media (max-width: 900px)');
  assert.notEqual(phoneStart, -1, 'the phone breakpoint should still exist');

  const body = rule(css.slice(phoneStart), '.article-panel[data-v-test]');
  assert.ok(body, 'the phone layout has to override the pane sizing');
  assert.match(body, /flex: 1 1 auto !important/, 'below the breakpoint the article pane fills the screen, not a share of a row');
});
