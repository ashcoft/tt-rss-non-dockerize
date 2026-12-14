/**
 * Regression test: FeedTree must emit `select` for a feed item.
 *
 * The browser harness could not reliably trigger v-list-item clicks, so this
 * exercises the component with a stub VListItem that exposes the click handler
 * it was given. That proves the wiring from item click to emitted event, which
 * is what the app depends on to load headlines.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { defineComponent, h, nextTick, reactive } from 'vue';
import { parse, compileScript } from 'vue/compiler-sfc';
import ts from 'typescript';
import { createTestRenderer } from './helpers/test-renderer.mjs';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const require = createRequire(import.meta.url);

function compileComponent(relativePath) {
  const filename = fileURLToPath(new URL(relativePath, import.meta.url));
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  assert.deepEqual(errors, []);
  const script = compileScript(descriptor, { id: 'regression', inlineTemplate: true });
  const { outputText } = ts.transpileModule(script.content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  const localRequire = (id) => {
    // Gesture wiring is not exercised by the render test.
    if (id.includes('useLongPressContextMenu')) {
      return { useLongPressContextMenu: () => {} };
    }
    if (id.includes('utils/feedColors')) {
      return loadTsModule(
        fileURLToPath(new URL('../../src/vue/utils/feedColors.ts', import.meta.url)),
        (dependency) => {
          throw new Error(`Unexpected module: ${dependency}`);
        },
      );
    }
    return require(id);
  };
  // Executes the compiled local component, not remote or user-supplied code.
  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return module.exports.default;
}

const FeedTree = compileComponent('../../src/vue/components/FeedTree.vue');

/**
 * Mount FeedTree with a VListItem stub that records every element it renders
 * along with the click handler it was passed.
 */
function mountFeedTree(props) {
  const items = [];
  const elements = [];

  const renderer = createTestRenderer({
    createElement: (tag) => {
      const node = { tag, children: [], props: {} };
      elements.push(node);
      return node;
    },
  });

  const propsState = reactive({ ...props });
  const app = renderer.createApp({
    setup() { return () => h(FeedTree, propsState); },
  });

  const textOf = (nodes) => {
    if (typeof nodes === 'string') return nodes;
    if (typeof nodes === 'number') return String(nodes);
    if (Array.isArray(nodes)) return nodes.map(textOf).join('');
    if (nodes && typeof nodes === 'object') return textOf(nodes.children);
    return '';
  };

  // VListItem records its props (including onClick) then renders its slots.
  // The text is kept so a test can find context-menu entries by their label.
  app.component('VListItem', defineComponent({
    inheritAttrs: false,
    setup(_props, { attrs, slots }) {
      return () => {
        items.push({ ...attrs, text: textOf(slots.default?.()) });
        return h('item', null, [
          slots.prepend?.(),
          slots.default?.(),
          slots.append?.(),
        ]);
      };
    },
  }));

  // The context menus are always rendered so their entries are testable.
  app.component('VMenu', defineComponent({
    setup(_props, { slots }) {
      return () => h('menu', null, [slots.default?.()]);
    },
  }));

  const passthrough = defineComponent({
    setup(_props, { slots }) { return () => h('stub', null, slots.default?.()); },
  });
  // v-list-group renders its activator (a scoped slot) plus its children; a
  // plain passthrough would drop the activator and with it the category row.
  // It supplies a group toggle handler, like Vuetify, so a test can prove the
  // category row drops it instead of toggling on a name click.
  const groupToggles = [];
  app.component('VListGroup', defineComponent({
    setup(groupProps, { slots }) {
      return () => h('group', null, [
        slots.activator?.({
          props: {
            id: `group-${groupProps.value}`,
            onClick: () => groupToggles.push(groupProps.value),
          },
        }),
        slots.default?.(),
      ]);
    },
  }));
  const buttons = [];
  // VBtn records its props (including onClick and title) so a test can invoke
  // the reorder handlers.
  app.component('VBtn', defineComponent({
    inheritAttrs: false,
    setup(_props, { attrs, slots }) {
      return () => {
        buttons.push(attrs);
        return h('btn', null, slots.default?.());
      };
    },
  }));
  for (const name of ['VTextField', 'VList', 'VIcon', 'VChip']) {
    app.component(name, passthrough);
  }

  app.mount({ children: [] });
  return {
    items,
    buttons,
    elements,
    groupToggles,
    setProps: (next) => Object.assign(propsState, next),
  };
}

const feeds = [
  { id: 7, title: 'Alpha Feed', unread: 3, cat_id: null },
];

test('FeedTree emits select with the feed id when an uncategorized feed is clicked', async () => {
  const { items } = mountFeedTree({
    feeds,
    categories: [],
    labels: [],
    onSelect: (id, isCat) => { selected.push([id, isCat]); },
  });
  const selected = [];

  await nextTick();

  const feedItem = items.find((i) => i.title === 'Alpha Feed');
  assert.ok(feedItem, `expected an Alpha Feed item, saw: ${JSON.stringify(items.map(i => i.title))}`);
  assert.equal(typeof feedItem.onClick, 'function', 'feed item must have a click handler');

  feedItem.onClick();

  assert.deepEqual(selected, [[7, false]]);
});

test('FeedTree emits select with isCat true for a category item', async () => {
  const { items } = mountFeedTree({
    feeds: [{ id: 9, title: 'In Cat', unread: 1, cat_id: 3 }],
    categories: [{ id: 3, title: 'News', unread: 1, parent_id: null }],
    labels: [],
    onSelect: (id, isCat) => { selected.push([id, isCat]); },
  });
  const selected = [];

  await nextTick();

  const catItem = items.find((i) => i.title === 'News');
  assert.ok(catItem, `expected a News category, saw: ${JSON.stringify(items.map(i => i.title))}`);
  assert.equal(typeof catItem.onClick, 'function');

  catItem.onClick();

  assert.deepEqual(selected, [[3, true]]);
});

test('clicking a category name selects it without toggling the group', async () => {
  const selected = [];
  const { items, buttons, groupToggles } = mountFeedTree({
    feeds: [{ id: 9, title: 'In Cat', unread: 1, cat_id: 3 }],
    categories: [{ id: 3, title: 'News', unread: 1, parent_id: null }],
    labels: [],
    onSelect: (id, isCat) => { selected.push([id, isCat]); },
  });

  await nextTick();

  const catItem = items.find((i) => i.title === 'News');
  assert.ok(catItem, 'expected a News category');
  assert.equal(typeof catItem.onClick, 'function', 'name click must be the row handler, not the group toggle');

  catItem.onClick();

  assert.deepEqual(selected, [[3, true]]);
  assert.deepEqual(groupToggles, [], 'a name click must not call the group toggle');
  // The category's own expanded state must not change either.
  assert.ok(
    buttons.some((button) => button['aria-label'] === 'Expand News'),
    'the category should still be collapsed',
  );
  assert.ok(
    !buttons.some((button) => button['aria-label'] === 'Collapse News'),
    'the name click must not expand the category',
  );
});

test('clicking a category +/- button toggles only that category without selecting it', async () => {
  const selected = [];
  const { buttons } = mountFeedTree({
    feeds: [{ id: 9, title: 'In Cat', unread: 1, cat_id: 3 }],
    categories: [{ id: 3, title: 'News', unread: 1, parent_id: null }],
    labels: [],
    onSelect: (id, isCat) => { selected.push([id, isCat]); },
  });

  await nextTick();

  const expand = buttons.findLast((button) => button['aria-label'] === 'Expand News');
  assert.ok(expand, 'expected a category +/- button');
  assert.equal(expand['aria-expanded'], false);

  expand.onClick({ stopPropagation() {} });
  await nextTick();

  assert.deepEqual(selected, [], 'expanding a category must not change the selected feed');
  const collapse = buttons.findLast((button) => button['aria-label'] === 'Collapse News');
  assert.ok(collapse, 'the category should now be expanded');
  assert.equal(collapse['aria-expanded'], true);

  collapse.onClick({ stopPropagation() {} });
  await nextTick();

  assert.ok(
    buttons.findLast((button) => button['aria-label'] === 'Expand News'),
    'the category should collapse again',
  );
});

test('FeedTree keeps feed actions in the context menu only', async () => {
  const { buttons } = mountFeedTree({
    feeds: [{ id: 7, title: 'Alpha Feed', unread: 3, cat_id: 3 }],
    categories: [{ id: 3, title: 'News', unread: 1, parent_id: null }],
    labels: [],
  });

  await nextTick();

  const titles = buttons.map((button) => button.title).filter(Boolean);
  for (const title of [
    'Mark feed as read',
    'Edit feed',
    'Move feed up',
    'Move feed down',
    'Move category up',
    'Move category down',
  ]) {
    assert.ok(!titles.includes(title), `the inline "${title}" button must be removed`);
  }
});

test('FeedTree emits reorder from the feed context menu', async () => {
  const reorders = [];
  const { items } = mountFeedTree({
    feeds: [{ id: 7, title: 'Alpha Feed', unread: 3, cat_id: null }],
    categories: [],
    labels: [],
    onReorder: (kind, id, delta) => { reorders.push([kind, id, delta]); },
  });

  await nextTick();

  const up = items.find((item) => item.text === 'Move up');
  const down = items.find((item) => item.text === 'Move down');
  assert.ok(up, 'expected a move-up context-menu entry');
  assert.ok(down, 'expected a move-down context-menu entry');

  up.onClick();
  down.onClick();

  assert.deepEqual(reorders, [['feed', 7, -1], ['feed', 7, 1]]);
});

test('FeedTree emits category edit and reorder from the category context menu', async () => {
  const actions = [];
  const reorders = [];
  const { items } = mountFeedTree({
    feeds: [],
    categories: [{ id: 3, title: 'News', unread: 0, parent_id: null }],
    labels: [],
    onCategoryAction: (action, id) => { actions.push([action, id]); },
    onReorder: (kind, id, delta) => { reorders.push([kind, id, delta]); },
  });

  await nextTick();

  const edit = items.find((item) => item.text === 'Edit category');
  assert.ok(edit, 'expected an Edit category context-menu entry');
  edit.onClick();

  const up = items.find((item) => item.text === 'Move up');
  assert.ok(up, 'expected a move-up context-menu entry');
  up.onClick();

  assert.deepEqual(actions, [['edit', 3]]);
  assert.deepEqual(reorders, [['category', 3, -1]]);
});

test('FeedTree moves the highlight from a special feed to the active category', async () => {
  const { items, setProps } = mountFeedTree({
    feeds: [],
    categories: [{ id: 3, title: 'News', unread: 1, parent_id: null }],
    labels: [],
    activeFeedId: -1,
    activeIsCat: false,
  });

  await nextTick();

  assert.equal(
    items.findLast((item) => item.title === 'Starred articles').active,
    true,
    'the special feed must start highlighted',
  );
  assert.equal(items.findLast((item) => item.title === 'News').active, false);

  setProps({ activeFeedId: 3, activeIsCat: true });
  await nextTick();

  assert.equal(
    items.findLast((item) => item.title === 'Starred articles').active,
    false,
    'a previously selected special feed must not stay highlighted',
  );
  assert.equal(
    items.findLast((item) => item.title === 'News').active,
    true,
    'the selected category must be highlighted',
  );
});

test('FeedTree highlights the active feed', async () => {
  const { items } = mountFeedTree({
    feeds: [
      { id: 7, title: 'Alpha Feed', unread: 3, cat_id: null },
      { id: 8, title: 'Beta Feed', unread: 1, cat_id: null },
    ],
    categories: [],
    labels: [],
    activeFeedId: 8,
  });

  await nextTick();

  assert.equal(items.find((item) => item.title === 'Alpha Feed').active, false);
  assert.equal(items.find((item) => item.title === 'Beta Feed').active, true);
});

test('FeedTree hides read feeds when hideRead is set', async () => {
  const { items } = mountFeedTree({
    feeds: [
      { id: 7, title: 'Unread Feed', unread: 2, cat_id: null },
      { id: 8, title: 'Read Feed', unread: 0, cat_id: null },
    ],
    categories: [],
    labels: [],
    hideRead: true,
  });

  await nextTick();

  const titles = items.map((i) => i.title);
  assert.ok(titles.includes('Unread Feed'), `expected the unread feed, saw: ${titles}`);
  assert.ok(!titles.includes('Read Feed'), `read feed should be hidden, saw: ${titles}`);
});

test('FeedTree keeps the active feed visible while hiding read feeds', async () => {
  const { items } = mountFeedTree({
    feeds: [
      { id: 7, title: 'Unread Feed', unread: 2, cat_id: null },
      { id: 8, title: 'Read Feed', unread: 0, cat_id: null },
    ],
    categories: [],
    labels: [],
    hideRead: true,
    activeFeedId: 8,
  });

  await nextTick();

  const titles = items.map((i) => i.title);
  assert.ok(titles.includes('Read Feed'), `active read feed must stay visible, saw: ${titles}`);
});

test('FeedTree renders each feed icon from the public.php endpoint', async () => {
  const { elements } = mountFeedTree({
    feeds: [{ id: 7, title: 'Alpha Feed', unread: 1, cat_id: null }],
    categories: [],
    labels: [],
    iconsUrl: '/public.php',
  });

  await nextTick();

  const icon = elements.find((e) => e.tag === 'img' && String(e.props.src ?? '').includes('feed_icon'));
  assert.ok(icon, `expected a feed icon img, saw: ${JSON.stringify(elements.map((e) => [e.tag, e.props.src]))}`);
  assert.equal(icon.props.src, '/public.php?op=feed_icon&id=7');
});

test('FeedTree uses the icon URL returned by the backend', async () => {
  const backendIcon = 'https://example.test/tt-rss/public.php?op=feed_icon&id=7';
  const { elements } = mountFeedTree({
    feeds: [{ id: 7, title: 'Alpha Feed', unread: 1, cat_id: null, has_icon: true, icon: backendIcon }],
    categories: [],
    labels: [],
    iconsUrl: 'https://wrong.example/public.php',
  });

  await nextTick();

  const icon = elements.find((e) => e.tag === 'img' && String(e.props.src ?? '').includes('feed_icon'));
  assert.ok(icon, `expected a feed icon img, saw: ${JSON.stringify(elements.map((e) => [e.tag, e.props.src]))}`);
  assert.equal(icon.props.src, backendIcon);
});

test('FeedTree selects a label through its synthetic negative feed id', async () => {
  const selected = [];
  const { items } = mountFeedTree({
    feeds: [],
    categories: [],
    labels: [{ id: 2, caption: 'Work' }],
    onSelect: (id, isCat) => { selected.push([id, isCat]); },
  });

  await nextTick();

  const labelItem = items.find((i) => i.title === 'Work');
  assert.ok(labelItem, `expected a label item, saw: ${JSON.stringify(items.map(i => i.title))}`);
  labelItem.onClick();

  // Feeds::view treats ids below LABEL_BASE_INDEX (-1024) as labels, and
  // Labels::label_to_feed_id() is LABEL_BASE_INDEX - 1 - labelId.
  assert.deepEqual(selected, [[-1024 - 1 - 2, false]]);
});

test('FeedTree hides read categories when hideRead is set', async () => {
  const { items } = mountFeedTree({
    feeds: [
      { id: 7, title: 'Unread Feed', unread: 2, cat_id: 4 },
      { id: 8, title: 'Read Feed', unread: 0, cat_id: 3 },
    ],
    categories: [
      { id: 3, title: 'Read Category', unread: 0, parent_id: null },
      { id: 4, title: 'Unread Category', unread: 2, parent_id: null },
    ],
    labels: [],
    hideRead: true,
  });

  await nextTick();

  const titles = items.map((i) => i.title);
  assert.ok(titles.includes('Unread Category'), `expected the unread category, saw: ${titles}`);
  assert.ok(!titles.includes('Read Category'), `read category should be hidden, saw: ${titles}`);
});

test('FeedTree keeps a read category visible when it contains the active feed', async () => {
  const { items } = mountFeedTree({
    feeds: [{ id: 9, title: 'Active Feed', unread: 0, cat_id: 3 }],
    categories: [{ id: 3, title: 'Read Category', unread: 0, parent_id: null }],
    labels: [],
    hideRead: true,
    activeFeedId: 9,
  });

  await nextTick();

  const titles = items.map((i) => i.title);
  assert.ok(titles.includes('Read Category'), `active feed's category must stay visible, saw: ${titles}`);
});

test('FeedTree keeps the selected read category visible', async () => {
  const { items } = mountFeedTree({
    feeds: [{ id: 9, title: 'Read Feed', unread: 0, cat_id: 3 }],
    categories: [{ id: 3, title: 'Read Category', unread: 0, parent_id: null }],
    labels: [],
    hideRead: true,
    activeFeedId: 3,
    activeIsCat: true,
  });

  await nextTick();

  const titles = items.map((i) => i.title);
  assert.ok(titles.includes('Read Category'), `selected read category must stay visible, saw: ${titles}`);
});

test('selecting a category does not keep a read category with an overlapping feed id visible', async () => {
  const { items } = mountFeedTree({
    feeds: [{ id: 3, title: 'Read Feed', unread: 0, cat_id: 4 }],
    categories: [
      { id: 3, title: 'Selected Category', unread: 0, parent_id: null },
      { id: 4, title: 'Other Read Category', unread: 0, parent_id: null },
    ],
    labels: [],
    hideRead: true,
    activeFeedId: 3,
    activeIsCat: true,
  });

  await nextTick();

  const titles = items.map((i) => i.title);
  assert.ok(titles.includes('Selected Category'), `selected category must stay visible, saw: ${titles}`);
  assert.ok(
    !titles.includes('Other Read Category'),
    `an overlapping feed id must not keep an unrelated read category visible, saw: ${titles}`,
  );
});

test('FeedTree keeps a nested category and its ancestors for the active feed', async () => {
  const { items } = mountFeedTree({
    feeds: [{ id: 9, title: 'Active Feed', unread: 0, cat_id: 2 }],
    categories: [
      { id: 1, title: 'Parent Category', unread: 0, parent_id: null },
      { id: 2, title: 'Child Category', unread: 0, parent_id: 1 },
    ],
    labels: [],
    hideRead: true,
    activeFeedId: 9,
  });

  await nextTick();

  const titles = items.map((i) => i.title);
  assert.ok(titles.includes('Child Category'), `active feed's category must stay visible, saw: ${titles}`);
  assert.ok(titles.includes('Parent Category'), `nested category's ancestor must stay visible, saw: ${titles}`);
});

test('FeedTree keeps ancestors of the selected nested category visible', async () => {
  const { items } = mountFeedTree({
    feeds: [],
    categories: [
      { id: 1, title: 'Parent Category', unread: 0, parent_id: null },
      { id: 2, title: 'Child Category', unread: 0, parent_id: 1 },
    ],
    labels: [],
    hideRead: true,
    activeFeedId: 2,
    activeIsCat: true,
  });

  await nextTick();

  const titles = items.map((i) => i.title);
  assert.ok(titles.includes('Child Category'), `selected category must stay visible, saw: ${titles}`);
  assert.ok(titles.includes('Parent Category'), `selected category's ancestor must stay visible, saw: ${titles}`);
});

test('FeedTree hides a nested read category and its parent', async () => {
  const { items } = mountFeedTree({
    feeds: [{ id: 9, title: 'Read Feed', unread: 0, cat_id: 2 }],
    categories: [
      { id: 1, title: 'Parent Category', unread: 0, parent_id: null },
      { id: 2, title: 'Child Category', unread: 0, parent_id: 1 },
    ],
    labels: [],
    hideRead: true,
  });

  await nextTick();

  const titles = items.map((i) => i.title);
  assert.ok(!titles.includes('Child Category'), `read child category should be hidden, saw: ${titles}`);
  assert.ok(!titles.includes('Parent Category'), `read parent category should be hidden, saw: ${titles}`);
});

test('FeedTree emits select-saved-search and marks the active saved search', async () => {
  const selected = [];
  const { items } = mountFeedTree({
    feeds: [],
    categories: [],
    labels: [],
    savedSearches: [
      { id: 's1', name: 'CSS grid', query: 'css grid', feedId: null, isCat: false },
    ],
    activeSavedSearchId: 's1',
    onSelectSavedSearch: (search) => { selected.push(search); },
  });

  await nextTick();

  const savedItem = items.find((i) => i.title === 'CSS grid');
  assert.ok(savedItem, `expected a saved search row, saw: ${JSON.stringify(items.map(i => i.title))}`);
  assert.equal(typeof savedItem.onClick, 'function');
  assert.equal(savedItem.active, true, 'the active saved search must be highlighted');

  savedItem.onClick();

  assert.equal(selected.length, 1);
  assert.equal(selected[0].id, 's1');
});

test('FeedTree emits browse-new-feed from the Special group action', async () => {
  const browsed = [];
  const { items } = mountFeedTree({
    feeds: [],
    categories: [],
    labels: [],
    onBrowseNewFeed: () => { browsed.push(true); },
  });

  await nextTick();

  const browseItem = items.find((i) => i.title === 'Browse new feed');
  assert.ok(
    browseItem,
    `expected a Browse new feed item, saw: ${JSON.stringify(items.map(i => i.title))}`
  );
  assert.equal(typeof browseItem.onClick, 'function', 'browse item must have a click handler');

  browseItem.onClick();

  assert.deepEqual(browsed, [true]);
});
