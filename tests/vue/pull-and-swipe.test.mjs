/**
 * Tests for the phone-list swipe-up gesture that opens the next unread feed.
 *
 * The gesture only arms when the last headline row is already at the bottom of
 * the list and the end-of-list action is "next unread". It must not steal
 * normal scrolling, pull-to-refresh, or swipe-to-read.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

function loadComposable() {
  const mounted = [];
  const unmounted = [];
  const filename = fileURLToPath(
    new URL('../../src/vue/composables/usePullAndSwipe.ts', import.meta.url)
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
        onMounted: (callback) => mounted.push(callback),
        onUnmounted: (callback) => unmounted.push(callback),
      };
    }
    throw new Error(`Unexpected module: ${id}`);
  };

  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return { ...module.exports, mounted, unmounted };
}

function makeContainer({ atEnd = true } = {}) {
  const listeners = {};
  const row = {
    getBoundingClientRect: () => ({ top: 420, bottom: atEnd ? 500 : 620 }),
  };
  const element = {
    scrollTop: 100,
    addEventListener: (type, callback) => {
      listeners[type] = callback;
    },
    removeEventListener: () => {},
    querySelectorAll: () => [row],
    getBoundingClientRect: () => ({ top: 0, bottom: 500 }),
  };
  return { element, listeners };
}

function withWindow(run) {
  const originalWindow = globalThis.window;
  globalThis.window = {
    matchMedia: () => ({ matches: true }),
    setTimeout: globalThis.setTimeout,
  };

  try {
    run();
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
}

function setup(options = {}, containerOptions = {}) {
  const { usePullAndSwipe, mounted, unmounted } = loadComposable();
  const { element, listeners } = makeContainer(containerOptions);
  const calls = { refresh: 0, swipe: 0, next: 0 };
  const container = { value: element };

  usePullAndSwipe(container, {
    onRefresh: () => { calls.refresh++; },
    onSwipeRead: () => { calls.swipe++; },
    nextUnreadReady: () => true,
    onNextUnread: () => { calls.next++; },
    ...options,
  });

  mounted.forEach((callback) => callback());
  return { listeners, calls, unmounted };
}

const touch = (clientY, clientX = 100) => ({
  touches: [{ clientY, clientX }],
  target: { closest: () => null },
});

const endTouch = (clientY, clientX = 100) => ({
  changedTouches: [{ clientY, clientX }],
});

test('swiping up at the end opens the next unread feed', () => {
  withWindow(() => {
    const { listeners, calls } = setup();

    listeners.touchstart(touch(300));
    listeners.touchend(endTouch(200));

    assert.equal(calls.next, 1);
    assert.equal(calls.refresh, 0);
    assert.equal(calls.swipe, 0);
  });
});

test('a short upward drag at the end does nothing', () => {
  withWindow(() => {
    const { listeners, calls } = setup();

    listeners.touchstart(touch(300));
    listeners.touchend(endTouch(280));

    assert.equal(calls.next, 0);
  });
});

test('a downward drag at the end still belongs to pull-to-refresh', () => {
  withWindow(() => {
    const { listeners, calls } = setup();

    listeners.touchstart(touch(200));
    listeners.touchend(endTouch(300));

    assert.equal(calls.next, 0);
  });
});

test('a sideways drag at the end is not treated as next unread', () => {
  withWindow(() => {
    const { listeners, calls } = setup();

    listeners.touchstart(touch(300, 100));
    listeners.touchend(endTouch(200, 260));

    assert.equal(calls.next, 0);
  });
});

test('a drag that starts above the last row does nothing', () => {
  withWindow(() => {
    const { listeners, calls } = setup({}, { atEnd: false });

    listeners.touchstart(touch(300));
    listeners.touchend(endTouch(200));

    assert.equal(calls.next, 0);
  });
});

test('the gesture waits for the end action to be next unread', () => {
  withWindow(() => {
    const { listeners, calls } = setup({ nextUnreadReady: () => false });

    listeners.touchstart(touch(300));
    listeners.touchend(endTouch(200));

    assert.equal(calls.next, 0);
  });
});

test('the gesture rechecks the end action before advancing', () => {
  withWindow(() => {
    let ready = true;
    const { listeners, calls } = setup({ nextUnreadReady: () => ready });

    listeners.touchstart(touch(300));
    ready = false; // the list changed during the gesture
    listeners.touchend(endTouch(200));

    assert.equal(calls.next, 0);
  });
});
