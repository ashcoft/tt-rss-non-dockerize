/**
 * Keyboard dispatch against the backend's hotkey map.
 *
 * `src/vue/composables/useKeyboard.ts` is the shipping code; `vue`, `document`
 * and `HTMLElement` are replaced with the stand-ins below so the handler can be
 * driven with synthetic key events.
 */

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const handler = { current: null };

const vueStub = {
  onMounted: (fn) => fn(),
  // The composable unmounts in the same tick here; only mount has to act.
  onUnmounted: () => {},
};

const { useKeyboard } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/composables/useKeyboard.ts', import.meta.url)),
  (id) => {
    if (id === 'vue') return vueStub;
    throw new Error(`Unexpected module: ${id}`);
  }
);

class FakeElement {
  constructor({ tagName = 'DIV', closest = () => null } = {}) {
    this.tagName = tagName;
    this.isContentEditable = false;
    this.closest = closest;
  }
}

/** Backend map shape: `|mnemonic` stripped, mode prefixes kept. */
const MAP = {
  n: 'next_article_noscroll',
  p: 'prev_article_noscroll',
  '{3}(38)': 'prev_article_or_scroll',
  '{3}(40)': 'next_article_or_scroll',
  '^(40)': 'next_article_noscroll',
  '* (40)': 'article_scroll_down',
  'f r': 'feed_refresh',
};

function keyEvent(key, { target = null, shiftKey = false, ctrlKey = false } = {}) {
  const event = {
    key,
    target,
    shiftKey,
    ctrlKey,
    altKey: false,
    metaKey: false,
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
  };
  return event;
}

/** Install the composable and return the actions it dispatched. */
function press(map, { combined = false } = {}, events) {
  const actions = [];
  globalThis.HTMLElement = FakeElement;
  globalThis.document = {
    addEventListener: (type, fn) => {
      if (type === 'keydown') handler.current = fn;
    },
    removeEventListener: () => {
      handler.current = null;
    },
  };

  useKeyboard({
    onAction: (action) => actions.push(action),
    prefixes: ['a', 'c', 'f', 'g'],
    map,
    isCombined: () => combined,
  });

  for (const event of events) {
    handler.current(event);
  }

  return { actions, events };
}

beforeEach(() => {
  handler.current = null;
});

test('the arrow keys open the next article in three-panel mode', () => {
  const down = keyEvent('ArrowDown');
  const { actions } = press(MAP, {}, [down]);

  assert.deepEqual(actions, ['next_article_or_scroll']);
  assert.equal(down.prevented, true, 'the browser scroll must be suppressed');
});

test('the arrow keys still reach the map in combined mode', () => {
  const down = keyEvent('ArrowDown');
  const { actions } = press(MAP, { combined: true }, [down]);

  assert.deepEqual(actions, ['next_article_or_scroll']);
});

test('a combined-mode entry wins over the three-panel spelling', () => {
  const { actions } = press(
    { ...MAP, '{C}(40)': 'next_article_noscroll' },
    { combined: true },
    [keyEvent('ArrowDown')]
  );

  assert.deepEqual(actions, ['next_article_noscroll']);
});

test('combined-only entries stay out of three-panel mode', () => {
  const down = keyEvent('ArrowDown');
  const { actions } = press({ ...MAP, '{C}(40)': 'next_article_noscroll' }, {}, [down]);

  assert.deepEqual(actions, ['next_article_or_scroll']);
});

test('modal keys resolve the same way in both modes', () => {
  const { actions } = press(MAP, { combined: true }, [keyEvent('ArrowDown', { ctrlKey: true })]);

  assert.deepEqual(actions, ['next_article_noscroll']);
});

test('prefix sequences still fire', () => {
  const { actions } = press(MAP, {}, [keyEvent('f'), keyEvent('r')]);

  assert.deepEqual(actions, ['feed_refresh']);
});

test('an arrow key inside the reading pane scrolls instead of navigating', () => {
  const inPane = new FakeElement({
    closest: (selector) => (selector === '.article-panel' ? {} : null),
  });
  const down = keyEvent('ArrowDown', { target: inPane });
  const { actions } = press(MAP, {}, [down]);

  assert.deepEqual(actions, []);
  assert.equal(down.prevented, false);
});
