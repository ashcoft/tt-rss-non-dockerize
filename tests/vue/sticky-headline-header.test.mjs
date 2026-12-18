/**
 * Regression test for the sticky headline header on phones.
 *
 * The row header is switched to `position: sticky` while its article body
 * scrolls (HeadlinesList's sticky observers). Neither the core nor the themes
 * paint that header, so an article scrolled under it showed through: the text
 * of the article and the text of the header overlapped, which reads as the
 * header blocking the article. The header has to stay opaque on every theme.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse, compileStyle } from 'vue/compiler-sfc';

const filename = fileURLToPath(new URL('../../src/vue/components/HeadlinesList.vue', import.meta.url));
const SOURCE = readFileSync(filename, 'utf8');

function compiledScopedCss() {
  const { descriptor, errors } = parse(SOURCE, { filename });
  assert.deepEqual(errors, []);

  const scoped = descriptor.styles.filter((style) => style.scoped);
  assert.equal(scoped.length, 1, 'HeadlinesList.vue should own one scoped style block');

  const { code, errors: styleErrors } = compileStyle({
    source: scoped[0].content,
    filename,
    id: 'data-v-test',
    scoped: true,
  });
  assert.deepEqual(styleErrors, []);

  return code;
}

function ruleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  return match ? match[1] : null;
}

test('a stuck expanded header paints an opaque surface', () => {
  const css = compiledScopedCss();
  const body = ruleBody(css, '.headlines-list-content > .cdm.expanded > .header[data-is-stuck][data-v-test]');

  assert.ok(body, 'the stuck header of an expanded row should paint a background');

  const background = body.match(/background(?:-color)?:\s*([^;]+);/);
  assert.ok(background, 'the header needs a background so the article cannot show through it');
  assert.doesNotMatch(background[1], /\btransparent\b|\bnone\b|\bunset\b|\binitial\b/);
  assert.match(background[1], /var\(--v-theme-surface\)/, 'the background should follow the theme, not a fixed colour');

  assert.match(body, /z-index:\s*\d+/, 'the header has to paint above the article it covers');

  // The feedly theme ships `background: #ffffffe6 !important` for this header,
  // so a themed colour only wins if it is important too.
  assert.match(body, /background:\s*[^;]+!important/, 'the themed background has to outrank the theme\'s !important white');
});
