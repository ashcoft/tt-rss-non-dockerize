import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { createNextUnreadGuard, restoreReloadAction, canAdvanceToNextUnread } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/headlineNavigation.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

const ready = (overrides = {}) => ({
  hasMore: false,
  loading: false,
  loadingMore: false,
  firstIdChanged: false,
  headlineCount: 1,
  linkVisible: true,
  startInEndRegion: true,
  ...overrides,
});

test('the next-unread guard blocks a second trigger during the cooldown', () => {
  const guard = createNextUnreadGuard(500, 2000);

  assert.equal(guard.tryAcquire(1000), true);
  assert.equal(guard.tryAcquire(1000), false, 'an in-flight action must block');
  guard.release();
  assert.equal(guard.tryAcquire(1200), false, 'the cooldown must still block');
  assert.equal(guard.tryAcquire(1500), true, 'the cooldown has elapsed');
  guard.release();
});

test('the next-unread guard failsafe releases a stalled navigation', async () => {
  const guard = createNextUnreadGuard(0, 10);

  assert.equal(guard.tryAcquire(0), true);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(guard.tryAcquire(100), true, 'the failsafe must release the lock');
  guard.release();
});

test('a failed reload keeps the retry action', () => {
  const store = { firstIdChanged: false, error: 'network down' };
  restoreReloadAction(store);
  assert.equal(store.firstIdChanged, true);
});

test('a successful reload leaves the retry action cleared', () => {
  const store = { firstIdChanged: false, error: null };
  restoreReloadAction(store);
  assert.equal(store.firstIdChanged, false);
});

test('a one-article feed does not advance when the swipe starts on a row', () => {
  assert.equal(
    canAdvanceToNextUnread(ready({ headlineCount: 1, startInEndRegion: false })),
    false,
    'a normal upward scroll through a short list must not switch feeds'
  );
});

test('a one-article feed advances when the swipe starts on the end link', () => {
  assert.equal(canAdvanceToNextUnread(ready({ headlineCount: 1 })), true);
});

test('an empty feed still advances because the end link is the whole view', () => {
  assert.equal(
    canAdvanceToNextUnread(ready({ headlineCount: 0, startInEndRegion: false })),
    true
  );
});

test('a hidden end link, more pages or a reload state disable the gesture', () => {
  assert.equal(canAdvanceToNextUnread(ready({ linkVisible: false })), false);
  assert.equal(canAdvanceToNextUnread(ready({ hasMore: true })), false);
  assert.equal(canAdvanceToNextUnread(ready({ loading: true })), false);
  assert.equal(canAdvanceToNextUnread(ready({ loadingMore: true })), false);
  assert.equal(canAdvanceToNextUnread(ready({ firstIdChanged: true })), false);
});
