/**
 * Regression test for the headline menu's "Copy link".
 *
 * A right-click on a headline (or a long press, which dispatches the same
 * event) has to offer the article's own URL: it is the thing a reader wants to
 * paste elsewhere, while the address bar holds the tt-rss URL. The clipboard
 * API only exists in a secure context, so a self-hosted instance on plain http
 * falls back to the selection-based copy.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const CLIPBOARD = fileURLToPath(new URL('../../src/vue/utils/clipboard.ts', import.meta.url));
const LIST = fileURLToPath(
  new URL('../../src/vue/components/HeadlinesList.vue', import.meta.url)
);

/**
 * Run `body` with the given globals in place and a freshly loaded `copyText`.
 * Node defines its own read-only `navigator`, so the stubs go in through
 * defineProperty, and they have to stay installed for the whole call.
 */
async function withClipboard(globals, body) {
  const saved = new Map();
  for (const [key, value] of Object.entries(globals)) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }

  try {
    const { copyText } = loadTsModule(CLIPBOARD, () => {
      throw new Error('clipboard must not import anything');
    });
    return await body(copyText);
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

test('an empty link is not sent to the clipboard', async () => {
  const written = [];
  await withClipboard(
    { navigator: { clipboard: { writeText: (text) => written.push(text) } } },
    async (copyText) => {
      assert.equal(await copyText(''), false);
    }
  );
  assert.deepEqual(written, []);
});

test('the clipboard API is used when it is available', async () => {
  const written = [];
  await withClipboard(
    { navigator: { clipboard: { writeText: async (text) => written.push(text) } } },
    async (copyText) => {
      assert.equal(await copyText('https://example.com/a'), true);
    }
  );
  assert.deepEqual(written, ['https://example.com/a']);
});

test('a refused clipboard falls back to the selection copy', async () => {
  const selected = [];
  const removed = [];
  const holder = {
    value: '',
    style: {},
    setAttribute: () => {},
    select: () => selected.push(true),
    remove: () => removed.push(true),
  };

  await withClipboard(
    {
      navigator: {
        clipboard: {
          writeText: async () => {
            throw new Error('denied');
          },
        },
      },
      document: {
        createElement: () => holder,
        body: { append: () => {} },
        execCommand: (name) => name === 'copy',
      },
    },
    async (copyText) => {
      assert.equal(await copyText('https://example.com/b'), true);
    }
  );

  assert.equal(holder.value, 'https://example.com/b', 'the fallback copies the same text');
  assert.equal(selected.length, 1, 'the fallback selects the text before copying');
  assert.equal(removed.length, 1, 'the fallback element does not stay in the DOM');
});

test('an insecure context without execCommand reports failure', async () => {
  await withClipboard({ navigator: {} }, async (copyText) => {
    assert.equal(await copyText('https://example.com/c'), false);
  });
});

test('the headline menu offers Copy link for the article URL', () => {
  const source = readFileSync(LIST, 'utf8');
  assert.match(source, /<v-list-item @click="copyArticleLink\(headline\)">Copy link<\/v-list-item>/);
  assert.match(source, /await copyText\(headline\.link\)/, 'the article link is what gets copied');
  assert.match(source, /Link copied to the clipboard/, 'the reader gets feedback');
});
