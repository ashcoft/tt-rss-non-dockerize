import { createStoreLoader } from './store-loader.mjs';

/**
 * Load the real stores and the api module with one instance per store id.
 *
 * The headlines store asks the feeds store for the counters it has to move, so
 * both have to see the same state; only `api` is meant to be replaced.
 */
export function loadStores() {
  const instances = new Map();
  const piniaStub = {
    defineStore: (id, setup) => () => {
      if (!instances.has(id)) instances.set(id, setup());
      return instances.get(id);
    },
  };

  const loadTsModule = createStoreLoader({ stubs: { pinia: piniaStub } });
  const moduleCache = new Map();

  return {
    useHeadlinesStore: loadTsModule('stores/headlines.ts', moduleCache).useHeadlinesStore,
    useFeedsStore: loadTsModule('stores/feeds.ts', moduleCache).useFeedsStore,
    api: loadTsModule('api/client.ts', moduleCache).api,
    // Load an extra module into the same instance the stores see. A module loaded
    // through a second loader would be a separate copy with its own state.
    load: (specifier) => loadTsModule(specifier, moduleCache),
  };
}
