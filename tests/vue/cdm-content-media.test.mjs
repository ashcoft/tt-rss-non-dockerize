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

function rules(css) {
  // Flat scan of top-level rules; the style block has no nesting here.
  const out = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open === -1) break;
    const close = css.indexOf('}', open);
    if (close === -1) break;
    out.push({ selector: css.slice(i, open).trim(), body: css.slice(open + 1, close) });
    i = close + 1;
  }
  return out;
}

test('a width-attributed table inside an expanded row is capped at the column', () => {
  const css = withoutMediaQueries(compiledScopedCss());
  const tableRules = rules(css).filter(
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
  const css = withoutMediaQueries(compiledScopedCss());
  const imageRules = rules(css).filter(
    (rule) => rule.selector.includes('cdm-content-inner') && /\bimg\b/.test(rule.selector)
  );

  assert.equal(imageRules.length, 1, 'the CDM body needs exactly one image rule');
  assert.match(imageRules[0].body, /max-width:\s*100%/);
  assert.match(imageRules[0].body, /height:\s*auto/);
});
