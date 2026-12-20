/**
 * Regression test for wide article media in combined (CDM) mode.
 *
 * Newsletter feeds wrap their images in `<table width="600">`. The image then
 * sizes against that fixed table width instead of the column, so `max-width:
 * 100%` on the image never makes it shrink: the row overflows the pane and the
 * picture is clipped instead of scaled. Capping the table at the column width
 * makes the image follow the pane at every viewport size.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileScopedCss, componentPath, rules, withoutMediaQueries } from './helpers/sfc-style.mjs';

const CSS = withoutMediaQueries(compileScopedCss(componentPath('HeadlinesList.vue')));

test('a width-attributed table inside an expanded row is capped at the column', () => {
  const tableRules = rules(CSS).filter(
    (rule) => rule.selector.includes('cdm-content-inner') && /\btable\b/.test(rule.selector)
  );

  assert.equal(tableRules.length, 1, 'the CDM body needs exactly one table rule');
  assert.match(
    tableRules[0].body,
    /max-width:\s*100%/,
    'the table has to shrink with the column so images inside it can scale'
  );
});

test('the image itself keeps the Bootstrap-style cap', () => {
  const imageRules = rules(CSS).filter(
    (rule) => rule.selector.includes('cdm-content-inner') && /\bimg\b/.test(rule.selector)
  );

  assert.equal(imageRules.length, 1, 'the CDM body needs exactly one image rule');
  assert.match(imageRules[0].body, /max-width:\s*100%/);
  assert.match(imageRules[0].body, /height:\s*auto/);
});
