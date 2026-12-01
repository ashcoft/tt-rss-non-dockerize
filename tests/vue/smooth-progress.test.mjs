/**
 * Tests for the animated progress value behind the core update bar.
 *
 * The backend reports coarse stages (0, 5, 10, ... 100); the composable glides
 * the displayed value between them so the bar and percentage move smoothly.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

function loadModule() {
  const filename = fileURLToPath(
    new URL('../../src/vue/composables/useSmoothProgress.ts', import.meta.url)
  );
  const source = readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });

  const module = { exports: {} };
  const localRequire = (id) => {
    if (id === 'vue') {
      return {
        ref: (value) => ({ value }),
        watch: (source, callback) => { source.__watch = callback; },
        onUnmounted: () => {},
      };
    }
    throw new Error(`Unexpected module: ${id}`);
  };

  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return module.exports;
}

const { clampProgress, interpolateProgress, useSmoothProgress } = loadModule();

test('clampProgress keeps values in the 0..100 range', () => {
  assert.equal(clampProgress(-5), 0);
  assert.equal(clampProgress(42), 42);
  assert.equal(clampProgress(150), 100);
  assert.equal(clampProgress(Number.NaN), 0);
});

test('interpolateProgress eases from the current value to the target', () => {
  assert.equal(interpolateProgress(0, 100, 0, 100), 0);
  assert.equal(interpolateProgress(0, 100, 100, 100), 100);
  assert.equal(interpolateProgress(0, 100, 200, 100), 100);
  assert.equal(interpolateProgress(0, 100, 50, 0), 100);
  assert.equal(interpolateProgress(10, 20, 50, 100, (ratio) => ratio), 15);
  // easeOutCubic moves past the midpoint early but never overshoots.
  assert.ok(interpolateProgress(0, 100, 50, 100) > 50);
  assert.ok(interpolateProgress(0, 100, 50, 100) < 100);
});

test('useSmoothProgress animates towards a new target', () => {
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCaf = globalThis.cancelAnimationFrame;
  const originalNow = performance.now;

  let now = 0;
  const frames = [];
  performance.now = () => now;
  globalThis.requestAnimationFrame = (callback) => {
    frames.push(callback);
    return frames.length;
  };
  globalThis.cancelAnimationFrame = () => {};

  try {
    const target = { value: 0 };
    const { value } = useSmoothProgress(target, { duration: 100 });

    target.value = 50;
    target.__watch(50);
    assert.equal(value.value, 0, 'the animation starts at the current value');

    now = 0;
    frames.shift()(0);
    assert.equal(value.value, 0);

    now = 50;
    frames.shift()(50);
    assert.ok(value.value > 40 && value.value < 50, `expected an eased value, got ${value.value}`);

    now = 100;
    frames.shift()(100);
    assert.equal(value.value, 50);
    assert.equal(frames.length, 0, 'the animation stops at the target');
  } finally {
    performance.now = originalNow;
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCaf;
  }
});

test('useSmoothProgress snaps down when a new update resets the target', () => {
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCaf = globalThis.cancelAnimationFrame;
  const originalNow = performance.now;

  let now = 0;
  const frames = [];
  performance.now = () => now;
  globalThis.requestAnimationFrame = (callback) => {
    frames.push(callback);
    return frames.length;
  };
  globalThis.cancelAnimationFrame = () => {};

  try {
    const target = { value: 0 };
    const { value } = useSmoothProgress(target, { duration: 100 });

    target.value = 100;
    target.__watch(100);
    now = 100;
    frames.shift()(100);
    assert.equal(value.value, 100);

    target.value = 0;
    target.__watch(0);
    assert.equal(value.value, 0, 'a reset must not animate the bar backwards');
  } finally {
    performance.now = originalNow;
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCaf;
  }
});
