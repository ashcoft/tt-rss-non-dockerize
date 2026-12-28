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
  k: 'prev_feed',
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

/**
 * Install the composable and drive it with `events`. `map` is passed straight
 * through, so a getter can stand for a table that arrives later.
 */
function press(map, { combined = false, enabled = () => true } = {}, events) {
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
    enabled,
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

test('an arrow key inside the reading pane still steps through articles', () => {
  // The pane is focused on phones, where natively scrolling it would strand
  // the reader on the first article.
  const inPane = new FakeElement({
    closest: (selector) => (selector === '.article-panel' ? {} : null),
  });
  const { actions } = press(MAP, {}, [keyEvent('ArrowDown', { target: inPane })]);

  assert.deepEqual(actions, ['next_article_or_scroll']);
});

test('Escape inside a dialog ends the shortcut in progress', () => {
  // The dialog keeps the Escape, but the reader must not still hold `g` and
  // complete `g f` when the reader comes back.
  const inDialog = new FakeElement({
    closest: (selector) => (selector.includes('.v-dialog') ? {} : null),
  });
  const { actions } = press(MAP, {}, [
    keyEvent('f'),
    keyEvent('Escape', { target: inDialog }),
    keyEvent('r'),
  ]);

  // `r` on its own, not the `f r` refresh the leftover prefix would complete.
  assert.deepEqual(actions, ['select_article_cursor']);
});

test('a focused dialog keeps the reader shortcuts away', () => {
  // The reader stays mounted behind a dialog, and opening an article would
  // mark a row read that nobody looked at.
  const inDialog = new FakeElement({
    closest: (selector) =>
      selector.includes('.v-dialog') || selector.includes('[role="dialog"]') ? {} : null,
  });
  const down = keyEvent('ArrowDown', { target: inDialog });
  const { actions } = press(MAP, {}, [down]);

  assert.deepEqual(actions, []);
  assert.equal(down.prevented, false);
});

test('Enter keeps opening the article when the backend map omits it', () => {
  // Only the Google Reader Keys plugin binds Enter; the stock map does not.
  const enter = keyEvent('Enter');
  const { actions } = press(MAP, {}, [enter]);

  assert.deepEqual(actions, ['open_article']);
  assert.equal(enter.prevented, true);
});

test('nothing is dispatched while the login form is on screen', () => {
  const down = keyEvent('ArrowDown');
  const { actions } = press(MAP, { enabled: () => false }, [down]);

  assert.deepEqual(actions, []);
  assert.equal(down.prevented, false);
});

test('a plugin override beats the stock mode binding for the same key', () => {
  // googlereaderkeys adds the bare `(40)` and keeps the stock `{3}(40)`.
  const withPlugin = { ...MAP, '(40)': 'article_scroll_down' };
  const down = keyEvent('ArrowDown');
  const { actions } = press(withPlugin, {}, [down]);

  assert.deepEqual(actions, ['article_scroll_down']);
});

test('the map is read per key event, not when the composable is installed', () => {
  let table = {};
  const next = keyEvent('k');
  const { actions } = press(() => table, {}, [next]);

  // Before the backend answers, the legacy fallback moves to the next feed.
  assert.deepEqual(actions, ['next_feed']);

  table = MAP;
  handler.current(keyEvent('k'));

  assert.deepEqual(actions, ['next_feed', 'prev_feed']);
});
