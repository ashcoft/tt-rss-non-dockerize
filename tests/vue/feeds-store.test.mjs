/**
 * Tests for the feeds store's two removal paths.
 *
 * `removeFeed` is the unsubscribe: the backend keeps starred articles in
 * Archived. `deleteFeed` must ask for `purge` so the articles go with the feed.
 * The API client, plugin bridge and Pinia are replaced with stand-ins; the
 * store itself is the shipping code.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const SRC_VUE = fileURLToPath(new URL('../../src/vue/', import.meta.url));

const vueStub = {
  ref: (value) => ({ value }),
  computed: (fn) => ({ get value() { return fn(); } }),
};

const piniaStub = { defineStore: (_id, setup) => setup };

function loadFeedsStore(apiStub) {
  const filename = fileURLToPath(new URL('../../src/vue/stores/feeds.ts', import.meta.url));
  const source = readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });

  const localRequire = (id) => {
    switch (id) {
      case 'vue':
        return vueStub;
      case 'pinia':
        return piniaStub;
      case '../api/client':
        // Marked as an ES module so the default import is not double-wrapped.
        return { __esModule: true, default: apiStub };
      case '../api/legacy':
        return { LegacyApiError: class LegacyApiError extends Error {} };
      case '../utils/pluginHost':
        return { HOOKS: {}, runPluginHook: () => {} };
      case '../utils/legacyPlugins':
        return { syncLegacyCounters: () => {}, syncLegacyInitParams: () => {} };
      default:
        throw new Error(`Refusing to require unexpected module: ${id}`);
    }
  };

  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return module.exports.useFeedsStore();
}

/** API stand-in that records how removal was requested. */
function removalApi() {
  const calls = [];
  return {
    calls,
    removeFeed: async (feedId, purgeArticles) => {
      calls.push({ feedId, purgeArticles });
      return { status: 0, content: true };
    },
  };
}

const feeds = [{ id: 5, title: 'Example', cat_id: null }, { id: 6, title: 'Other', cat_id: null }];

test('removeFeed unsubscribes without purging articles', async () => {
  const api = removalApi();
  const store = loadFeedsStore(api);
  store.feeds.value = [...feeds];

  const ok = await store.removeFeed(5);

  assert.equal(ok, true);
  assert.deepEqual(api.calls, [{ feedId: 5, purgeArticles: false }]);
  assert.deepEqual(store.feeds.value.map(feed => feed.id), [6]);
});

test('deleteFeed purges the articles along with the feed', async () => {
  const api = removalApi();
  const store = loadFeedsStore(api);
  store.feeds.value = [...feeds];

  const ok = await store.deleteFeed(5);

  assert.equal(ok, true);
  assert.deepEqual(api.calls, [{ feedId: 5, purgeArticles: true }]);
  assert.deepEqual(store.feeds.value.map(feed => feed.id), [6]);
});

test('a refused removal keeps the feed and reports the backend error', async () => {
  const api = {
    removeFeed: async () => ({ status: 1, content: false, error: 'E_OPERATION_FAILED' }),
  };
  const store = loadFeedsStore(api);
  store.feeds.value = [...feeds];

  const ok = await store.deleteFeed(5);

  assert.equal(ok, false);
  assert.equal(store.error.value, 'E_OPERATION_FAILED');
  assert.deepEqual(store.feeds.value.map(feed => feed.id), [5, 6]);
});
