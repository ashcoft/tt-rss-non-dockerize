/**
 * Regression tests for the runtime plugin hooks the Vue client dispatches.
 *
 * `pluginHost` is real code; the legacy registry is a plain object on
 * `window.PluginHost`, so the tests install a recorder there. The store test
 * exercises the real headline store with `pinia`, `vue` and DOMPurify stubbed
 * (same harness as headlines-store.test.mjs) and `fetch` answering locally.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStoreLoader } from './helpers/store-loader.mjs';

const loadTsModule = createStoreLoader();

/** Install a legacy plugin registry that records every dispatch. */
function installPluginHost() {
  const calls = [];
  globalThis.window = {
    __csrf_token: 'test-token',
    PluginHost: {
      run: (hook, args) => calls.push({ hook, args }),
      run_until: () => false,
    },
  };
  return calls;
}

function stubFetch(payload) {
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(payload),
  });
}

test('runPluginHook forwards the hook number and arguments to the registry', () => {
  const calls = installPluginHost();
  const { HOOKS, runPluginHook } = loadTsModule('utils/pluginHost.ts');

  runPluginHook(HOOKS.ARTICLE_EXPANDED, { id: 7 });

  assert.deepEqual(calls, [{ hook: HOOKS.ARTICLE_EXPANDED, args: { id: 7 } }]);
});

test('runPluginHook is a no-op when no registry is installed', () => {
  delete globalThis.window;
  const { HOOKS, runPluginHook } = loadTsModule('utils/pluginHost.ts');

  assert.doesNotThrow(() => runPluginHook(HOOKS.HEADLINES_SCROLL_HANDLER));
});

test('a headline mutation reports itself before and after the request', async () => {
  const calls = installPluginHost();
  stubFetch({ status: 0, content: {} });
  const { HOOKS } = loadTsModule('utils/pluginHost.ts');
  const { useHeadlinesStore } = loadTsModule('stores/headlines.ts');

  const store = useHeadlinesStore();
  store.headlines.value = [
    { id: 11, title: 'Article 11', is_read: false, is_marked: false, feed_id: 1 },
  ];

  await store.toggleStar(11);

  const mutations = calls.filter((call) => call.hook === HOOKS.HEADLINE_MUTATIONS);
  const synced = calls.filter((call) => call.hook === HOOKS.HEADLINE_MUTATIONS_SYNCED);

  assert.equal(mutations.length, 1, 'the mutation hook fires once per action');
  assert.deepEqual(mutations[0].args, { action: 'toggle_star', ids: [11] });
  assert.equal(synced.length, 1, 'the synced hook fires once the request resolves');
  assert.deepEqual(synced[0].args, { action: 'toggle_star', ids: [11], ok: true });
});
