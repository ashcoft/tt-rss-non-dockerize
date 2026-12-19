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
  // Plain string scan: no RegExp is built from a variable here, so nothing can
  // be flagged as a dynamic pattern.
  const start = css.indexOf(selector);
  if (start === -1) return null;
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  if (open === -1 || close === -1) return null;
  return css.slice(open + 1, close);
}

function withoutMediaQueries(css) {
  // Drop balanced `@media { ... }` blocks so a rule can be checked as one that
  // applies at every width.
  let out = '';
  let i = 0;
  while (i < css.length) {
    if (!css.startsWith('@media', i)) {
      out += css[i];
      i += 1;
      continue;
    }
    let depth = 0;
    let j = css.indexOf('{', i);
    for (; j < css.length; j += 1) {
      if (css[j] === '{') depth += 1;
      else if (css[j] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    i = j + 1;
  }
  return out;
}

function mediaBlock(css, query) {
  // Body of the first `query { ... }` block, or null when the query is absent.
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

test('an expanded header paints an opaque surface', () => {
  const css = compiledScopedCss();
  const body = ruleBody(css, '.headlines-list-content > .cdm.expanded > .header[data-v-test]');

  assert.ok(body, 'the header of an expanded row should paint a background');

  const background = body.match(/background(?:-color)?:\s*([^;]+);/);
  assert.ok(background, 'the header needs a background so the article cannot show through it');
  assert.doesNotMatch(background[1], /\btransparent\b|\bnone\b|\bunset\b|\binitial\b/);
  assert.match(background[1], /var\(--v-theme-surface\)/, 'the background should follow the theme, not a fixed colour');

  assert.match(body, /z-index:\s*\d+/, 'the header has to paint above the article it covers');

  // The feedly theme ships `background: #ffffffe6 !important` for this header,
  // so a themed colour only wins if it is important too.
  assert.match(body, /background:\s*[^;]+!important/, 'the themed background has to outrank the theme\'s !important white');
});

test('the pinned header sits at the top of the list at every width', () => {
  const css = withoutMediaQueries(compiledScopedCss());
  const body = ruleBody(css, '#content-wrap#content-wrap .headlines-list-content > .cdm > .header[data-v-test]');

  assert.ok(body, 'the header needs a sticky offset that does not depend on the viewport width');

  // Feedly pulls its expanded header up by a headline height and the grid cards
  // lift theirs by 8px, both for the legacy scroll container. Pinning at zero
  // is what keeps the article from scrolling through the band above the header.
  assert.match(body, /top:\s*0\s*!important/, 'the header has to pin to the top of the list, not a theme offset');
});

test('the Feedly row shift is neutralised without touching the pull-refresh badge', () => {
  const body = ruleBody(
    compiledScopedCss(),
    ".v-application[class*='v-theme--feedly'] #content-wrap#content-wrap #headlines-frame[data-v-test] > :not(.pull-refresh)"
  );

  assert.ok(body, 'the feedly theme translates every row down by a headline height');
  assert.match(body, /transform:\s*none\s*!important/, 'the row shift has to be dropped so the header can reach the list top');
});

test('the pinned Feedly header keeps one row of padding above the phone breakpoint', () => {
  const css = compiledScopedCss();
  const wide = mediaBlock(css, '@media not all and (max-width: 900px)');
  assert.ok(wide, 'the padding reset belongs to the complement of the phone breakpoint');

  const selector =
    ".v-application[class*='v-theme--feedly'] #content-wrap#content-wrap .headlines-list-content > .cdm.expanded > .header[data-v-test]";
  const body = ruleBody(wide, selector);
  assert.ok(body, 'the reset has to target the expanded header, not every row');
  assert.match(body, /padding:\s*[^;]+!important/, 'the headline-height padding would make the pinned band several rows tall');

  const phone = mediaBlock(css, '@media (max-width: 900px)');
  assert.ok(phone, 'the phone block should still exist');
  assert.equal(ruleBody(phone, selector), null, 'the wide-screen padding reset must not apply on phones');
});
