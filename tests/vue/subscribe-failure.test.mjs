/**
 * Regression test: the legacy Feeds/add status codes keep their wording.
 *
 * Both subscribe forms show these strings, so a code that falls through to the
 * fallback would surface a raw API message instead of the reason.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const source = readFileSync(
  fileURLToPath(new URL('../../src/vue/utils/subscribeFailure.ts', import.meta.url)),
  'utf8'
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const exports = {};
new Function('require', 'exports', outputText)(() => {
  throw new Error('subscribeFailure must not import anything');
}, exports);

const { subscribeFailure } = exports;

test('known status codes map to their own message', () => {
  assert.equal(subscribeFailure(2, 'fallback'), 'Specified URL seems to be invalid.');
  assert.equal(subscribeFailure(3, 'This page does not advertise a feed.'), 'This page does not advertise a feed.');
  assert.equal(subscribeFailure(5, 'fallback'), "Couldn't download the specified URL.");
  assert.equal(subscribeFailure(6, 'fallback'), 'Invalid content.');
  assert.equal(subscribeFailure(8, 'fallback'), 'You are not allowed to perform this operation.');
});

test('code 3 keeps its own sentence when the backend sends none', () => {
  assert.equal(subscribeFailure(3, ''), "Specified URL doesn't seem to contain any feeds.");
});

test('unknown codes fall back to the caller message', () => {
  assert.equal(subscribeFailure(-1, 'Failed to add feed'), 'Failed to add feed');
  assert.equal(subscribeFailure(0, 'Failed to add feed'), 'Failed to add feed');
});
