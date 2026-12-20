import { fileURLToPath } from 'node:url';
import { loadTsModule as evaluate } from './load-ts-module.mjs';

const SRC_VUE = fileURLToPath(new URL('../../../src/vue/', import.meta.url));

// Minimal reactivity: enough for the store's ref/computed usage under test.
const vueStub = {
  ref: (value) => ({ value }),
  computed: (fn) => ({ get value() { return fn(); } }),
  reactive: (obj) => obj,
};

// defineStore(id, setup) returns the setup itself, so calling it yields state.
const piniaStub = { defineStore: (_id, setup) => setup };

// articleMedia -> sanitizeArticle imports DOMPurify; store tests never sanitize.
const dompurifyStub = {
  sanitize: (value) => value,
  addHook: () => {},
  removeHook: () => {},
};

/**
 * Build a loader for `src/vue` TypeScript modules outside a component.
 *
 * `vue`, `pinia` and `dompurify` are replaced with the stand-ins above so a
 * store's setup function can run; everything else is the shipping code.
 */
export function createStoreLoader({ stubs = {} } = {}) {
  const bare = { vue: vueStub, pinia: piniaStub, dompurify: dompurifyStub, ...stubs };

  function load(specifier, cache = new Map()) {
    if (Object.hasOwn(bare, specifier)) return bare[specifier];

    const base = specifier.startsWith('/') ? `file://${specifier}` : new URL(specifier, `file://${SRC_VUE}`).href;
    const resolved = base.endsWith('.ts') ? fileURLToPath(base) : fileURLToPath(`${base}.ts`);
    if (cache.has(resolved)) return cache.get(resolved);

    const localRequire = (id) => {
      if (id.startsWith('.')) {
        return load(fileURLToPath(new URL(id, new URL(`file://${resolved}`))), cache);
      }
      return load(id, cache);
    };

    const exports = evaluate(resolved, localRequire);
    cache.set(resolved, exports);
    return exports;
  }

  return load;
}
