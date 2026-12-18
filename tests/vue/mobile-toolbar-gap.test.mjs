/**
 * Regression test for the phone gap between the toolbar and the sticky
 * headline header.
 *
 * The legacy themes reset the app header with an id-qualified selector
 * (`body.ttrss_main #toolbar-frame { padding: 0 }`). A plain class rule in
 * App.vue loses to it, which is what kept the headline list flush against the
 * toolbar no matter how the component was adjusted. The rule therefore has to
 * carry an id as well, and it has to stay inside the phone breakpoint.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse, compileStyle } from 'vue/compiler-sfc';

const filename = fileURLToPath(new URL('../../src/vue/App.vue', import.meta.url));
const SOURCE = readFileSync(filename, 'utf8');
const SELECTOR = 'body.ttrss_main #toolbar-frame[data-v-test]';

function compiledScopedCss() {
  const { descriptor, errors } = parse(SOURCE, { filename });
  assert.deepEqual(errors, []);

  const scoped = descriptor.styles.filter((style) => style.scoped);
  assert.equal(scoped.length, 1, 'App.vue should own exactly one scoped style block');

  const { code, errors: styleErrors } = compileStyle({
    source: scoped[0].content,
    filename,
    id: 'data-v-test',
    scoped: true,
  });
  assert.deepEqual(styleErrors, []);

  return code;
}

function ruleBodies(css, selector) {
  const bodies = [];
  const pattern = new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g');
  let match;
  while ((match = pattern.exec(css)) !== null) bodies.push(match[1]);
  return bodies;
}

test('the phone toolbar keeps a gap above the sticky headline header', () => {
  const css = compiledScopedCss();

  const mediaStart = css.indexOf('@media (max-width: 900px)');
  assert.notEqual(mediaStart, -1, 'the phone breakpoint should still exist');

  const bodies = ruleBodies(css, SELECTOR);
  assert.ok(bodies.length > 0, `expected ${SELECTOR} so the rule outranks body.ttrss_main #toolbar-frame`);

  const index = css.indexOf(`${SELECTOR} {`) === -1 ? css.indexOf(SELECTOR) : css.indexOf(`${SELECTOR} {`);
  assert.ok(index > mediaStart, 'the gap rule belongs to the phone layout');

  const body = bodies.join('\n');
  const padding = body.match(/padding-bottom:\s*([\d.]+)px/);
  assert.ok(padding, 'the rule should add space under the toolbar');
  assert.ok(Number(padding[1]) > 0, 'the gap must be larger than zero');

  assert.match(body, /border-bottom:/, 'a hairline keeps the gap visible on themes where the header and list share a colour');
});

test('the gap rule does not depend on a class-only selector', () => {
  const css = compiledScopedCss();

  // `.app-header[data-v-test]` alone loses to the theme's `body.ttrss_main #toolbar-frame`.
  for (const body of ruleBodies(css, '.app-header[data-v-test]')) {
    assert.doesNotMatch(body, /padding-bottom:\s*[1-9]/, 'padding under the toolbar belongs to the id-qualified rule');
  }
});
