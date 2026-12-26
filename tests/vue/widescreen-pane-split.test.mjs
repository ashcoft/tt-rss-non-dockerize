/**
 * Regression test for the wide-screen pane split.
 *
 * Wide-screen mode hides the feed tree behind a drawer, so the headline list
 * used to grow into the tree's 20% as well and split the row 50/50 with the
 * reading pane. On a desktop that reads as an oversized title list, and it kept
 * growing with the monitor. The phone layout never showed it because the
 * article pane covers the list there.
 *
 * The list keeps its share of the row but stops growing past the width the five
 * column row was built for, and its floor is the same one the splitter enforces
 * so the default and a dragged pane never disagree.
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

/** The `flex` shorthand a wide-screen rule sizes a pane with. */
const paneFlex = (css, selector) => {
  const body = rule(css, selector);
  assert.ok(body, `${selector} needs a wide-screen flex rule`);

  const flex = body.match(/flex:\s*([^;]+);/);
  assert.ok(flex, `${selector} has to be sized by flex`);
  return flex[1].replaceAll(/\s+/g, ' ');
};

test('the list keeps the flexible side of the wide-screen row', () => {
  const css = appCss();

  assert.equal(
    rule(css, '.wide-screen .content[data-v-test]'),
    null,
    'the list needs no wide-screen override: it grows into what the rigid pane leaves'
  );
  assert.match(
    rule(css, '.content[data-v-test]') ?? '',
    /flex: 1;/,
    'the base rule still gives the list the leftover width'
  );
});

test('the reading pane takes the rest of the row, bounded by the list floor and cap', () => {
  const flex = paneFlex(appCss(), '.wide-screen .article-panel[data-v-test]');

  assert.match(
    flex,
    /^0 0 calc\(100% - clamp\(\d+px, \d+%, \d+px\) - var\(--ttrss-splitter-size\)\)$/,
    'the pane should fill what the list leaves, minus the handle, bounded by the list floor and cap'
  );
});

test('the splitter strip is reserved so the list receives its whole share', () => {
  const css = appCss();

  assert.match(
    rule(css, '.sidebar-splitter[data-v-test]') ?? '',
    /flex: 0 0 var\(--ttrss-splitter-size\)/,
    'the handle should take its width from the shared property'
  );
  assert.match(
    rule(css, '.article-splitter[data-v-test]') ?? '',
    /flex: 0 0 var\(--ttrss-splitter-size\)/,
    'the article handle should take its width from the shared property'
  );
  assert.match(
    rule(css, '.ttrss-app[data-v-test]') ?? '',
    /--ttrss-splitter-size: \d+px/,
    'the shell should define the handle width the pane maths subtracts'
  );
});

test('the drag ceiling leaves room for the list and the handle', () => {
  const source = readFileSync(APP_VUE, 'utf8');
  const ceiling = source.match(/max: Math\.max\(ARTICLE_MIN_WIDTH, windowWidth\.value - ARTICLE_MIN_LIST_WIDTH - SPLITTER_SIZE\)/);

  assert.ok(ceiling, 'the pane ceiling has to reserve the list minimum and the handle, or a drag can squeeze the list under it');
});

test('the handle width is one number for the CSS and the drag bounds', () => {
  const source = readFileSync(APP_VUE, 'utf8');
  const script = source.match(/const SPLITTER_SIZE = (\d+);/);
  assert.ok(script, 'the drag bounds should name the handle width');

  assert.ok(
    source.includes(`--ttrss-splitter-size: ${script[1]}px;`),
    'the CSS property and SPLITTER_SIZE have to be the same number'
  );
});

test('the list floor is the width the splitter already treats as the minimum', () => {
  const source = readFileSync(APP_VUE, 'utf8');
  const floor = source.match(/const ARTICLE_MIN_LIST_WIDTH = (\d+);/);
  assert.ok(floor, 'the splitter should keep its minimum list width in one constant');

  const body = rule(appCss(), '.wide-screen .article-panel[data-v-test]') ?? '';
  assert.ok(
    body.replaceAll(/\s+/g, ' ').includes(`clamp(${floor[1]}px,`),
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
