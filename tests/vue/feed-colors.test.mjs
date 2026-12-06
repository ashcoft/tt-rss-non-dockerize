import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { colorForName, tintForName, resolveBgColor } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/feedColors.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

test('colorForName is deterministic and stable for feed names', () => {
  assert.equal(colorForName('Fresh articles'), '#f36b14');
  assert.equal(colorForName('All articles'), '#1e8fe7');
  assert.equal(colorForName('News'), '#1534f2');
  assert.equal(colorForName('Fresh articles'), colorForName('Fresh articles'));
});

test('colorForName matches PHP byte hashing for non-ASCII names', () => {
  // PHP sums UTF-8 bytes: C + a + f + (é = 0xC3 + 0xA9) = 630, 630 % 15 = 0.
  assert.equal(colorForName('Café'), '#1cd7d7');
});

test('tintForName produces the same translucent tint used by articles', () => {
  assert.match(tintForName('Fresh articles'), /^rgba\(\d+, \d+, \d+, 0\.3\)$/);
});

test('resolveBgColor prefers the backend tint', () => {
  assert.equal(resolveBgColor('News', 'rgba(1, 2, 3, 0.3)'), 'rgba(1, 2, 3, 0.3)');
  assert.equal(resolveBgColor('News', ''), tintForName('News'));
});
