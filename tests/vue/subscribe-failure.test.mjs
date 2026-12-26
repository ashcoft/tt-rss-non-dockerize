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

test('fixed codes keep their own wording', () => {
  assert.equal(subscribeFailure(2, 'fallback'), 'Specified URL seems to be invalid.');
  assert.equal(subscribeFailure(8, 'fallback'), 'You are not allowed to perform this operation.');
});

test('feed and download failures prefer the backend sentence', () => {
  // The backend names the reason ("This page does not advertise a feed…",
  // "HTTP 403 …"); that beats a generic line.
  assert.equal(subscribeFailure(3, 'This page does not advertise a feed.'), 'This page does not advertise a feed.');
  assert.equal(subscribeFailure(5, 'HTTP 403 Forbidden'), 'HTTP 403 Forbidden');
  assert.equal(subscribeFailure(6, 'Unknown/unsupported feed type'), 'Unknown/unsupported feed type');
});

test('codes 3, 5 and 6 keep a sentence of their own when the backend sends none', () => {
  assert.equal(subscribeFailure(3, ''), "Specified URL doesn't seem to contain any feeds.");
  assert.equal(subscribeFailure(5, ''), "Couldn't download the specified URL.");
  assert.equal(subscribeFailure(6, ''), 'Invalid content.');
});

test('unknown codes fall back to the caller message, then to a generic one', () => {
  assert.equal(subscribeFailure(-1, 'Something specific'), 'Something specific');
  assert.equal(subscribeFailure(0, ''), 'Failed to add feed');
});
