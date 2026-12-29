import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { feedSwitchClass, feedSwitchDirectionForAction } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/feedSwitch.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

test('advancing to the next feed enters from below', () => {
  assert.equal(feedSwitchClass(1), 'feed-switch-next');
});

test('going back to the previous feed enters from above', () => {
  assert.equal(feedSwitchClass(-1), 'feed-switch-prev');
});

test('a reload inside the current feed is not a feed switch', () => {
  assert.equal(feedSwitchClass(0), '');
});

test('next and next_unread both advance forward', () => {
  assert.equal(feedSwitchDirectionForAction('next_feed'), 1);
  assert.equal(feedSwitchDirectionForAction('next_unread_feed'), 1);
});

test('prev and prev_unread both go back', () => {
  assert.equal(feedSwitchDirectionForAction('prev_feed'), -1);
  assert.equal(feedSwitchDirectionForAction('prev_unread_feed'), -1);
});

test('reading shortcuts and paging stay in the current feed', () => {
  for (const action of [
    'next_article',
    'prev_article',
    'next_article_or_scroll',
    'prev_article_or_scroll',
    'open_article',
  ]) {
    assert.equal(feedSwitchDirectionForAction(action), 0, action);
  }
});
