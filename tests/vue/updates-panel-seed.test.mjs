/**
 * "View release" opens Preferences → Updates on a release the shell already
 * knows about, so the panel must show that update at once instead of running a
 * fresh check behind a spinner.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { defineComponent, h, nextTick, ref } from 'vue';
import { parse, compileScript } from 'vue/compiler-sfc';
import ts from 'typescript';
import { createTestRenderer } from './helpers/test-renderer.mjs';

const require = createRequire(import.meta.url);

const SEEDED = {
  current_version: 'v1.26.1',
  latest_release: { tag_name: 'v1.26.2', html_url: 'https://example.test/v1.26.2', body: 'notes', published_at: '' },
  changeset: { id: 'v1.26.2', compare_url: 'https://example.test/compare', releases: ['v1.26.2'] },
  plugins: [],
  checked_at: 1700000000,
};

function loadTs(relative) {
  const filename = fileURLToPath(new URL(relative, import.meta.url));
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (id) => {
      if (id === 'vue') return require('vue');
      throw new Error(`Unexpected module: ${id}`);
    },
    module,
    module.exports,
  );
  return module.exports;
}

function compilePanel(calls) {
  const filename = fileURLToPath(new URL('../../src/vue/components/dialogs/UpdatesPanel.vue', import.meta.url));
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  assert.deepEqual(errors, []);
  const script = compileScript(descriptor, { id: 'updates', inlineTemplate: true });
  const { outputText } = ts.transpileModule(script.content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });

  const module = { exports: {} };
  const localRequire = (id) => {
    if (id === 'vue') return require('vue');
    if (id.includes('api/client')) {
      return {
        __esModule: true,
        default: {
          checkForUpdates: async (force) => {
            calls.push(force);
            return { status: 0, content: SEEDED };
          },
          getCoreUpdateStatus: async () => ({
            status: 0,
            content: { state: 'idle', message: '', tag: '', progress: 0, backup: false },
          }),
          clearCoreUpdateStatus: async () => ({ status: 0 }),
          updateCore: async () => ({ status: 1, content: null }),
          updateLocalPlugins: async () => ({ status: 0, content: [] }),
        },
      };
    }
    if (id.includes('useTransientRef')) return { useTransientRef: () => ref('') };
    if (id.includes('useSmoothProgress')) return { useSmoothProgress: () => ({ value: ref(0), snapTo: () => {} }) };
    if (id.includes('utils/pluginUpdates')) return loadTs('../../src/vue/utils/pluginUpdates.ts');
    if (id.includes('utils/updateVersion')) return loadTs('../../src/vue/utils/updateVersion.ts');
    throw new Error(`Unexpected module: ${id}`);
  };

  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return module.exports.default;
}

function textOf(vnode) {
  if (typeof vnode === 'string') return vnode;
  if (typeof vnode === 'number') return String(vnode);
  if (Array.isArray(vnode)) return vnode.map(textOf).join(' ');
  if (vnode && typeof vnode === 'object') {
    if ('text' in vnode) return String(vnode.text);
    return textOf(vnode.children);
  }
  return '';
}

function mountSeed(initialInfo) {
  // The panel labels the running version from the shell it rendered in.
  globalThis.window = { __ttrss_version: 'v1.26.1' };
  const calls = [];
  const renderer = createTestRenderer({
    createElement: (tag) => ({ tag, children: [], props: {}, listeners: new Map() }),
  });
  const app = renderer.createApp(compilePanel(calls), { initialInfo });
  const passthrough = defineComponent({
    setup(_props, { slots }) { return () => h('stub', null, slots.default?.()); },
  });
  for (const name of ['VAlert', 'VBtn', 'VCard', 'VCardText', 'VCardTitle', 'VCardActions',
    'VCheckbox', 'VDialog', 'VExpansionPanel', 'VExpansionPanelText', 'VExpansionPanels',
    'VIcon', 'VProgressCircular', 'VProgressLinear', 'VSpacer']) {
    app.component(name, passthrough);
  }
  const root = { children: [] };
  app.mount(root);
  return { app, root, calls };
}

test('a seeded panel paints the known update before the request returns', async () => {
  const mounted = mountSeed(SEEDED);
  try {
    const firstPaint = textOf(mounted.root.children);
    assert.match(firstPaint, /A newer release/);
    assert.match(firstPaint, /v1\.26\.2/);
    assert.doesNotMatch(firstPaint, /Checking for updates/);

    await nextTick();
    await nextTick();

    assert.deepEqual(mounted.calls, [false], 'a seeded open refreshes from the cached answer');
    const settled = textOf(mounted.root.children);
    assert.match(settled, /Update now/);
    assert.match(settled, /View release/);
    assert.doesNotMatch(settled, /Checking for updates/);
  } finally {
    mounted.app.unmount();
    delete globalThis.window;
  }
});

test('an unseeded panel still asks for a fresh release list', async () => {
  const mounted = mountSeed(null);
  try {
    await nextTick();
    await nextTick();
    assert.deepEqual(mounted.calls, [true]);
  } finally {
    mounted.app.unmount();
    delete globalThis.window;
  }
});
