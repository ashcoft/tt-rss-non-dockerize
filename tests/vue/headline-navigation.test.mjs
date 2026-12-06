import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { createNextUnreadGuard, restoreReloadAction } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/headlineNavigation.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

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
