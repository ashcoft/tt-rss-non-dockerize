/**
 * Regression test: collapsing a category in Maintenance → All feeds must hide
 * its whole subtree, not only the feeds attached to that category directly.
 *
 * A parent category that only holds subcategories has no feeds of its own, so
 * without this rule its toggle would flip the chevron and hide nothing.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

function loadModule(relativePath) {
  const source = readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function('require', 'exports', outputText)(() => {
    throw new Error('feedGroupVisibility must not import anything');
  }, exports);
  return exports;
}

const { hiddenByCollapsedAncestor } = loadModule('../../src/vue/utils/feedGroupVisibility.ts');

// Mirrors the shape allFeedGroups builds: tree order, depth per level.
const groups = [
  { key: 'cat-1', depth: 0 },
  { key: 'cat-2', depth: 1 },
  { key: 'cat-3', depth: 2 },
  { key: 'cat-4', depth: 1 },
  { key: 'cat-5', depth: 0 },
  { key: 'uncategorized', depth: 0 },
];

const hidden = collapsed => [...hiddenByCollapsedAncestor(groups, new Set(collapsed))];

test('expanded tree hides nothing', () => {
  assert.deepEqual(hidden([]), []);
});

test('collapsing a top-level group hides every descendant but no sibling', () => {
  assert.deepEqual(hidden(['cat-1']), ['cat-2', 'cat-3', 'cat-4']);
});

test('collapsing a nested group hides only its own subtree', () => {
  assert.deepEqual(hidden(['cat-2']), ['cat-3']);
});

test('collapsing a leaf group hides no other group', () => {
  assert.deepEqual(hidden(['cat-3', 'uncategorized']), []);
});

test('collapsed ancestors are independent per subtree', () => {
  assert.deepEqual(hidden(['cat-1', 'cat-5']), ['cat-2', 'cat-3', 'cat-4']);
});

test('a deeper collapse stays hidden while its ancestor is collapsed', () => {
  assert.deepEqual(hidden(['cat-1', 'cat-3']), ['cat-2', 'cat-3', 'cat-4']);
});
