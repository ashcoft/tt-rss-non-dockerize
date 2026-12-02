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
  const unmountCallbacks = [];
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
        onUnmounted: (callback) => { unmountCallbacks.push(callback); },
      };
    }
    throw new Error(`Unexpected module: ${id}`);
  };

  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return { ...module.exports, unmountCallbacks };
}

const { clampProgress, interpolateProgress, useSmoothProgress, unmountCallbacks } = loadModule();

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

/** Run a test with a deterministic requestAnimationFrame clock. */
function withFakeFrames(run) {
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCaf = globalThis.cancelAnimationFrame;
  const originalNow = performance.now;

  let now = 0;
  let nextFrameId = 1;
  const frames = new Map();
  unmountCallbacks.length = 0;
  performance.now = () => now;
  globalThis.requestAnimationFrame = (callback) => {
    const id = nextFrameId++;
    frames.set(id, callback);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    frames.delete(id);
  };

  const runFrame = (time) => {
    const next = frames.entries().next();
    if (next.done) throw new Error('no animation frame is pending');
    const [id, callback] = next.value;
    frames.delete(id);
    callback(time);
  };

  try {
    run({
      frames,
      runFrame,
      setNow: (value) => { now = value; },
      unmount: () => unmountCallbacks.at(-1)?.(),
    });
  } finally {
    performance.now = originalNow;
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCaf;
  }
}

/** Run a test with a controllable prefers-reduced-motion media query. */
function withMatchMedia(matches, run) {
  const originalWindow = globalThis.window;
  let listener = null;
  globalThis.window = {
    matchMedia: () => ({
      matches,
      addEventListener: (_name, callback) => { listener = callback; },
      removeEventListener: () => {},
    }),
  };

  try {
    run({ change: (next) => listener?.({ matches: next }) });
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
}

test('useSmoothProgress animates towards a new target', () => {
  withFakeFrames(({ frames, runFrame, setNow }) => {
    const target = { value: 0 };
    const { value } = useSmoothProgress(target, { duration: 100 });

    target.value = 50;
    target.__watch(50);
    assert.equal(value.value, 0, 'the animation starts at the current value');

    setNow(0);
    runFrame(0);
    assert.equal(value.value, 0);

    setNow(50);
    runFrame(50);
    assert.ok(value.value > 40 && value.value < 50, `expected an eased value, got ${value.value}`);

    setNow(100);
    runFrame(100);
    assert.equal(value.value, 50);
    assert.equal(frames.size, 0, 'the animation stops at the target');
  });
});

test('useSmoothProgress cancels the pending frame when retargeted', () => {
  withFakeFrames(({ frames, runFrame, setNow }) => {
    const target = { value: 0 };
    const { value } = useSmoothProgress(target, { duration: 100 });

    target.value = 50;
    target.__watch(50);
    setNow(0);
    assert.equal(frames.size, 1);

    target.value = 80;
    target.__watch(80);
    assert.equal(frames.size, 1, 'retargeting must cancel the previous frame');

    setNow(100);
    runFrame(100);
    assert.equal(value.value, 80, 'the animation must adopt the new target');
    assert.equal(frames.size, 0);
  });
});

test('useSmoothProgress cancels the pending frame when reset', () => {
  withFakeFrames(({ frames, runFrame, setNow }) => {
    const target = { value: 0 };
    const { value } = useSmoothProgress(target, { duration: 100 });

    target.value = 100;
    target.__watch(100);
    setNow(50);
    runFrame(50);
    assert.equal(frames.size, 1);

    target.value = 0;
    target.__watch(0);
    assert.equal(value.value, 0, 'a reset must not animate the bar backwards');
    assert.equal(frames.size, 0, 'a reset must cancel the pending frame');
  });
});

test('useSmoothProgress cancels the pending frame when unmounted', () => {
  withFakeFrames(({ frames, setNow, unmount }) => {
    const target = { value: 0 };
    useSmoothProgress(target, { duration: 100 });

    target.value = 50;
    target.__watch(50);
    setNow(0);
    assert.equal(frames.size, 1);

    unmount();
    assert.equal(frames.size, 0, 'unmounting must cancel the pending frame');
  });
});

test('useSmoothProgress ignores a non-finite duration', () => {
  withFakeFrames(({ runFrame, setNow }) => {
    const target = { value: 0 };
    const { value } = useSmoothProgress(target, { duration: Number.NaN });

    target.value = 50;
    target.__watch(50);
    setNow(900);
    runFrame(900);
    assert.equal(value.value, 50);
  });
});

test('useSmoothProgress can snap to a terminal value', () => {
  withFakeFrames(({ frames }) => {
    const target = { value: 0 };
    const { value, snapTo } = useSmoothProgress(target, { duration: 100 });

    target.value = 100;
    target.__watch(100);
    assert.equal(frames.size, 1);

    snapTo(100);
    assert.equal(value.value, 100);
    assert.equal(frames.size, 0, 'snapping must cancel the pending frame');
  });
});

test('useSmoothProgress snaps when reduced motion is requested', () => {
  withMatchMedia(true, () => {
    withFakeFrames(({ frames }) => {
      const target = { value: 0 };
      const { value } = useSmoothProgress(target, { duration: 100 });

      target.value = 50;
      target.__watch(50);
      assert.equal(value.value, 50, 'reduced motion should snap to the target');
      assert.equal(frames.size, 0);
    });
  });
});

test('useSmoothProgress reacts to a reduced-motion change', () => {
  withMatchMedia(false, ({ change }) => {
    withFakeFrames(({ frames }) => {
      const target = { value: 0 };
      const { value } = useSmoothProgress(target, { duration: 100 });

      target.value = 50;
      target.__watch(50);
      assert.equal(frames.size, 1);

      change(true);
      assert.equal(value.value, 50, 'enabling reduced motion should finish the current animation');
      assert.equal(frames.size, 0);

      target.value = 100;
      target.__watch(100);
      assert.equal(value.value, 100, 'later targets should also snap');
      assert.equal(frames.size, 0);
    });
  });
});
