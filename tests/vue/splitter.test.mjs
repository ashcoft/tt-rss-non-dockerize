/**
 * Tests for the splitter geometry helpers used by the feed-tree and article
 * pane handles.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

function loadModule() {
  const filename = fileURLToPath(new URL('../../src/vue/utils/splitter.ts', import.meta.url));
  const source = readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function('require', 'exports', outputText)(() => {
    throw new Error('splitter must not import anything');
  }, exports);
  return exports;
}

const { clampPaneSize, keyboardPaneSize } = loadModule();
const vertical = { min: 200, max: 600 };
const horizontal = { min: 150, max: 900 };

test('clampPaneSize keeps a size inside the range and rounds it', () => {
  assert.equal(clampPaneSize(350.4, vertical), 350);
  assert.equal(clampPaneSize(120, vertical), 200);
  assert.equal(clampPaneSize(900, vertical), 600);
});

test('clampPaneSize tolerates junk input', () => {
  assert.equal(clampPaneSize(Number.NaN, vertical), 200);
  assert.equal(clampPaneSize(Number.POSITIVE_INFINITY, vertical), 600);
});

test('clampPaneSize survives an inverted range', () => {
  // A tiny window can make max < min; the floor must still win.
  assert.equal(clampPaneSize(300, { min: 400, max: 100 }), 400);
});

test('arrow keys resize a vertical splitter left and right', () => {
  assert.equal(keyboardPaneSize(300, 'ArrowLeft', false, vertical, 'vertical'), 284);
  assert.equal(keyboardPaneSize(300, 'ArrowRight', false, vertical, 'vertical'), 316);
  // Shift makes the step coarser.
  assert.equal(keyboardPaneSize(300, 'ArrowRight', true, vertical, 'vertical'), 364);
});

test('arrow keys grow a horizontal splitter upwards', () => {
  assert.equal(keyboardPaneSize(400, 'ArrowUp', false, horizontal, 'horizontal'), 416);
  assert.equal(keyboardPaneSize(400, 'ArrowDown', false, horizontal, 'horizontal'), 384);
});

test('Home and End jump to the bounds', () => {
  assert.equal(keyboardPaneSize(300, 'Home', false, vertical, 'vertical'), 200);
  assert.equal(keyboardPaneSize(300, 'End', false, vertical, 'vertical'), 600);
});

test('other keys are not resize keys', () => {
  assert.equal(keyboardPaneSize(300, 'ArrowUp', false, vertical, 'vertical'), null);
  assert.equal(keyboardPaneSize(300, 'a', false, vertical, 'vertical'), null);
  assert.equal(keyboardPaneSize(300, 'Tab', false, vertical, 'vertical'), null);
});

test('keyboard resizing stops at the bounds', () => {
  assert.equal(keyboardPaneSize(200, 'ArrowLeft', false, vertical, 'vertical'), 200);
  assert.equal(keyboardPaneSize(600, 'ArrowRight', false, vertical, 'vertical'), 600);
});
