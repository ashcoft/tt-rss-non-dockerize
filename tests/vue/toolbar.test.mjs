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

// The badge follows the active view: the unread and adaptive views show the
// feed's unread total (catch-up lowers it row by row), the selections the
// server does not count per feed use the loaded rows, and labels get a badge
// even though they report no feed info.
test('the unread view shows the feed unread total', async () => {
  const { app, elements } = mountToolbar({
    feedInfo: { id: 1, title: 'Feed', unread: 42, aux: 900 },
    modelViewMode: 'unread',
    viewCount: 30,
  });

  try {
    await nextTick();
    const counter = elements.find(element => element.props.class === 'toolbar-counter');
    assert.ok(counter, 'expected a toolbar counter');
    assert.equal(textOf(counter), '42', 'the feed total wins over the loaded page');
    assert.equal(counter.props.title, '42 unread');
  } finally {
    app.unmount();
  }
});

test('the badge names the starred view from the loaded rows', async () => {
  const { app, elements } = mountToolbar({
    feedInfo: { id: -1, title: 'Starred articles', unread: 0, aux: 90 },
    modelViewMode: 'marked',
    viewCount: 3,
  });

  try {
    await nextTick();
    const counter = elements.find(element => element.props.class === 'toolbar-counter');
    assert.ok(counter, 'expected a toolbar counter');
    assert.equal(textOf(counter), '3');
    assert.equal(counter.props.title, '3 starred');
  } finally {
    app.unmount();
  }
});

test('an emptied unread view still shows zero', async () => {
  const { app, elements } = mountToolbar({
    feedInfo: { id: 1, title: 'Feed', unread: 0, aux: 900 },
    modelViewMode: 'unread',
    viewCount: 0,
  });

  try {
    await nextTick();
    const counter = elements.find(element => element.props.class === 'toolbar-counter');
    assert.ok(counter, 'zero is a count, not a missing counter');
    assert.equal(textOf(counter), '0');
    assert.equal(counter.props.title, '0 unread');
  } finally {
    app.unmount();
  }
});

test('a label without feed info still shows the loaded count', async () => {
  const { app, elements } = mountToolbar({
    feedInfo: null,
    modelViewMode: 'unread',
    viewCount: 12,
  });

  try {
    await nextTick();
    const counter = elements.find(element => element.props.class === 'toolbar-counter');
    assert.ok(counter, 'labels have no feed info, so the loaded rows are the only source');
    assert.equal(textOf(counter), '12');
    assert.equal(counter.props.title, '12 unread');
  } finally {
    app.unmount();
  }
});

// While a foreground load runs the loaded rows belong to the previous view, so
// the badge must fall back to the feed counters instead of labelling the new
// selection with the old page.
test('a selection view falls back to the feed counters while loading', async () => {
  const { app, elements } = mountToolbar({
    feedInfo: { id: -1, title: 'Starred articles', unread: 0, aux: 90 },
    modelViewMode: 'marked',
    viewCount: null,
  });

  try {
    await nextTick();
    const counter = elements.find(element => element.props.class === 'toolbar-counter');
    assert.ok(counter, 'expected a toolbar counter');
    assert.equal(textOf(counter), '90', 'the feed total stands in for the missing page');
  } finally {
    app.unmount();
  }
});

// Recently read ignores the unread filter server-side, so "0 unread" beside a
// full list would be wrong; the loaded rows describe that view.
test('recently read shows the loaded rows instead of a bare zero', async () => {
  const { app, elements } = mountToolbar({
    feedInfo: { id: -6, title: 'Recently read', unread: 0, aux: 0 },
    modelViewMode: 'unread',
    viewCount: 30,
  });

  try {
    await nextTick();
    const counter = elements.find(element => element.props.class === 'toolbar-counter');
    assert.ok(counter, 'expected a toolbar counter');
    assert.equal(textOf(counter), '30');
    assert.equal(counter.props.title, '30 unread');
  } finally {
    app.unmount();
  }
});


// The `N feeds` badge follows the view too: in the unread view it counts the
// feeds that still have unread articles, so it drops as they are cleared.
test('the feeds badge counts feeds with unread in the unread view', async () => {
  const { app, elements } = mountToolbar({
    feedInfo: { id: 3, title: 'Category', unread: 40 },
    feedIsCat: true,
    feedCount: 12,
    feedCountUnread: 4,
    modelViewMode: 'unread',
  });

  try {
    await nextTick();
    const badge = elements.find(element => element.props.class === 'toolbar-feed-count');
    assert.ok(badge, 'expected a feeds badge');
    assert.equal(textOf(badge), '4 feeds');
    assert.equal(badge.props.title, '4 feeds with unread in this category');
  } finally {
    app.unmount();
  }
});

test('the feeds badge is the plain category size in other views', async () => {
  const { app, elements } = mountToolbar({
    feedInfo: { id: 3, title: 'Category', unread: 40 },
    feedIsCat: true,
    feedCount: 12,
    feedCountUnread: 4,
    modelViewMode: 'adaptive',
  });

  try {
    await nextTick();
    const badge = elements.find(element => element.props.class === 'toolbar-feed-count');
    assert.ok(badge, 'expected a feeds badge');
    assert.equal(textOf(badge), '12 feeds');
    assert.equal(badge.props.title, '12 feeds in this category');
  } finally {
    app.unmount();
  }
});

test('the feeds badge disappears when no feed has unread left', async () => {
  const { app, elements } = mountToolbar({
    feedInfo: { id: 3, title: 'Category', unread: 0 },
    feedIsCat: true,
    feedCount: 12,
    feedCountUnread: 0,
    modelViewMode: 'unread',
  });

  try {
    await nextTick();
    assert.equal(
      elements.find(element => element.props.class === 'toolbar-feed-count'),
      undefined,
      'a category of 12 feeds must not read "0 feeds"',
    );
  } finally {
    app.unmount();
  }
});
