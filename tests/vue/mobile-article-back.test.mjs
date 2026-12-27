/**
 * Regression test for the phone reading pane's way back.
 *
 * On a phone the reading pane covers the headline list, and the only control
 * that leaves it used to be a bare X in the corner of the header. The pane now
 * names it ("→ Articles") below the breakpoint, and the desktop pane keeps the
 * compact X.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { compileScopedCss, ruleBody } from './helpers/sfc-style.mjs';

const ARTICLE_VIEW = fileURLToPath(
  new URL('../../src/vue/components/ArticleView.vue', import.meta.url)
);

const css = () => compileScopedCss(ARTICLE_VIEW).replaceAll(/\s+/g, ' ');
const source = () => readFileSync(ARTICLE_VIEW, 'utf8');

/** The phone block, from the breakpoint to the end of its rule list. */
const phoneBlock = () => {
  const all = css();
  const start = all.indexOf('@media (max-width: 900px)');
  assert.notEqual(start, -1, 'ArticleView has to keep its phone breakpoint');
  return all.slice(start);
};

test('the desktop pane keeps a bare close icon', () => {
  const all = css();
  const arrow = ruleBody(all, '.article-close-arrow');
  const label = ruleBody(all, '.article-close-label');
  assert.ok(arrow, 'the phone arrow needs a rule');
  assert.match(arrow, /display:\s*none/, 'the arrow is phone-only');
  assert.ok(label, 'the phone label needs a rule');
  assert.match(label, /display:\s*none/, 'the label is phone-only');
});

test('the phone header swaps the X for a back arrow with a label', () => {
  const phone = phoneBlock();

  const icon = ruleBody(phone, '.article-close-icon');
  assert.ok(icon, 'the phone layout has to hide the X');
  assert.match(icon, /display:\s*none/);

  const arrow = ruleBody(phone, '.article-close-arrow');
  assert.ok(arrow, 'the phone layout has to show the back arrow');
  assert.match(arrow, /display:\s*(inline-)?flex/);

  const label = ruleBody(phone, '.article-close-label');
  assert.ok(label, 'the phone layout has to show the label');
  assert.match(label, /display:\s*(inline|block)/);
});

test('the close control names itself for assistive technology', () => {
  const markup = source();
  assert.match(
    markup,
    /aria-label="Back to the article list"/,
    'the pane close button needs a spoken name, not just an icon'
  );
  assert.match(markup, /@click="closeArticle"/, 'the control still closes the pane');
});
