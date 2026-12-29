import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { createCursorRenderScheduler, CURSOR_RENDER_SETTLE_MS } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/cursorRender.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

/** Manual clock: timers run only when the test advances them. */
function fakeTimers() {
  let now = 0;
  let nextHandle = 1;
  const timers = new Map();

  const setTimer = (callback, ms) => {
    const handle = nextHandle++;
    timers.set(handle, { at: now + ms, callback });
    return handle;
  };
  const clearTimer = (handle) => {
    timers.delete(handle);
  };
  const advance = (ms) => {
    now += ms;
    for (const [handle, timer] of [...timers]) {
      if (timer.at <= now) {
        timers.delete(handle);
        timer.callback();
      }
    }
  };

  return { setTimer, clearTimer, advance };
}

test('a single move renders after the settle period', () => {
  const clock = fakeTimers();
  const rendered = [];
  const scheduler = createCursorRenderScheduler((id) => rendered.push(id), clock);

  scheduler.request(11);
  assert.deepEqual(rendered, []);
  assert.equal(scheduler.pending(), true);

  clock.advance(CURSOR_RENDER_SETTLE_MS);
  assert.deepEqual(rendered, [11]);
  assert.equal(scheduler.pending(), false);
});

test('a burst of moves renders only the row the cursor stopped on', () => {
  const clock = fakeTimers();
  const rendered = [];
  const scheduler = createCursorRenderScheduler((id) => rendered.push(id), clock);

  for (const id of [11, 12, 13, 14]) {
    scheduler.request(id);
    clock.advance(20);
  }
  assert.deepEqual(rendered, [], 'nothing renders while the keys are still moving');

  clock.advance(CURSOR_RENDER_SETTLE_MS);
  assert.deepEqual(rendered, [14]);
});

test('a second burst renders again once it settles', () => {
  const clock = fakeTimers();
  const rendered = [];
  const scheduler = createCursorRenderScheduler((id) => rendered.push(id), clock);

  scheduler.request(1);
  clock.advance(CURSOR_RENDER_SETTLE_MS);
  scheduler.request(2);
  clock.advance(CURSOR_RENDER_SETTLE_MS);

  assert.deepEqual(rendered, [1, 2]);
});

test('cancel drops the pending render', () => {
  const clock = fakeTimers();
  const rendered = [];
  const scheduler = createCursorRenderScheduler((id) => rendered.push(id), clock);

  scheduler.request(7);
  scheduler.cancel();
  clock.advance(CURSOR_RENDER_SETTLE_MS);

  assert.deepEqual(rendered, []);
  assert.equal(scheduler.pending(), false);
});

test('a request after cancel still renders', () => {
  const clock = fakeTimers();
  const rendered = [];
  const scheduler = createCursorRenderScheduler((id) => rendered.push(id), clock);

  scheduler.request(7);
  scheduler.cancel();
  scheduler.request(8);
  clock.advance(CURSOR_RENDER_SETTLE_MS);

  assert.deepEqual(rendered, [8]);
});

test('the settle period is configurable', () => {
  const clock = fakeTimers();
  const rendered = [];
  const scheduler = createCursorRenderScheduler((id) => rendered.push(id), {
    ...clock,
    settleMs: 250,
  });

  scheduler.request(3);
  clock.advance(100);
  assert.deepEqual(rendered, []);
  clock.advance(150);
  assert.deepEqual(rendered, [3]);
});

test('flush renders the pending row immediately', () => {
  const clock = fakeTimers();
  const rendered = [];
  const scheduler = createCursorRenderScheduler((id) => rendered.push(id), clock);

  scheduler.request(5);
  scheduler.flush();

  assert.deepEqual(rendered, [5]);
  assert.equal(scheduler.pending(), false);

  // The cancelled timer must not render the row a second time.
  clock.advance(CURSOR_RENDER_SETTLE_MS);
  assert.deepEqual(rendered, [5]);
});

test('flush with nothing pending does nothing', () => {
  const clock = fakeTimers();
  const rendered = [];
  const scheduler = createCursorRenderScheduler((id) => rendered.push(id), clock);

  scheduler.flush();
  clock.advance(CURSOR_RENDER_SETTLE_MS);

  assert.deepEqual(rendered, []);
});
