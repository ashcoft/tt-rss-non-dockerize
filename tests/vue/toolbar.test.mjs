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
import { createRenderer, defineComponent, h, nextTick } from 'vue';
import { parse, compileScript } from 'vue/compiler-sfc';
import ts from 'typescript';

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
    return require(id);
  };

  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return module.exports.default;
}

function textOf(vnode) {
  if (typeof vnode === 'string') return vnode;
  if (typeof vnode === 'number') return String(vnode);
  if (Array.isArray(vnode)) return vnode.map(textOf).join('');
  if (vnode && typeof vnode === 'object') return textOf(vnode.children);
  return '';
}

function mountToolbar() {
  const icons = [];
  const titles = [];
  const renderer = createRenderer({
    createElement: (tag) => ({ tag, children: [], props: {}, listeners: new Map() }),
    createText: (text) => ({ text }),
    createComment: (text) => ({ text }),
    setText: (node, text) => { node.text = text; },
    setElementText: (node, text) => { node.text = text; },
    patchProp: (node, key, _old, value) => { node.props[key] = value; },
    insert: (node, parent) => { (parent.children ||= []).push(node); node.parent = parent; },
    remove: (node) => {
      const index = node.parent?.children?.indexOf(node) ?? -1;
      if (index >= 0) node.parent.children.splice(index, 1);
    },
    parentNode: (node) => node.parent,
    nextSibling: () => null,
  });

  const app = renderer.createApp(compileToolbar(), { feedInfo: null });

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
  return { app, icons, titles };
}

test('the sort menu does not render a check icon for the selected item', async () => {
  const { app, icons } = mountToolbar();

  try {
    await nextTick();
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
