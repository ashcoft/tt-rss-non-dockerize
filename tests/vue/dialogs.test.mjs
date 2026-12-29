import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { defineComponent, h, nextTick, ref } from 'vue';
import { parse, compileScript } from 'vue/compiler-sfc';
import ts from 'typescript';
import { loadTsModule } from './helpers/load-ts-module.mjs';
import { createTestRenderer } from './helpers/test-renderer.mjs';

const require = createRequire(import.meta.url);

/**
 * Resolve the modules the compiled sources import. A switch (rather than a
 * keyed lookup) keeps every require() argument a literal.
 */
function requireModule(id) {
  switch (id) {
    case 'typescript':
      return require('typescript');
    case 'vue':
      return require('vue');
    case 'pinia':
      return require('pinia');
    case 'vuetify':
      return { useTheme: () => ({ current: { value: { dark: false } } }) };
    default:
      throw new Error(`Refusing to require unexpected module: ${id}`);
  }
}

// Local modules the components under test import, mapped to their sources.
const LOCAL_SOURCES = {
  '@/composables/useInfiniteScroll': '../../src/vue/composables/useInfiniteScroll.ts',
  '../../utils/runDetached': '../../src/vue/utils/runDetached.ts',
  '../../utils/pluginUpdates': '../../src/vue/utils/pluginUpdates.ts',
  '../../utils/updateVersion': '../../src/vue/utils/updateVersion.ts',
  '../../utils/subscribeFailure': '../../src/vue/utils/subscribeFailure.ts',
  '../utils/clipboard': '../../src/vue/utils/clipboard.ts',
  '../utils/pluginIcons': '../../src/vue/utils/pluginIcons.ts',
  '../utils/sanitizeArticle': '../../src/vue/utils/sanitizeArticle.ts',
  '../../utils/feedGroupVisibility': '../../src/vue/utils/feedGroupVisibility.ts',
  '../../utils/feedSearch': '../../src/vue/utils/feedSearch.ts',
  '../../utils/feedStatus': '../../src/vue/utils/feedStatus.ts',
  '../../composables/useTransientRef': '../../src/vue/composables/useTransientRef.ts',
  '../utils/headlineNavigation': '../../src/vue/utils/headlineNavigation.ts',
  '../utils/feedSwitch': '../../src/vue/utils/feedSwitch.ts',
  '../utils/autoCatchup': '../../src/vue/utils/autoCatchup.ts',
  '../utils/rowScroll': '../../src/vue/utils/rowScroll.ts',
};

/** The `force` argument of every release check the panels made. */
const updateCheckCalls = [];

/** Answer the next release checks get; null keeps the default failure. */
let updateAnswer = null;

/** The plugin surface only renders plugin markup; a placeholder is enough here. */
const pluginSurfaceStub = {
  default: defineComponent({ props: ['html', 'section'], setup: () => () => h('div') }),
};

/** Resolve a component a dialog imports: plugin markup is stubbed, siblings compile. */
function loadDialogComponent(id) {
  if (id.endsWith('PluginSurface.vue')) return pluginSurfaceStub;
  const name = id.replace(/^\.\//, '');
  return { default: compileComponent(`../../src/vue/components/dialogs/${name}`) };
}

function compileComponent(relativePath, { stubPullAndSwipe = true } = {}) {
  const filename = fileURLToPath(new URL(relativePath, import.meta.url));
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  assert.deepEqual(errors, []);
  const script = compileScript(descriptor, { id: 'regression', inlineTemplate: true });
  const { outputText } = ts.transpileModule(script.content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  const localRequire = (id) => {
    // The legacy plugin bridge only matters in a browser; stub it here.
    if (id.includes('utils/pluginHost')) {
      return {
        HOOKS: {},
        runPluginHook: () => {},
        runPluginHookUntil: () => false,
        runPluginSelectMenuAction: () => false,
        runPluginRuntimeInfo: () => {},
      };
    }
    if (id.includes('utils/legacyPlugins')) {
      return {
        installLegacyPluginBridge: () => {},
        syncLegacyHeadlines: () => {},
        syncLegacyCounters: () => {},
        syncLegacyInitParams: () => {},
      };
    }
    if (id.includes('api/client')) {
      return {
        __esModule: true,
        default: {
          getPluginPrefsSection: async () => ({ status: 1, content: '' }),
          invokePluginHandler: async () => ({ status: 1, content: '' }),
          getCoreUpdateStatus: async () => ({
            status: 0,
            content: { state: 'idle', message: '', tag: '', progress: 0, backup: false },
          }),
          clearCoreUpdateStatus: async () => ({ status: 0 }),
          updateCore: async () => ({ status: 1, content: null }),
          checkForUpdates: async (force) => {
            updateCheckCalls.push(force);
            if (updateAnswer) return { status: 0, content: updateAnswer };
            return {
              status: 1,
              content: {
                current_version: '',
                latest_release: null,
                changeset: null,
                plugins: [],
                checked_at: 0,
              },
            };
          },
          updateLocalPlugins: async () => ({ status: 1, content: [] }),
        },
      };
    }
    // PluginSurface imports this helper; the render tests do not exercise it.
    if (id.includes('api/legacyEndpoints')) {
      return { preparePluginSurfaceHtml: (value) => value };
    }
    // DOMPurify needs a DOM; a passthrough stub is enough for the render tests.
    // __esModule makes the transpiled `import DOMPurify from 'dompurify'` read
    // our `default` rather than double-wrapping it.
    if (id === 'dompurify') {
      return { __esModule: true, default: { sanitize: (value) => value } };
    }
    // Phone gestures are not exercised by the render tests unless requested.
    if (id.includes('usePullAndSwipe')) {
      if (stubPullAndSwipe) {
        return {
          usePullAndSwipe: () => ({
            pullDistance: ref(0),
            refreshing: ref(false),
            nextUnreadPull: ref(0),
            stopRefreshing: () => {},
          }),
        };
      }

      return loadTsModule(
        fileURLToPath(new URL('../../src/vue/composables/usePullAndSwipe.ts', import.meta.url)),
        (dependency) => {
          if (dependency === 'vue') return require('vue');
          throw new Error(`Unexpected module: ${dependency}`);
        },
      );
    }
    if (id.includes('useLongPressContextMenu')) {
      return { useLongPressContextMenu: () => {} };
    }
    // The update panel's progress animation is covered by its own test; a
    // static value keeps the dialog render tests deterministic.
    if (id.includes('useSmoothProgress')) {
      return { useSmoothProgress: () => ({ value: ref(0), snapTo: () => {} }) };
    }
    // Media permissions are not exercised by the dialog render tests.
    if (id.includes('utils/articleMedia')) {
      return {
        canInlineMedia: () => false,
        isVideoOnlyArticle: () => false,
        mediaDisabled: () => false,
        youtubeEnclosureIds: () => [],
      };
    }
    // The Pinia stores pull in a large dependency graph that this renderer
    // does not need; a minimal stub is enough for the dialog under test.
    if (id === '../../stores' || id === '../stores') {
      return { useFeedsStore: () => ({ feeds: [], categories: [] }) };
    }
    // Sibling dialogs import each other; compile them on demand.
    if (id === './ArticleAttachments') {
      return { default: defineComponent({ setup: () => () => h('div') }) };
    }
    if (id.endsWith('.vue')) return loadDialogComponent(id);
    // Local .ts sources the components import are compiled on demand; the
    // allowlist in requireModule only covers third-party packages.
    const local = LOCAL_SOURCES[id];
    if (local !== undefined) {
      const source = readFileSync(new URL(local, import.meta.url), 'utf8');
      const compiled = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      const exports = {};
      new Function('require', 'exports', compiled)(localRequire, exports);
      return exports;
    }
    return requireModule(id);
  };
  // Execute the compiled local component, not remote or user-supplied code.
  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return module.exports.default;
}

function mount(Component, extraProps = {}) {
  let dialogProps;
  const renderer = createTestRenderer({
    createElement: (tag) => ({
      tag, children: [], listeners: new Map(),
      scrollTop: 0, scrollHeight: 100, clientHeight: 100,
      addEventListener(name, callback) { this.listeners.set(name, callback); },
      removeEventListener(name, callback) {
        if (this.listeners.get(name) === callback) this.listeners.delete(name);
      },
      querySelector(selector) {
        return findClass(this.children, selector.replace(/^\./, ''));
      },
      querySelectorAll() {
        return [];
      },
      getBoundingClientRect() {
        return this.class === 'headlines-end-next-unread'
          ? { top: 100, bottom: 120 }
          : { top: 0, bottom: 500 };
      },
    }),
    patchProp: (node, key, _old, value) => { node[key] = value; },
    insert: (node, parent) => { parent.children.push(node); node.parent = parent; },
  });
  const updates = [];
  const app = renderer.createApp(Component, {
    modelValue: false,
    'onUpdate:modelValue': (value) => updates.push(value),
    ...extraProps,
  });
  const passthrough = defineComponent({
    setup(_props, { slots }) { return () => h('stub', null, slots.default?.()); },
  });
  app.component('VDialog', defineComponent({
    inheritAttrs: false,
    props: { modelValue: Boolean },
    setup(props, { attrs, slots }) {
      return () => {
        dialogProps = { ...attrs, modelValue: props.modelValue };
        return h('dialog', null, slots.default?.());
      };
    },
  }));
  for (const name of ['VCard', 'VCardTitle', 'VCardText', 'VCardActions', 'VTabs', 'VTab',
    'VWindow', 'VWindowItem', 'VList', 'VListItem', 'VListItemTitle', 'VListItemSubtitle',
    'VCheckbox', 'VTextField', 'VTextarea', 'VSelect', 'VBtn', 'VSpacer', 'VDivider', 'VIcon',
    'VChip', 'VAlert', 'VProgressCircular', 'VSnackbar']) app.component(name, passthrough);
  const root = { children: [] };
  app.mount(root);
  return { app, root, updates, dialog: () => dialogProps };
}

for (const name of ['LabelsDialog', 'PreferencesDialog', 'HotkeyHelpDialog']) {
  test(`${name} forwards dialog updates without mutating its prop`, async () => {
    const Component = compileComponent(`../../src/vue/components/dialogs/${name}.vue`);
    const mounted = mount(Component);
    try {
      assert.equal(mounted.dialog().modelValue, false);
      mounted.dialog()['onUpdate:modelValue'](true);
      mounted.dialog()['onUpdate:modelValue'](false);
      await nextTick();
      assert.deepEqual(mounted.updates, [true, false]);
      assert.equal(mounted.dialog().modelValue, false);
    } finally {
      mounted.app.unmount();
    }
  });
}

for (const [label, flags, expected] of [
  ['ready', { hasMore: true, loading: false, loadingMore: false }, 1],
  ['loading', { hasMore: true, loading: true }, 0],
  ['loading more', { hasMore: true, loadingMore: true }, 0],
  ['exhausted', { hasMore: false }, 0],
]) {
  test(`HeadlinesList scroll listener: ${label}, then unmount`, async () => {
    const Component = compileComponent('../../src/vue/components/HeadlinesList.vue');
    let requests = 0;
    const mounted = mount(Component, {
      headlines: [], loading: false, ...flags,
      'onLoad-more': () => { requests++; },
    });
    const container = mounted.root.children[0];
    try {
      assert.equal(container.tag, 'div');
      assert.equal(typeof container.listeners.get('scroll'), 'function');
      container.listeners.get('scroll')();
      container.listeners.get('scroll')();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(requests, expected);
    } finally {
      mounted.app.unmount();
    }
    assert.equal(container.listeners.has('scroll'), false);
  });
}

test('every preference the dialog lists is exposed by RPC/sanityCheck', () => {
  // RPC/sanityCheck init-params is the only endpoint that returns preference
  // values. A preference listed in the dialog but absent here renders blank,
  // and saving it silently overwrites the real value with a default.
  const dialogSource = readFileSync(
    fileURLToPath(new URL('../../src/vue/components/dialogs/PreferencesDialog.vue', import.meta.url)),
    'utf8'
  );
  const rpcSource = readFileSync(
    fileURLToPath(new URL('../../classes/RPC.php', import.meta.url)),
    'utf8'
  );

  const dialogPrefs = [...dialogSource.matchAll(/name: '([a-z_]+)'/g)].map((m) => m[1]);
  assert.ok(dialogPrefs.length > 0, 'expected to find preference names in the dialog');

  // Restrict to the _make_init_params() method so unrelated Prefs:: uses in
  // RPC.php do not mask a missing entry.
  const methodStart = rpcSource.indexOf('function _make_init_params');
  assert.ok(methodStart > -1, 'could not locate _make_init_params in RPC.php');
  const methodBody = rpcSource.slice(methodStart, rpcSource.indexOf('private function image_to_base64', methodStart));
  const exposed = new Set(
    [...methodBody.matchAll(/Prefs::([A-Z_]+)/g)].map((m) => m[1].toLowerCase())
  );

  const missing = dialogPrefs.filter((name) => !exposed.has(name));
  assert.deepEqual(missing, [], `these dialog preferences are not in init-params: ${missing.join(', ')}`);
});

/** Minimal headline the list can render: the row template reads all of these. */
function articleFixture(overrides = {}) {
  return {
    id: 1,
    guid: 'article-1',
    title: 'Article',
    link: 'https://example.com/a',
    content: '<p>Body</p>',
    excerpt: '',
    updated: 'now',
    updated_long: 'now',
    is_marked: false,
    is_read: false,
    is_published: false,
    tags: [],
    labels: [],
    feed_id: 1,
    feed_title: 'Feed',
    comments_count: 0,
    comments_link: '',
    author: '',
    score: 0,
    note: '',
    feed_has_icon: false,
    pluginLeftButtons: [],
    pluginButtons: [],
    ...overrides,
  };
}

function findClass(nodes, className) {
  for (const node of nodes) {
    const classes = String(node.class ?? '').split(/\s+/);
    if (classes.includes(className)) return node;
    const found = findClass(node.children || [], className);
    if (found) return found;
  }
  return undefined;
}

test('HeadlinesList offers next unread when there are no headlines', async () => {
  const Component = compileComponent('../../src/vue/components/HeadlinesList.vue');
  let next = 0;
  const mounted = mount(Component, {
    headlines: [],
    loading: false,
    hasMore: false,
    loadingMore: false,
    firstIdChanged: false,
    'onNext-unread': () => { next++; },
  });
  try {
    await nextTick();
    const link = findClass(mounted.root.children, 'headlines-end-next-unread');
    assert.ok(link, 'the empty state should still offer the next unread feed');
    assert.equal(link.tag, 'button', 'the action must be a button');
    assert.equal(typeof link.onClick, 'function', 'the action must be clickable');
    link.onClick({ preventDefault() {} });
    assert.equal(next, 1, 'clicking the link must emit next-unread');
  } finally {
    mounted.app.unmount();
  }
});

test('HeadlinesList offers reload when new articles need a reload', async () => {
  const Component = compileComponent('../../src/vue/components/HeadlinesList.vue');
  let reload = 0;
  const mounted = mount(Component, {
    headlines: [],
    loading: false,
    hasMore: false,
    loadingMore: false,
    firstIdChanged: true,
    'onReload-current': () => { reload++; },
  });
  try {
    await nextTick();
    const link = findClass(mounted.root.children, 'headlines-empty-reload');
    assert.ok(link, 'the empty state should offer a reload action');
    assert.equal(link.tag, 'a', 'the reload action must be a link');
    assert.equal(typeof link.onClick, 'function', 'the reload action must be clickable');
    link.onClick({ preventDefault() {} });
    assert.equal(reload, 1, 'clicking reload must emit reload-current');
    assert.equal(
      findClass(mounted.root.children, 'headlines-end-next-unread'),
      undefined,
      'the reload action takes precedence over next unread',
    );
  } finally {
    mounted.app.unmount();
  }
});

test('HeadlinesList keeps the next unread link at the end while pages remain', async () => {
  const Component = compileComponent('../../src/vue/components/HeadlinesList.vue');
  const headline = articleFixture();

  const originalIO = globalThis.IntersectionObserver;
  const originalRO = globalThis.ResizeObserver;
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  let next = 0;
  const mounted = mount(Component, {
    headlines: [headline],
    loading: false,
    combined: false,
    hasMore: true,
    loadingMore: false,
    firstIdChanged: false,
    selectedIds: new Set(),
    'onNext-unread': () => { next++; },
  });

  try {
    await nextTick();
    const link = findClass(mounted.root.children, 'headlines-end-next-unread');
    assert.ok(link, 'the end link must be offered while more pages remain');
    assert.equal(link.tag, 'button');
    assert.equal(typeof link.onClick, 'function');
    link.onClick({ preventDefault() {} });
    assert.equal(next, 1, 'clicking the link must emit next-unread');

    const footer = findClass(mounted.root.children, 'headlines-end');
    assert.ok(footer, 'the link must sit in the end-of-list footer');
    assert.ok(
      String(footer.class ?? '').split(/\s+/).includes('headlines-end--inline'),
      'the footer must drop its trailing spacer while pages remain',
    );
  } finally {
    mounted.app.unmount();
    globalThis.IntersectionObserver = originalIO;
    globalThis.ResizeObserver = originalRO;
  }
});

test('HeadlinesList hides the end link while a page is loading', async () => {
  const Component = compileComponent('../../src/vue/components/HeadlinesList.vue');
  const originalIO = globalThis.IntersectionObserver;
  const originalRO = globalThis.ResizeObserver;
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  // The store shares loading/loadingMore across feeds, so switching feeds while
  // a page is in flight would leave the destination unable to page.
  const mounted = mount(Component, {
    headlines: [articleFixture()],
    loading: true,
    combined: false,
    hasMore: true,
    loadingMore: true,
    firstIdChanged: false,
    selectedIds: new Set(),
    'onNext-unread': () => { throw new Error('must not be reachable while loading'); },
  });

  try {
    await nextTick();
    assert.equal(
      findClass(mounted.root.children, 'headlines-end-next-unread'),
      undefined,
      'the end link must not render while a page is in flight',
    );
  } finally {
    mounted.app.unmount();
    globalThis.IntersectionObserver = originalIO;
    globalThis.ResizeObserver = originalRO;
  }
});

test('HeadlinesList emits next-unread on an upward swipe with no headlines', async () => {
  const originalWindow = globalThis.window;
  globalThis.window = {
    matchMedia: () => ({ matches: true }),
    setTimeout: globalThis.setTimeout,
  };

  try {
    const Component = compileComponent('../../src/vue/components/HeadlinesList.vue', {
      stubPullAndSwipe: false,
    });
    let next = 0;
    const mounted = mount(Component, {
      headlines: [],
      loading: false,
      hasMore: false,
      loadingMore: false,
      firstIdChanged: false,
      'onNext-unread': () => { next++; },
    });

    try {
      const container = mounted.root.children[0];
      const start = container.listeners.get('touchstart');
      const end = container.listeners.get('touchend');
      assert.equal(typeof start, 'function');
      assert.equal(typeof end, 'function');

      start({ touches: [{ clientY: 300, clientX: 100 }], target: { closest: () => null } });
      end({ touches: [], changedTouches: [{ clientY: 200, clientX: 100 }] });

      assert.equal(next, 1, 'an upward swipe on an empty feed should advance');
    } finally {
      mounted.app.unmount();
    }
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test('an end-region swipe advances a one-article feed', async () => {
  const originalWindow = globalThis.window;
  const originalIO = globalThis.IntersectionObserver;
  const originalRO = globalThis.ResizeObserver;
  globalThis.window = {
    matchMedia: () => ({ matches: true }),
    setTimeout: globalThis.setTimeout,
  };
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  try {
    const Component = compileComponent('../../src/vue/components/HeadlinesList.vue', {
      stubPullAndSwipe: false,
    });
    let next = 0;
    const mounted = mount(Component, {
      headlines: [articleFixture()],
      loading: false,
      combined: true,
      hasMore: false,
      loadingMore: false,
      firstIdChanged: false,
      selectedIds: new Set(),
      'onNext-unread': () => { next++; },
    });

    try {
      const container = mounted.root.children[0];
      const start = container.listeners.get('touchstart');
      const end = container.listeners.get('touchend');
      const endRegion = { closest: (selector) => (selector === '.headlines-end' ? {} : null) };

      start({ touches: [{ clientY: 300, clientX: 100 }], target: endRegion });
      end({ touches: [], changedTouches: [{ clientY: 200, clientX: 100 }] });

      assert.equal(next, 1, 'a swipe that starts on the end affordance must advance');
    } finally {
      mounted.app.unmount();
    }
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    if (originalIO === undefined) delete globalThis.IntersectionObserver;
    else globalThis.IntersectionObserver = originalIO;
    if (originalRO === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = originalRO;
  }
});

test('an expanded combined row exposes a close control', async () => {
  const Component = compileComponent('../../src/vue/components/HeadlinesList.vue');
  const headline = articleFixture({ is_read: true });

  const originalIO = globalThis.IntersectionObserver;
  const originalRO = globalThis.ResizeObserver;
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  let action = null;
  const mounted = mount(Component, {
    headlines: [headline],
    loading: false,
    combined: true,
    activeId: 1,
    cdmExpanded: false,
    hasMore: false,
    loadingMore: false,
    firstIdChanged: false,
    selectedIds: new Set(),
    onAction: (_headline, value) => { action = value; },
  });

  try {
    await nextTick();
    const left = findClass(mounted.root.children, 'hl-left');
    assert.ok(left, 'the expanded row must have a left control cluster');
    const close = findClass(left.children, 'hl-close');
    assert.ok(close, 'the close control must live in the always-visible left cluster');
    assert.equal(close.tag, 'button');
    assert.equal(close.title, 'Close article');
    assert.equal(close['aria-label'], 'Close article');
    assert.equal(typeof close.onClick, 'function');
    close.onClick({ stopPropagation() {} });
    assert.equal(action, 'collapse', 'the close control must collapse the row');
  } finally {
    mounted.app.unmount();
    if (originalIO === undefined) delete globalThis.IntersectionObserver;
    else globalThis.IntersectionObserver = originalIO;
    if (originalRO === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = originalRO;
  }
});

/** Text of a rendered tree, so a test can assert what the panel shows. */
function textOf(node) {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (node && typeof node === 'object') {
    if ('text' in node) return String(node.text);
    return textOf(node.children);
  }
  return '';
}

const SEEDED_RELEASE = {
  current_version: 'v1.26.1',
  latest_release: {
    tag_name: 'v1.26.2',
    html_url: 'https://example.test/v1.26.2',
    body: 'notes',
    published_at: '',
  },
  changeset: { id: 'v1.26.2', compare_url: 'https://example.test/compare' },
  plugins: [],
  checked_at: 1700000000,
};

test('a seeded Updates panel paints the known release and only refreshes the cache', async () => {
  const Component = compileComponent('../../src/vue/components/dialogs/UpdatesPanel.vue');
  // The panel labels the running version from the shell it rendered in.
  globalThis.window = { __ttrss_version: 'v1.26.1' };
  updateCheckCalls.length = 0;
  const mounted = mount(Component, { initialInfo: SEEDED_RELEASE });
  try {
    const firstPaint = textOf(mounted.root.children);
    assert.match(firstPaint, /v1\.26\.2/);
    assert.doesNotMatch(firstPaint, /Checking for updates/);
    await nextTick();
    assert.deepEqual(updateCheckCalls, [false]);
    assert.match(firstPaint, /Update now/);
    // The quiet refresh must not put the spinner over the content it has.
    assert.doesNotMatch(textOf(mounted.root.children), /Checking for updates/);
  } finally {
    mounted.app.unmount();
    delete globalThis.window;
  }
});

test('a seed with nothing to act on still asks for a fresh release list', async () => {
  const Component = compileComponent('../../src/vue/components/dialogs/UpdatesPanel.vue');
  globalThis.window = { __ttrss_version: 'v1.26.2' };
  updateCheckCalls.length = 0;
  const idle = { ...SEEDED_RELEASE, changeset: null, latest_release: { ...SEEDED_RELEASE.latest_release, tag_name: 'v1.26.2' } };
  const mounted = mount(Component, { initialInfo: idle });
  try {
    await nextTick();
    assert.deepEqual(updateCheckCalls, [true]);
  } finally {
    mounted.app.unmount();
    delete globalThis.window;
  }
});

test('an unseeded Updates panel still asks for a fresh release list', async () => {
  const Component = compileComponent('../../src/vue/components/dialogs/UpdatesPanel.vue');
  globalThis.window = { __ttrss_version: 'v1.26.1' };
  updateCheckCalls.length = 0;
  const mounted = mount(Component);
  try {
    await nextTick();
    assert.deepEqual(updateCheckCalls, [true]);
  } finally {
    mounted.app.unmount();
    delete globalThis.window;
  }
});

const failedAnswer = (currentVersion) => ({
  current_version: currentVersion,
  latest_release: null,
  releases: [],
  changeset: null,
  plugins: [],
  checked_at: 1700000100,
  check_failed: true,
});

test('a failed cached refresh keeps an offer the server has not installed yet', async () => {
  const Component = compileComponent('../../src/vue/components/dialogs/UpdatesPanel.vue');
  globalThis.window = { __ttrss_version: 'v1.26.1' };
  updateCheckCalls.length = 0;
  updateAnswer = failedAnswer('v1.26.1');
  const mounted = mount(Component, { initialInfo: SEEDED_RELEASE });
  try {
    await nextTick();
    await nextTick();
    const text = textOf(mounted.root.children);
    assert.match(text, /A newer release\s+v1\.26\.2\s+is available/);
  } finally {
    mounted.app.unmount();
    updateAnswer = null;
    delete globalThis.window;
  }
});

test('a failed cached refresh drops an offer that is already installed', async () => {
  const Component = compileComponent('../../src/vue/components/dialogs/UpdatesPanel.vue');
  globalThis.window = { __ttrss_version: 'v1.26.1' };
  updateCheckCalls.length = 0;
  updateAnswer = failedAnswer('v1.26.2');
  const mounted = mount(Component, { initialInfo: SEEDED_RELEASE });
  try {
    await nextTick();
    await nextTick();
    assert.doesNotMatch(textOf(mounted.root.children), /A newer release\s+v1\.26\.2\s+is available/);
  } finally {
    mounted.app.unmount();
    updateAnswer = null;
    delete globalThis.window;
  }
});

test('a cached open reports a failed core check', async () => {
  const Component = compileComponent('../../src/vue/components/dialogs/UpdatesPanel.vue');
  globalThis.window = { __ttrss_version: 'v1.26.1' };
  updateCheckCalls.length = 0;
  updateAnswer = { ...failedAnswer('v1.26.1'), plugins: ['auth_ldap'] };
  const pluginsOnly = { ...SEEDED_RELEASE, changeset: null, plugins: ['auth_ldap'] };
  const mounted = mount(Component, { initialInfo: pluginsOnly });
  try {
    await nextTick();
    await nextTick();
    const text = textOf(mounted.root.children);
    assert.match(text, /Could not check for updates/);
    assert.doesNotMatch(text, /Update checks are disabled/);
  } finally {
    mounted.app.unmount();
    updateAnswer = null;
    delete globalThis.window;
  }
});

test('an unreadable current version drops the offer, as the server would', async () => {
  const Component = compileComponent('../../src/vue/components/dialogs/UpdatesPanel.vue');
  globalThis.window = { __ttrss_version: 'v1.26.1' };
  updateCheckCalls.length = 0;
  updateAnswer = failedAnswer('');
  const mounted = mount(Component, { initialInfo: SEEDED_RELEASE });
  try {
    await nextTick();
    await nextTick();
    // RPC::_is_newer_release() never reports a version it cannot read as newer,
    // so updatecore would refuse this tag.
    assert.doesNotMatch(textOf(mounted.root.children), /A newer release\s+v1\.26\.2\s+is available/);
  } finally {
    mounted.app.unmount();
    updateAnswer = null;
    delete globalThis.window;
  }
});
