import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse, compileStyle } from 'vue/compiler-sfc';

/** Absolute path to a component under `src/vue/components`. */
export const componentPath = (name) =>
  fileURLToPath(new URL(`../../../src/vue/components/${name}`, import.meta.url));

/** Compile the single scoped style block of an SFC, ready for selector checks. */
export function compileScopedCss(filename) {
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  assert.deepEqual(errors, []);

  const scoped = descriptor.styles.filter((style) => style.scoped);
  assert.equal(scoped.length, 1, `${filename} should own one scoped style block`);

  const { code, errors: styleErrors } = compileStyle({
    source: scoped[0].content,
    filename,
    id: 'data-v-test',
    scoped: true,
  });
  assert.deepEqual(styleErrors, []);

  return code;
}

/** Compiled scoped style block of a component under `src/vue/components`. */
export const componentCss = (name) => compileScopedCss(componentPath(name));

/** Body of the first `query { ... }` block, or null when the query is absent. */
export function mediaBlock(css, query) {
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

/** Body of the first rule whose selector starts with `selector`, or null. */
export function ruleBody(css, selector) {
  // Plain string scan: no RegExp is built from a variable here, so nothing can
  // be flagged as a dynamic pattern.
  const start = css.indexOf(selector);
  if (start === -1) return null;
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  if (open === -1 || close === -1) return null;
  return css.slice(open + 1, close);
}

/** Bodies of every rule whose selector contains `selector`, in source order. */
export function ruleBodies(css, selector) {
  const out = [];
  let start = css.indexOf(selector);
  while (start !== -1) {
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    if (open === -1 || close === -1) break;
    out.push(css.slice(open + 1, close));
    start = css.indexOf(selector, close);
  }
  return out;
}

/** Drop balanced `@media { ... }` blocks so a rule can be checked at every width. */
export function withoutMediaQueries(css) {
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

/** Flat list of `{ selector, body }` for every rule in a style block. */
export function rules(css) {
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
