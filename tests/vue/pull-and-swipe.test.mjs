/**
 * Tests for the phone-list gestures that share the article list container:
 * pull-to-refresh, swipe-to-read and swipe-up at the end of the last page.
 *
 * The next-unread gesture only arms when the caller reports the end link is
 * reachable, and must not steal normal scrolling, pull-to-refresh, or
 * swipe-to-read.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

function loadComposable() {
  const mounted = [];
  const unmounted = [];
  const exports = loadTsModule(
    fileURLToPath(new URL('../../src/vue/composables/usePullAndSwipe.ts', import.meta.url)),
    (id) => {
      if (id === 'vue') {
        return {
          ref: (value) => ({ value }),
          onMounted: (callback) => mounted.push(callback),
          onUnmounted: (callback) => unmounted.push(callback),
        };
      }
      throw new Error(`Unexpected module: ${id}`);
    }
  );

  return { ...exports, mounted, unmounted };
}

function makeContainer({ scrollTop = 100 } = {}) {
  const listeners = {};
  const element = {
    scrollTop,
    addEventListener: (type, callback) => {
      listeners[type] = callback;
    },
    removeEventListener: () => {},
  };
  return { element, listeners };
}

function makeRow() {
  const classes = new Set();
  return {
    dataset: { headlineId: '1' },
    classList: {
      contains: (name) => classes.has(name),
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
    },
    style: {},
    firstChild: null,
    insertBefore: () => {},
    offsetWidth: 320,
    offsetHeight: 80,
  };
}

async function withWindow(run) {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;

  globalThis.window = {
    matchMedia: () => ({ matches: true }),
    setTimeout: globalThis.setTimeout,
  };
  globalThis.document = {
    createElement: () => ({
      style: {},
      className: '',
      innerHTML: '',
      remove: () => {},
    }),
  };

  try {
    await run();
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;

    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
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
  return { listeners, calls, unmounted, element };
}

const touch = (clientY, clientX = 100, target = null) => ({
  touches: [{ clientY, clientX }],
  target: target ?? { closest: () => null },
  preventDefault: () => {},
});

const moveTouch = (clientY, clientX = 100, target = null) => ({
  touches: [{ clientY, clientX }],
  target: target ?? { closest: () => null },
  preventDefault: () => {},
});

const endTouch = (clientY, clientX = 100) => ({
  touches: [],
  changedTouches: [{ clientY, clientX }],
});

test('swiping up at the end opens the next unread feed', async () => {
  await withWindow(() => {
    const { listeners, calls } = setup();

    listeners.touchstart(touch(300));
    listeners.touchend(endTouch(200));

    assert.equal(calls.next, 1);
    assert.equal(calls.refresh, 0);
    assert.equal(calls.swipe, 0);
  });
});

test('a short upward drag at the end does nothing', async () => {
  await withWindow(() => {
    const { listeners, calls } = setup();

    listeners.touchstart(touch(300));
    listeners.touchend(endTouch(280));

    assert.equal(calls.next, 0);
  });
});

test('a second finger still down prevents next unread', async () => {
  await withWindow(() => {
    const { listeners, calls } = setup();

    listeners.touchstart(touch(300));
    listeners.touchend({
      touches: [{ clientY: 250, clientX: 100 }],
      changedTouches: [{ clientY: 200, clientX: 100 }],
    });

    assert.equal(calls.next, 0);
  });
});

test('a downward drag at the top still triggers pull-to-refresh', async () => {
  await withWindow(() => {
    const { listeners, calls } = setup({}, { scrollTop: 0 });

    listeners.touchstart(touch(200));
    listeners.touchmove(moveTouch(300));
    listeners.touchend(endTouch(300));

    assert.equal(calls.refresh, 1);
    assert.equal(calls.next, 0);
  });
});

test('a sideways drag at the end marks the row read instead of switching feeds', async () => {
  await withWindow(async () => {
    const { listeners, calls } = setup();
    const row = makeRow();
    const target = { closest: () => row };

    listeners.touchstart(touch(300, 100, target));
    listeners.touchmove(moveTouch(300, 200, target)); // lock to horizontal
    listeners.touchmove(moveTouch(180, 200, target)); // then move upward
    listeners.touchend(endTouch(180, 200));

    // dismissRow() reports the read action after its collapse animation.
    await new Promise((resolve) => setTimeout(resolve, 250));

    assert.equal(calls.next, 0);
    assert.equal(calls.swipe, 1);
  });
});

test('the readiness check receives the touch target', async () => {
  await withWindow(() => {
    const target = { closest: () => null };
    let seen = null;
    const { listeners } = setup({
      nextUnreadReady: (received) => { seen = received; return true; },
    });

    listeners.touchstart(touch(300, 100, target));

    assert.equal(seen, target, 'the caller needs the target to tell a row from the end link');
  });
});

test('the end check reuses the touch-start target', async () => {
  await withWindow(() => {
    const target = { closest: () => null };
    const seen = [];
    const { listeners, calls } = setup({
      nextUnreadReady: (received) => { seen.push(received); return true; },
    });

    listeners.touchstart(touch(300, 100, target));
    listeners.touchend(endTouch(200));

    assert.equal(calls.next, 1);
    assert.deepEqual(seen, [target, target], 'both checks must see the start target');
  });
});

test('the gesture only arms when the end link is already reachable', async () => {
  await withWindow(() => {
    let ready = false;
    const { listeners, calls } = setup({ nextUnreadReady: () => ready });

    listeners.touchstart(touch(300));
    ready = true; // the end link became reachable during the gesture
    listeners.touchend(endTouch(200));

    assert.equal(calls.next, 0);
  });
});

test('the gesture rechecks the end action before advancing', async () => {
  await withWindow(() => {
    let ready = true;
    const { listeners, calls } = setup({ nextUnreadReady: () => ready });

    listeners.touchstart(touch(300));
    ready = false; // the list changed during the gesture
    listeners.touchend(endTouch(200));

    assert.equal(calls.next, 0);
  });
});

test('the gesture does not advance after the view changes', async () => {
  await withWindow(() => {
    let view = 'feed-a';
    const { listeners, calls } = setup({ nextUnreadViewKey: () => view });

    listeners.touchstart(touch(300));
    view = 'feed-b'; // the reader selected another feed mid-gesture
    listeners.touchend(endTouch(200));

    assert.equal(calls.next, 0);
  });
});
