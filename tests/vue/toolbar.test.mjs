/**
 * Regression tests for the toolbar menus.
 *
 * These render the real Toolbar component and inspect the icons/titles it
 * produces, so equivalent markup with different attribute order or spacing is
 * still caught.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { defineComponent, h, nextTick } from 'vue';
import { parse, compileScript } from 'vue/compiler-sfc';
import ts from 'typescript';
import { createTestRenderer } from './helpers/test-renderer.mjs';

const require = createRequire(import.meta.url);

function compileToolbar() {
  const filename = fileURLToPath(new URL('../../src/vue/components/Toolbar.vue', import.meta.url));
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  assert.deepEqual(errors, []);

  const script = compileScript(descriptor, { id: 'toolbar', inlineTemplate: true });
  const { outputText } = ts.transpileModule(script.content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });

  const module = { exports: {} };
  const localRequire = (id) => {
    if (id === 'vue') return require('vue');
    if (id.includes('PluginSurface')) {
      return { default: defineComponent({ setup: () => () => h('div') }) };
    }
    throw new Error(`Unexpected module: ${id}`);
  };

  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return module.exports.default;
}

function textOf(vnode) {
  if (typeof vnode === 'string') return vnode;
  if (typeof vnode === 'number') return String(vnode);
  if (Array.isArray(vnode)) return vnode.map(textOf).join('');
  if (vnode && typeof vnode === 'object') {
    if ('text' in vnode) return String(vnode.text);
    return textOf(vnode.children);
  }
  return '';
}

function mountToolbar(props = { feedInfo: null }) {
  const icons = [];
  const titles = [];
  const elements = [];
  const renderer = createTestRenderer({
    createElement: (tag) => {
      const node = { tag, children: [], props: {}, listeners: new Map() };
      elements.push(node);
      return node;
    },
  });

  const app = renderer.createApp(compileToolbar(), props);

  app.component('VMenu', defineComponent({
    setup(_props, { slots }) {
      return () => h('menu', null, [
        slots.activator?.({ props: {} }),
        slots.default?.(),
      ]);
    },
  }));

  app.component('VListItem', defineComponent({
    inheritAttrs: false,
    setup(_props, { slots }) {
      return () => h('item', null, [slots.default?.(), slots.prepend?.(), slots.append?.()]);
    },
  }));

  app.component('VListItemTitle', defineComponent({
    setup(_props, { slots }) {
      return () => {
        const content = slots.default?.();
        titles.push(textOf(content));
        return h('title', null, content);
      };
    },
  }));

  app.component('VIcon', defineComponent({
    inheritAttrs: false,
    setup(_props, { attrs, slots }) {
      return () => {
        const content = slots.default?.();
        icons.push({ attrs, text: textOf(content) });
        return h('icon', null, content);
      };
    },
  }));

  const passthrough = defineComponent({
    setup(_props, { slots }) { return () => h('stub', null, slots.default?.()); },
  });
  for (const name of ['VList', 'VBtn', 'VSpacer', 'VDivider', 'VSelect']) {
    app.component(name, passthrough);
  }

  app.mount({ children: [] });
  return { app, icons, titles, elements };
}

test('the sort menu does not render a check icon for the selected item', async () => {
  const { app, icons, titles } = mountToolbar();

  try {
    await nextTick();
    assert.ok(titles.includes('Default'), 'the sort menu must render its options');
    assert.ok(titles.includes('Newest first'), 'the sort menu must render its options');
    assert.ok(
      !icons.some(icon => icon.text === 'mdi-check' || icon.attrs.icon === 'mdi-check'),
      'the sort menu must not render a plain check icon',
    );
  } finally {
    app.unmount();
  }
});

test('the actions menu no longer offers the theme toggle', async () => {
  const { app, icons, titles } = mountToolbar();

  try {
    await nextTick();
    assert.ok(titles.includes('Preferences...'), 'the actions menu must render its items');
    assert.ok(titles.includes('Keyboard shortcuts help'), 'the actions menu must render its items');
    assert.ok(
      !titles.some(title => title.includes('Toggle light/dark theme')),
      'the theme toggle action must be removed',
    );
    assert.ok(
      !icons.some(icon => icon.text === 'mdi-theme-light-dark' || icon.attrs.icon === 'mdi-theme-light-dark'),
      'the theme toggle icon must be removed',
    );
  } finally {
    app.unmount();
  }
});

test('the toolbar shows the total when a virtual feed has no unread articles', async () => {
  const { app, elements } = mountToolbar({
    feedInfo: { id: 0, title: 'Archived articles', unread: 0, aux: 42 },
  });

  try {
    await nextTick();
    const counter = elements.find(element => element.props.class === 'toolbar-counter');
    assert.ok(counter, 'expected a toolbar counter');
    assert.equal(textOf(counter), '42');
  } finally {
    app.unmount();
  }
});

test('the toolbar prefers the unread count over the virtual feed total', async () => {
  const { app, elements } = mountToolbar({
    feedInfo: { id: -1, title: 'Starred articles', unread: 5, aux: 42 },
  });

  try {
    await nextTick();
    const counter = elements.find(element => element.props.class === 'toolbar-counter');
    assert.ok(counter, 'expected a toolbar counter');
    assert.equal(textOf(counter), '5');
  } finally {
    app.unmount();
  }
});

/** Mount the toolbar, settle the render, and hand back its two badges. */
async function badges(props) {
  const { app, elements } = mountToolbar(props);
  await nextTick();
  return {
    app,
    counter: elements.find(element => element.props.class === 'toolbar-counter'),
    feeds: elements.find(element => element.props.class === 'toolbar-feed-count'),
  };
}

// The badge above the articles follows the view: unread shows the feed's queue
// (which catch-up lowers row by row), the selections the server does not count
// per feed use the loaded rows, and a load keeps the feed counters as fallback.
test('the counter follows the active view', async () => {
  const cases = [
    {
      name: 'unread uses the feed total, not the loaded page',
      props: { feedInfo: { id: 1, title: 'Feed', unread: 42, aux: 900 }, modelViewMode: 'unread', viewCount: 30 },
      text: '42',
      title: '42 unread',
    },
    {
      name: 'an emptied unread view still shows zero',
      props: { feedInfo: { id: 1, title: 'Feed', unread: 0, aux: 900 }, modelViewMode: 'unread', viewCount: 0 },
      text: '0',
      title: '0 unread',
    },
    {
      name: 'starred counts the loaded rows',
      props: { feedInfo: { id: -1, title: 'Starred articles', unread: 0, aux: 90 }, modelViewMode: 'marked', viewCount: 3 },
      text: '3',
      title: '3 starred',
    },
    {
      name: 'a label without feed info uses the loaded rows',
      props: { feedInfo: null, modelViewMode: 'unread', viewCount: 12 },
      text: '12',
      title: '12 unread',
    },
    {
      name: 'a selection view falls back to the feed counters while loading',
      props: { feedInfo: { id: -1, title: 'Starred articles', unread: 0, aux: 90 }, modelViewMode: 'marked', viewCount: null },
      text: '90',
      title: '90 articles',
    },
    {
      name: 'recently read ignores the unread filter',
      props: { feedInfo: { id: -6, title: 'Recently read', unread: 0, aux: 0 }, modelViewMode: 'unread', viewCount: 30 },
      text: '30',
      title: '30 unread',
    },
  ];

  for (const entry of cases) {
    const { app, counter } = await badges(entry.props);
    try {
      assert.ok(counter, `${entry.name}: expected a toolbar counter`);
      assert.equal(textOf(counter), entry.text, entry.name);
      assert.equal(counter.props.title, entry.title, entry.name);
    } finally {
      app.unmount();
    }
  }
});

// The `N feeds` badge follows the view too: in the unread view it counts the
// feeds that still have unread articles, so it drops as they are cleared.
test('the feeds badge follows the active view', async () => {
  const cases = [
    {
      name: 'unread counts feeds with unread',
      props: { feedInfo: { id: 3, title: 'Category', unread: 40 }, feedIsCat: true, feedCount: 12, feedCountUnread: 4, modelViewMode: 'unread' },
      text: '4 feeds',
      title: '4 feeds with unread in this category',
    },
    {
      name: 'other views count every feed',
      props: { feedInfo: { id: 3, title: 'Category', unread: 40 }, feedIsCat: true, feedCount: 12, feedCountUnread: 4, modelViewMode: 'adaptive' },
      text: '12 feeds',
      title: '12 feeds in this category',
    },
    {
      name: 'no badge once every feed is read',
      props: { feedInfo: { id: 3, title: 'Category', unread: 0 }, feedIsCat: true, feedCount: 12, feedCountUnread: 0, modelViewMode: 'unread' },
      text: null,
      title: null,
    },
  ];

  for (const entry of cases) {
    const { app, feeds } = await badges(entry.props);
    try {
      if (entry.text === null) {
        assert.equal(feeds, undefined, `${entry.name}: a category of 12 feeds must not read "0 feeds"`);
      } else {
        assert.ok(feeds, `${entry.name}: expected a feeds badge`);
        assert.equal(textOf(feeds), entry.text, entry.name);
        assert.equal(feeds.props.title, entry.title, entry.name);
      }
    } finally {
      app.unmount();
    }
  }
});
