/**
 * Regression tests for the legacy backend adapter.
 *
 * These exercise the real adapter code (`src/vue/api/legacy.ts` and
 * `legacyEndpoints.ts`) against captured `backend.php` payloads. `fetch` is
 * stubbed because there is no browser or PHP backend inside the Node test
 * runner; everything else is the shipping implementation.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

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
    default:
      throw new Error(`Refusing to require unexpected module: ${id}`);
  }
}
const SRC_VUE = fileURLToPath(new URL('../../src/vue/', import.meta.url));

/** Load a TypeScript module as CommonJS, resolving relative `.ts` imports. */
function loadTsModule(specifier, cache = new Map()) {
  // Bare specifiers are resolved against src/vue; absolute paths are used as-is.
  const base = specifier.startsWith('/') ? `file://${specifier}` : new URL(specifier, `file://${SRC_VUE}`).href;
  const resolved = base.endsWith('.ts') ? fileURLToPath(base) : fileURLToPath(`${base}.ts`);
  if (cache.has(resolved)) return cache.get(resolved);

  const source = readFileSync(resolved, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });

  const module = { exports: {} };
  cache.set(resolved, module.exports);

  const localRequire = (id) => {
    if (id.startsWith('.')) {
      const target = fileURLToPath(new URL(id, new URL(`file://${resolved}`)));
      return loadTsModule(target, cache);
    }
    return requireModule(id);
  };

  // Executes the compiled local module, not remote or user-supplied code.
  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return module.exports;
}

const MODULE_CACHE = new Map();
const { LegacyBackend, LegacyApiError, LegacyProtocolError, fetchCsrfToken } = loadTsModule(
  'api/legacy.ts',
  MODULE_CACHE
);
const endpoints = loadTsModule('api/legacyEndpoints.ts', MODULE_CACHE);

/**
 * Minimal DOM surface the adapter touches. Pass `csrf: null` to simulate a
 * shell whose `__csrf_token` global is absent.
 */
function installGlobals({ csrf = 'session-token' } = {}) {
  globalThis.window = {
    __csrf_token: csrf === null ? undefined : csrf,
    location: { href: 'http://localhost/index.php' },
  };
  globalThis.document = { createElement: () => ({ sandbox: true }) };
}

/** Record every request and answer with the queued payloads. */
function stubFetch(responses) {
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method, body: options.body ?? '', signal: options.signal });
    const next = responses.shift();
    if (next === undefined) throw new Error(`Unexpected fetch to ${url}`);
    return {
      ok: next.ok ?? true,
      status: next.status ?? 200,
      text: async () => next.text,
    };
  };
  return calls;
}

test('backend call posts the CSRF token in the body, never the query string', async () => {
  installGlobals({ csrf: 'real-token' });
  const calls = stubFetch([{ text: JSON.stringify({ counters: [] }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('real-token');

  await backend.call('RPC', 'getAllCounters');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.ok(calls[0].body.includes('csrf_token=real-token'));
  assert.equal(calls[0].url, '/backend.php');
});

test('every request carries a deadline', async () => {
  installGlobals({ csrf: 'real-token' });
  const calls = stubFetch([{ text: JSON.stringify({ counters: [] }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('real-token');

  await backend.call('RPC', 'getAllCounters');

  assert.ok(calls[0].signal, 'the request is abortable');
});

test('a body that never arrives fails inside the transport', async () => {
  installGlobals({ csrf: 'real-token' });
  // fetch() resolves once the headers are in; the body can still stall, and the
  // deadline has to cover it.
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => {
      throw new DOMException('The operation was aborted.', 'AbortError');
    },
  });
  const backend = new LegacyBackend();
  backend.setCsrfToken('real-token');

  await assert.rejects(
    () => backend.call('RPC', 'getAllCounters'),
    (error) => error instanceof LegacyProtocolError && /no answer within 60s/.test(error.message)
  );
});

test('a browser without AbortSignal.timeout still reaches the backend', async () => {
  installGlobals({ csrf: 'real-token' });
  const saved = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout');
  delete AbortSignal.timeout;

  try {
    stubFetch([{ text: JSON.stringify({ counters: [] }) }]);
    const backend = new LegacyBackend();
    backend.setCsrfToken('real-token');

    const response = await backend.call('RPC', 'getAllCounters');

    assert.deepEqual(response.body, { counters: [] });
  } finally {
    if (saved) Object.defineProperty(AbortSignal, 'timeout', saved);
  }
});

test('the literal "auto" placeholder is never sent as a CSRF token', async () => {
  installGlobals({ csrf: 'auto' });
  stubFetch([{ text: '<html>login form</html>' }]);
  const backend = new LegacyBackend();

  await assert.rejects(() => backend.call('RPC', 'getAllCounters'), LegacyProtocolError);
});

test('fetchCsrfToken rejects a shell without a session token', async () => {
  installGlobals({ csrf: null });
  stubFetch([{ text: '<html><body>login</body></html>' }]);

  await assert.rejects(() => fetchCsrfToken(), LegacyProtocolError);
});

test('fetchCsrfToken parses the token embedded by index.php', async () => {
  installGlobals({ csrf: null });
  stubFetch([{ text: 'const __csrf_token = "abc123";\nconst x = 1;' }]);

  assert.equal(await fetchCsrfToken(), 'abc123');
});

test('fetchCsrfToken reads the token from a realistic shell document', async () => {
  installGlobals({ csrf: null });
  // The token declaration sits among other scripts; the parser must find the
  // quoted value rather than assume it is the first quoted string on the page.
  const html = [
    '<!DOCTYPE html><html><head>',
    '<meta name="viewport" content="initial-scale=1,width=device-width" />',
    '<script type="text/javascript">',
    '  const __csrf_token = "deadbeef";',
    '  const __default_light_theme = "themes/light.css";',
    '</script></head><body></body></html>',
  ].join('\n');
  stubFetch([{ text: html }]);

  assert.equal(await fetchCsrfToken(), 'deadbeef');
});

test('fetchCsrfToken returns empty when the declaration is absent', async () => {
  installGlobals({ csrf: null });
  stubFetch([{ text: '<html><body>no token here</body></html>' }]);

  await assert.rejects(() => fetchCsrfToken(), LegacyProtocolError);
});

test('a structured error body becomes a LegacyApiError', async () => {
  installGlobals({ csrf: null });
  const unauthorized = JSON.stringify({ error: { code: 'E_UNAUTHORIZED', params: [] } });
  const shell = '<script>const __csrf_token = "deadbeef";</script>';
  stubFetch([
    { text: unauthorized },
    { text: shell },
    { text: unauthorized },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await assert.rejects(
    () => backend.call('RPC', 'getAllCounters'),
    (error) => error instanceof LegacyApiError && error.code === 'E_UNAUTHORIZED'
  );
});

test('getFeedTree flattens nested items and merges authoritative counters', async () => {
  installGlobals();
  // Pref_Feeds/getfeedtree reports unread:-1 everywhere; the real counts come
  // from RPC/getAllCounters.
  const tree = {
    identifier: 'id',
    label: 'name',
    items: [
      {
        id: 'CAT:-1',
        name: 'Special',
        type: 'category',
        bare_id: -1,
        items: [{ id: 'FEED:-4', name: 'All articles', type: 'feed', bare_id: -4, unread: -1 }],
      },
      {
        id: 'CAT:1',
        name: 'News',
        type: 'category',
        bare_id: 1,
        items: [
          {
            id: 'FEED:7', name: 'Example Feed', type: 'feed', bare_id: 7, unread: -1,
            feed_url: 'https://example.com/feed.xml', site_url: 'https://example.com',
          },
        ],
      },
      {
        id: 'CAT:0',
        name: 'Uncategorized',
        type: 'category',
        bare_id: 0,
        items: [{
          id: 'FEED:9', name: 'Loose Feed', type: 'feed', bare_id: 9, unread: -1,
          feed_url: 'https://loose.example/rss', site_url: 'https://loose.example',
        }],
      },
    ],
  };
  const counters = {
    counters: [
      { id: 'global-unread', counter: 5 },
      { id: 7, title: 'Example Feed', counter: 3 },
      { id: 9, title: 'Loose Feed', counter: 2 },
      { id: 1, kind: 'cat', counter: 3 },
      { id: 0, kind: 'cat', counter: 2 },
    ],
    seq: 0,
  };
  const calls = stubFetch([
    { text: JSON.stringify(tree) },
    { text: JSON.stringify(counters) },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const { feeds, categories } = await endpoints.getFeedTree(backend);

  const treeCall = calls.find((call) => call.body.includes('method=getfeedtree'));
  assert.ok(treeCall, 'expected a getfeedtree request');
  assert.equal(
    new URLSearchParams(treeCall.body).get('force_show_empty'),
    '1',
    'empty categories must be requested so a new category is visible'
  );

  assert.deepEqual(
    feeds.map((f) => [f.id, f.title, f.unread, f.cat_id, f.feed_url, f.site_url]),
    [
      [7, 'Example Feed', 3, 1, 'https://example.com/feed.xml', 'https://example.com'],
      [9, 'Loose Feed', 2, null, 'https://loose.example/rss', 'https://loose.example'],
    ]
  );
  assert.deepEqual(
    categories.map((c) => [c.id, c.title, c.unread]),
    [[1, 'News', 3]]
  );
});

test('getFeedTree keeps feeds that appear at the root when categories are off', async () => {
  installGlobals();
  // With ENABLE_FEED_CATS off, getfeedtree returns feeds directly under the
  // root instead of nesting them in category nodes; those feeds must survive.
  const tree = {
    items: [
      {
        id: 'FEED:7', name: 'Root Feed', type: 'feed', bare_id: 7, unread: -1,
        feed_url: 'https://root.example/rss', site_url: 'https://root.example',
      },
      { id: 'FEED:8', name: 'Other Feed', type: 'feed', bare_id: 8, unread: -1 },
    ],
  };
  stubFetch([{ text: JSON.stringify(tree) }, { text: JSON.stringify({ counters: [] }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const { feeds, categories } = await endpoints.getFeedTree(backend);

  assert.deepEqual(
    feeds.map((f) => [f.id, f.title, f.cat_id, f.feed_url, f.site_url]),
    [
      [7, 'Root Feed', null, 'https://root.example/rss', 'https://root.example'],
      [8, 'Other Feed', null, '', ''],
    ]
  );
  assert.deepEqual(categories, []);
});

test('getFeedTree treats a type-less nested feed node as a feed', async () => {
  installGlobals();
  // Verified against the live backend: feeds nested inside a user category are
  // built by get_category_items() and carry no `type` field at all, unlike the
  // Special/Labels feeds. Classifying on `type` alone turned them into
  // categories and lost the feed.
  const tree = {
    items: [
      {
        id: 'CAT:2',
        name: 'Child Cat',
        type: 'category',
        bare_id: 2,
        items: [
          { id: 'FEED:1', bare_id: 1, name: 'Alpha Renamed', unread: -1 },
        ],
      },
    ],
  };
  stubFetch([{ text: JSON.stringify(tree) }, { text: JSON.stringify({ counters: [] }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const { feeds, categories } = await endpoints.getFeedTree(backend);

  assert.deepEqual(feeds.map((f) => [f.id, f.title, f.cat_id]), [[1, 'Alpha Renamed', 2]]);
  assert.deepEqual(categories.map((c) => [c.id, c.title]), [[2, 'Child Cat']]);
});

test('getFeedTree walks nested sub-categories', async () => {
  installGlobals();
  const tree = {
    items: [
      {
        id: 'CAT:1',
        name: 'Parent',
        type: 'category',
        bare_id: 1,
        items: [
          {
            id: 'CAT:2',
            name: 'Child',
            type: 'category',
            bare_id: 2,
            parent_id: 1,
            items: [{ id: 'FEED:9', name: 'Deep Feed', type: 'feed', bare_id: 9 }],
          },
        ],
      },
    ],
  };
  stubFetch([{ text: JSON.stringify(tree) }, { text: JSON.stringify({ counters: [] }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const { feeds, categories } = await endpoints.getFeedTree(backend);

  assert.deepEqual(feeds.map((f) => [f.id, f.cat_id]), [[9, 2]]);
  assert.deepEqual(categories.map((c) => [c.id, c.title, c.parent_id]), [
    [1, 'Parent', null],
    [2, 'Child', 1],
  ]);
});

test('getFeedTree does not duplicate the Special or Labels categories', async () => {
  installGlobals();
  const tree = {
    items: [
      {
        id: 'CAT:-1',
        name: 'Special',
        bare_id: -1,
        items: [{
          id: 'FEED:-1',
          name: 'Starred',
          type: 'feed',
          bare_id: -1,
          bg_color: 'rgba(1, 2, 3, 0.3)',
        }],
      },
      {
        id: 'CAT:-2',
        name: 'Labels',
        bare_id: -2,
        items: [{ id: 'FEED:-1026', name: 'MyLabel', type: 'feed', bare_id: -1026 }],
      },
    ],
  };
  stubFetch([{ text: JSON.stringify(tree) }, { text: JSON.stringify({ counters: [] }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const { feeds, categories, specialMeta } = await endpoints.getFeedTree(backend);

  assert.deepEqual(feeds, []);
  assert.deepEqual(categories, []);
  assert.deepEqual(specialMeta, {
    '-1': { name: 'Starred', bg_color: 'rgba(1, 2, 3, 0.3)' },
  });
});

test('getFeedTree captures special metadata when categories are disabled', async () => {
  installGlobals();
  const tree = {
    items: [
      {
        id: 'FEED:-3',
        name: 'Fresh articles',
        type: 'feed',
        bare_id: -3,
        bg_color: 'rgba(4, 5, 6, 0.3)',
      },
      { id: 'FEED:7', name: 'Regular', type: 'feed', bare_id: 7 },
    ],
  };
  stubFetch([{ text: JSON.stringify(tree) }, { text: JSON.stringify({ counters: [] }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const { specialMeta } = await endpoints.getFeedTree(backend);

  assert.deepEqual(specialMeta, {
    '-3': { name: 'Fresh articles', bg_color: 'rgba(4, 5, 6, 0.3)' },
  });
});

test('getHeadlines maps legacy rows and derives read state from `unread`', async () => {
  installGlobals();
  const payload = {
    headlines: {
      first_id: 42,
      content: [
        {
          id: 42,
          title: 'Test Article',
          link: 'http://example.com/42',
          content: '<p>Hello</p>',
          content_preview: '&mdash; Hello',
          updated: '14:05',
          updated_long: 'Mar 03, 14:05',
          unread: true,
          marked: false,
          published: true,
          feed_id: 7,
          feed_title: 'Example Feed',
          num_comments: 2,
          comments: 'http://example.com/42#comments',
          author: 'A. Writer',
          score: 0,
          note: 'a note',
          tags: ['news'],
          labels: [],
        },
      ],
    },
    'headlines-info': { count: 1 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, 7);

  assert.equal(page.count, 1);
  assert.equal(page.first_id, 42);
  assert.equal(page.message, null);
  const [headline] = page.headlines;
  assert.equal(headline.title, 'Test Article');
  assert.equal(headline.is_read, false, 'unread:true must map to is_read:false');
  assert.equal(headline.is_published, true);
  assert.equal(headline.updated, '14:05', 'localised date string is passed through');
  assert.equal(headline.comments_count, 2);
  assert.deepEqual(headline.tags, ['news']);
  // No enclosures in the payload -> an empty list, never undefined.
  assert.deepEqual(headline.enclosures, []);
});

test('getHeadlines maps enclosure entries', async () => {
  installGlobals();
  const payload = {
    headlines: {
      first_id: 42,
      content: [
        {
          id: 42,
          title: 'Podcast episode',
          unread: false,
          enclosures: {
            formatted: '',
            entries: [
              {
                content_url: 'https://example.com/ep.mp3',
                // the views pick the player with a case-sensitive prefix check
                content_type: 'AUDIO/MPEG',
                title: 'Episode 1',
                duration: '12:34',
                width: 0,
                height: 0,
              },
            ],
            preview_entries: [],
          },
        },
      ],
    },
    'headlines-info': { count: 1 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, 7);

  assert.deepEqual(page.headlines[0].enclosures, [
    {
      content_url: 'https://example.com/ep.mp3',
      content_type: 'audio/mpeg',
      title: 'Episode 1',
      duration: '12:34',
      width: 0,
      height: 0,
      youtube_id: '',
    },
  ]);
});

test('getHeadlines parses plugin article buttons from the HTML', async () => {
  installGlobals();
  const buttons = [
    '<i class="material-icons" onclick="Plugins.Note.edit(7)" style="cursor : pointer" title="Edit article note" data-plugin-name="Note">note</i>',
    '<i class="material-icons icon-share" onclick="Plugins.Share.shareArticle(260)" title="Share by URL" data-plugin-name="Share">link</i>',
  ].join('');
  const payload = {
    headlines: { first_id: 1, content: [{ id: 1, title: 'T', unread: true, buttons }] },
    'headlines-info': { count: 1 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, 7);
  assert.deepEqual(page.headlines[0].pluginButtons, [
    { plugin: 'Note', method: 'edit', icon: 'note', title: 'Edit article note' },
    { plugin: 'Share', method: 'shareArticle', icon: 'link', title: 'Share by URL' },
  ]);
});

test('getHeadlines ignores plugin buttons without a Plugins.* handler', async () => {
  installGlobals();
  const payload = {
    headlines: {
      first_id: 1,
      content: [{ id: 1, title: 'T', unread: true, buttons: '<i class="material-icons">plain</i>' }],
    },
    'headlines-info': { count: 1 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, 7);
  assert.deepEqual(page.headlines[0].pluginButtons, []);
});

test('getHeadlines maps the article image preview', async () => {
  installGlobals();
  const payload = {
    headlines: {
      first_id: 1,
      content: [
        {
          id: 1,
          title: 'With thumbnail',
          unread: true,
          image_preview: 'https://example.com/thumb.jpg',
        },
      ],
    },
    'headlines-info': { count: 1 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, 7);
  assert.equal(page.headlines[0].image_preview, 'https://example.com/thumb.jpg');
});

test('getHeadlines maps the feed background colour', async () => {
  installGlobals();
  const payload = {
    headlines: {
      first_id: 1,
      content: [{ id: 1, title: 'Tinted', unread: true, feed_bg_color: 'rgba(28,215,215,0.3)' }],
    },
    'headlines-info': { count: 1 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, 7);
  assert.equal(page.headlines[0].feed_bg_color, 'rgba(28,215,215,0.3)');
});

test('getHeadlines surfaces the toolbar feed error', async () => {
  installGlobals();
  const payload = {
    headlines: {
      first_id: 0,
      content: [],
      toolbar: { title: 'Broken Feed', error: 'HTTP 404 Not Found', plugin_menu_items: '' },
    },
    'headlines-info': { count: 0 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, 7);
  assert.equal(page.feedError, 'HTTP 404 Not Found');
});

test('getHeadlines reports no feed error when the toolbar error is empty', async () => {
  installGlobals();
  const payload = {
    headlines: { first_id: 0, content: [], toolbar: { title: 'Fine', error: '' } },
    'headlines-info': { count: 0 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, 7);
  assert.equal(page.feedError, null);
});

test('getHeadlines searches via `query`, not `search`', async () => {
  installGlobals();
  const calls = stubFetch([
    { text: JSON.stringify({ headlines: { content: [] }, 'headlines-info': { count: 0 } }) },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.getHeadlines(backend, 7, { search: 'hello world', searchLanguage: 'english' });

  assert.ok(calls[0].body.includes('query=hello+world'));
  assert.ok(!calls[0].body.includes('search='));
});

test('a search without a language resolves the configured default first', async () => {
  installGlobals();
  // Regression: an empty search_language makes PostgreSQL raise
  // "invalid name syntax", which the backend turns into a match-nothing
  // query. The adapter must look the default up instead of sending "".
  const calls = stubFetch([
    { text: JSON.stringify({ show_language: true, all_languages: ['english', 'simple'], default_language: 'simple' }) },
    { text: JSON.stringify({ headlines: { content: [] }, 'headlines-info': { count: 0 } }) },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.getHeadlines(backend, 7, { search: 'widgets' });

  assert.ok(calls[0].body.includes('method=search'), 'should ask Feeds/search for options');
  assert.ok(calls[1].body.includes('search_language=simple'));
});

test('an explicit search language is used as-is without an options lookup', async () => {
  installGlobals();
  const calls = stubFetch([
    { text: JSON.stringify({ headlines: { content: [] }, 'headlines-info': { count: 0 } }) },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.getHeadlines(backend, 7, { search: 'widgets', searchLanguage: 'french' });

  assert.equal(calls.length, 1, 'should not fetch options when a language is given');
  assert.ok(calls[0].body.includes('search_language=french'));
});

test('a non-search request never resolves a search language', async () => {
  installGlobals();
  const calls = stubFetch([
    { text: JSON.stringify({ headlines: { content: [] }, 'headlines-info': { count: 0 } }) },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.getHeadlines(backend, -4);

  assert.equal(calls.length, 1, 'should not fetch search options when not searching');
  // An empty language is only harmful alongside a non-empty query.
  assert.ok(calls[0].body.includes('query='), 'sends an empty query');
  assert.ok(calls[0].body.includes('search_language='));
});

test('getHeadlines forwards the view mode and sort order verbatim', async () => {
  installGlobals();
  // Regression: the toolbar previously sent list/grid/expanded, none of which
  // the backend recognises, and dropped the sort order entirely.
  const calls = stubFetch([
    { text: JSON.stringify({ headlines: { content: [] }, 'headlines-info': { count: 0 } }) },
    { text: JSON.stringify({ headlines: { content: [] }, 'headlines-info': { count: 0 } }) },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.getHeadlines(backend, -4, { viewMode: 'marked' });
  assert.ok(calls[0].body.includes('view_mode=marked'));

  await endpoints.getHeadlines(backend, -4, { viewMode: 'all_articles', orderBy: 'date_reverse' });
  assert.ok(calls[1].body.includes('view_mode=all_articles'));
  assert.ok(calls[1].body.includes('order_by=date_reverse'));
});

test('setArticleTags sends a comma-separated tags_str and returns the saved list', async () => {
  installGlobals();
  const calls = stubFetch([{ text: JSON.stringify({ id: 7, tags: ['one', 'two'] }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const saved = await endpoints.setArticleTags(backend, 7, ['one', 'two']);

  assert.ok(calls[0].body.includes('method=setArticleTags'));
  assert.ok(calls[0].body.includes('tags_str=one%2Ctwo'));
  assert.deepEqual(saved, ['one', 'two']);
});

test('completeTags unwraps the top-level array body', async () => {
  installGlobals();
  stubFetch([{ text: JSON.stringify(['alpha', 'alphabet']) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  assert.deepEqual(await endpoints.completeTags(backend, 'al'), ['alpha', 'alphabet']);
});

test('setArticleScore sends a comma-delimited ids list and the score', async () => {
  installGlobals();
  const calls = stubFetch([{ text: JSON.stringify({ id: [1, 2], score: 300 }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.setArticleScore(backend, [1, 2], 300);

  assert.ok(calls[0].body.includes('method=setScore'));
  assert.ok(calls[0].body.includes('ids=1%2C2'));
  assert.ok(calls[0].body.includes('score=300'));
});

test('getFeedDetails maps the editfeed payload', async () => {
  installGlobals();
  stubFetch([
    {
      text: JSON.stringify({
        feed: {
          id: 4,
          title: 'Alpha',
          feed_url: 'http://example.com/a.xml',
          site_url: 'http://example.com',
          cat_id: null,
          update_interval: 60,
          purge_interval: 30,
          auth_login: 'user',
          auth_pass: 'secret',
        },
      }),
    },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  assert.deepEqual(await endpoints.getFeedDetails(backend, 4), {
    id: 4,
    title: 'Alpha',
    feed_url: 'http://example.com/a.xml',
    site_url: 'http://example.com',
    cat_id: null,
    update_interval: 60,
    purge_interval: 30,
    auth_login: 'user',
    auth_pass: 'secret',
    private: false,
    cache_images: false,
    hide_images: false,
    feed_language: '',
    include_in_digest: false,
    always_display_enclosures: false,
    mark_unread_on_update: false,
    pluginMarkup: '',
  });
});

/** Every field editSave writes, so a partial save must round-trip all of them. */
const FEED_FIXTURE = {
  id: 4,
  title: 'Alpha',
  feed_url: 'http://example.com/a.xml',
  site_url: 'http://example.com',
  cat_id: 2,
  update_interval: 60,
  purge_interval: 30,
  auth_login: 'user',
  auth_pass: 'secret',
  private: true,
  cache_images: true,
  hide_images: true,
  feed_language: 'de',
  include_in_digest: true,
  always_display_enclosures: true,
  mark_unread_on_update: true,
};

test('saveFeed merges over a fresh snapshot so omitted fields are preserved', async () => {
  installGlobals();
  // Regression: editSave writes every field it manages unconditionally, so
  // sending only the changed field cleared feed_url/site_url/auth in the DB.
  const calls = stubFetch([
    { text: JSON.stringify({ feed: FEED_FIXTURE }) },
    { text: '' },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.saveFeed(backend, 4, { update_interval: 720 });

  // First call reads the current record.
  assert.ok(calls[0].body.includes('method=editfeed'));

  // The save must carry the unchanged fields back verbatim.
  const save = calls[1].body;
  assert.ok(save.includes('method=editSave'));
  assert.ok(save.includes('update_interval=720'), 'applies the change');
  assert.ok(save.includes('feed_url=http%3A%2F%2Fexample.com%2Fa.xml'), 'preserves feed_url');
  assert.ok(save.includes('site_url=http%3A%2F%2Fexample.com'), 'preserves site_url');
  assert.ok(save.includes('title=Alpha'), 'preserves title');
  assert.ok(save.includes('auth_login=user'), 'preserves auth_login');
  assert.ok(save.includes('auth_pass=secret'), 'preserves auth_pass');
  assert.ok(save.includes('cat_id=2'), 'preserves the category');
  assert.ok(save.includes('feed_language=de'), 'preserves feed_language');
});

test('saveFeed encodes checkbox fields as "on", not 1/0', async () => {
  installGlobals();
  // Regression: the checkbox fields go through checkbox_to_sql_bool(), which
  // returns 1 only for the literal string "on". Sending 1 (or true) disabled
  // every flag on save, verified against the live backend.
  const calls = stubFetch([
    { text: JSON.stringify({ feed: FEED_FIXTURE }) },
    { text: '' },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.saveFeed(backend, 4, { title: 'Renamed' });

  const save = calls[1].body;
  for (const field of [
    'private',
    'cache_images',
    'hide_images',
    'include_in_digest',
    'always_display_enclosures',
    'mark_unread_on_update',
  ]) {
    assert.ok(save.includes(`${field}=on`), `${field} must be sent as "on"`);
    assert.ok(!save.includes(`${field}=1`), `${field} must not be sent as 1`);
  }
});

test('getFeedDetails defaults the checkbox fields to false when absent', async () => {
  installGlobals();
  stubFetch([{ text: JSON.stringify({ feed: { id: 4, title: 'Bare' } }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const details = await endpoints.getFeedDetails(backend, 4);

  assert.equal(details.private, false);
  assert.equal(details.cache_images, false);
  assert.equal(details.mark_unread_on_update, false);
  assert.equal(details.feed_language, '');
});

test('getSearchOptions never returns an empty language', async () => {
  installGlobals();
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  stubFetch([
    { text: JSON.stringify({ show_language: true, all_languages: ['english', 'french'], default_language: '' }) },
  ]);
  const options = await endpoints.getSearchOptions(backend);
  assert.equal(options.defaultLanguage, 'english', 'falls back to the first available language');

  stubFetch([{ text: JSON.stringify({ show_language: true, all_languages: [], default_language: '' }) }]);
  const empty = await endpoints.getSearchOptions(backend);
  assert.equal(empty.defaultLanguage, 'english', 'has a last-resort default');
});

test('getHeadlines reports a string content body as a message, not as headlines', async () => {
  installGlobals();
  const payload = {
    headlines: {
      first_id: 0,
      content: '<div class="whiteBox">No articles found to display.</div>',
    },
    'headlines-info': { count: 0 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, -4);

  assert.deepEqual(page.headlines, []);
  assert.equal(page.message, 'No articles found to display.');
});

test('getLabels reads the nested label tree', async () => {
  installGlobals();
  const payload = {
    identifier: 'id',
    label: 'name',
    items: [
      {
        id: 'root',
        items: [
          {
            type: 'label',
            id: 'LABEL:1',
            bare_id: 1,
            name: 'MyLabel',
            fg_color: '#000',
            bg_color: '#fff',
          },
        ],
      },
    ],
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  assert.deepEqual(await endpoints.getLabels(backend), [
    { id: 1, caption: 'MyLabel', fg_color: '#000', bg_color: '#fff', unread: 0 },
  ]);
});

test('renameLabel returns the caption the backend actually stored', async () => {
  installGlobals();
  // Pref_Labels/save prints the stored caption as plain text, not JSON.
  const calls = stubFetch([{ text: 'New Name' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const stored = await endpoints.renameLabel(backend, 1, 'New Name');

  assert.ok(calls[0].body.includes('method=save'));
  assert.ok(calls[0].body.includes('id=1'));
  assert.ok(calls[0].body.includes('caption=New+Name'));
  assert.equal(stored, 'New Name');
});

test('renameLabel reports the unchanged caption when the backend rejects it', async () => {
  installGlobals();
  // A duplicate or empty caption makes the backend echo the old caption.
  stubFetch([{ text: 'Old Name' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  assert.equal(await endpoints.renameLabel(backend, 1, 'Old Name'), 'Old Name');
});

test('setLabelColors sends fg and bg in one colorset call', async () => {
  installGlobals();
  const calls = stubFetch([{ text: '' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.setLabelColors(backend, 7, '#ff0000', '#00ff00');

  const body = calls[0].body;
  assert.ok(body.includes('method=colorset'));
  assert.ok(body.includes('ids=7'));
  assert.ok(body.includes('fg=%23ff0000'));
  assert.ok(body.includes('bg=%2300ff00'));
});

test('resetLabelColors calls colorreset for the label', async () => {
  installGlobals();
  const calls = stubFetch([{ text: '' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.resetLabelColors(backend, 7);

  assert.ok(calls[0].body.includes('method=colorreset'));
  assert.ok(calls[0].body.includes('ids=7'));
});

test('getFilters reads the nested filter tree', async () => {
  installGlobals();
  const payload = {
    items: [
      {
        id: 'root',
        items: [
          { id: 'FILTER:3', bare_id: 3, bare_name: 'My Filter', name: 'My Filter', enabled: true },
        ],
      },
    ],
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  assert.deepEqual(await endpoints.getFilters(backend), [
    { id: 3, title: 'My Filter', enabled: true },
  ]);
});

test('getFilterDetails maps the edit payload onto the editor shape', async () => {
  installGlobals();
  // Captured shape of Pref_Filters/edit: the rule keeps feed_id as an array of
  // strings ("0" means all feeds, "CAT:<id>" a category) and every action
  // carries both action_param and action_param_label.
  const payload = {
    id: 3,
    enabled: true,
    match_any_rule: false,
    inverse: false,
    title: 'My Filter',
    rules: [
      { reg_exp: 'foo', filter_type: 1, feed_id: ['0'], name: 'Title matches foo' },
      { reg_exp: 'bar', filter_type: 3, feed_id: ['CAT:2'], inverse: true },
    ],
    actions: [
      { action_id: 2, action_param: '', action_param_label: '' },
      { action_id: 7, action_param: 'Important', action_param_label: 'Important' },
    ],
    filter_types: { 1: 'Title', 3: 'Title or Content' },
    action_types: { 2: 'Mark as read', 7: 'Assign label' },
    plugin_actions: { 'note:setnote': 'note: set note' },
    labels: [{ id: 5, caption: 'Important' }],
  };
  const calls = stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const details = await endpoints.getFilterDetails(backend, 3);

  assert.ok(calls[0].body.includes('method=edit'));
  assert.ok(calls[0].body.includes('id=3'));
  assert.equal(details.title, 'My Filter');
  assert.deepEqual(details.rules, [
    { reg_exp: 'foo', filter_type: 1, feed_id: ['0'], inverse: false },
    { reg_exp: 'bar', filter_type: 3, feed_id: ['CAT:2'], inverse: true },
  ]);
  assert.deepEqual(details.actions, [
    { action_id: 2, action_param: '', action_param_label: '' },
    { action_id: 7, action_param: 'Important', action_param_label: 'Important' },
  ]);
  assert.deepEqual(details.filterTypes, { 1: 'Title', 3: 'Title or Content' });
  assert.deepEqual(details.actionTypes, { 2: 'Mark as read', 7: 'Assign label' });
  assert.deepEqual(details.pluginActions, { 'note:setnote': 'note: set note' });
  assert.deepEqual(details.labels, [{ id: 5, caption: 'Important' }]);
});

test('getFilterDetails defaults an empty template (id 0) to safe values', async () => {
  installGlobals();
  // Pref_Filters/edit with id 0 returns the rule/action vocabularies and labels
  // but no rules or actions, so the editor must default them to empty arrays.
  const payload = {
    id: 0,
    enabled: true,
    match_any_rule: false,
    inverse: false,
    title: '',
    rules: [],
    actions: [],
    filter_types: { 1: 'Title' },
    action_types: { 2: 'Mark as read' },
    plugin_actions: {},
    labels: [],
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const details = await endpoints.getFilterDetails(backend, 0);

  assert.equal(details.id, 0);
  assert.deepEqual(details.rules, []);
  assert.deepEqual(details.actions, []);
  assert.equal(details.enabled, true);
});

test('saveFilter sends editSave with JSON-encoded rules and actions', async () => {
  installGlobals();
  const calls = stubFetch([{ text: '' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.saveFilter(backend, {
    id: 3,
    enabled: true,
    match_any_rule: false,
    inverse: false,
    title: 'My Filter',
    rules: [{ reg_exp: 'foo', filter_type: 1, feed_id: ['0'], inverse: false }],
    actions: [{ action_id: 7, action_param: 'Important', action_param_label: 'Important' }],
    filterTypes: {},
    actionTypes: {},
    pluginActions: {},
    labels: [],
  });

  const body = calls[0].body;
  assert.ok(body.includes('method=editSave'));
  assert.ok(body.includes('id=3'));
  // Checkbox fields must be the literal "on" that checkbox_to_sql_bool() accepts.
  assert.ok(body.includes('enabled=on'));
  assert.ok(!body.includes('match_any_rule=on'));
  const rule = JSON.parse(decodeURIComponent(/rule%5B%5D=([^&]*)/.exec(body)[1]));
  assert.deepEqual(rule, { reg_exp: 'foo', filter_type: 1, feed_id: ['0'], inverse: false });
  const action = JSON.parse(decodeURIComponent(/action%5B%5D=([^&]*)/.exec(body)[1]));
  assert.deepEqual(action, { action_id: 7, action_param: 'Important', action_param_label: 'Important' });
});

test('saveFilter uses add (not editSave) for a new filter', async () => {
  installGlobals();
  const calls = stubFetch([{ text: '' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.saveFilter(backend, {
    id: 0,
    enabled: true,
    match_any_rule: false,
    inverse: false,
    title: 'Brand New',
    rules: [],
    actions: [],
    filterTypes: {},
    actionTypes: {},
    pluginActions: {},
    labels: [],
  });

  assert.ok(calls[0].body.includes('method=add'));
  assert.ok(!calls[0].body.includes('method=editSave'));
  // A new filter has no id to send.
  assert.ok(!calls[0].body.includes('id='));
});

test('getProfiles unwraps the top-level array body', async () => {
  installGlobals();
  stubFetch([{ text: JSON.stringify([{ title: 'Default profile', id: 0, active: true }]) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  assert.deepEqual(await endpoints.getProfiles(backend), [
    { id: 0, title: 'Default profile', active: true },
  ]);
});

test('addFeed accepts the "already subscribed" and "added" result codes only', async () => {
  installGlobals();
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  stubFetch([{ text: JSON.stringify({ result: { code: 0, feed_id: 7 } }) }]);
  assert.equal((await endpoints.addFeed(backend, 'http://example.com/rss')).code, 0);

  stubFetch([{ text: JSON.stringify({ result: { code: 1, feed_id: 8 } }) }]);
  assert.equal((await endpoints.addFeed(backend, 'http://example.com/rss2')).code, 1);

  stubFetch([
    { text: JSON.stringify({ result: { code: 2, message: 'Invalid URL' } }) },
  ]);
  await assert.rejects(
    () => endpoints.addFeed(backend, 'not-a-url'),
    (error) => error instanceof LegacyApiError && error.code === 'E_FEED_SUBSCRIBE_FAILED'
  );
});

test('addFeed returns the feeds a page advertises instead of failing', async () => {
  installGlobals();
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  stubFetch([
    {
      text: JSON.stringify({
        result: {
          code: 4,
          feeds: {
            'https://example.com/feed.xml': 'Example',
            'https://example.com/comments.xml': 'Example comments',
          },
        },
      }),
    },
  ]);

  const result = await endpoints.addFeed(backend, 'https://example.com/');
  assert.equal(result.code, 4);
  assert.deepEqual(result.feeds, [
    { url: 'https://example.com/feed.xml', title: 'Example' },
    { url: 'https://example.com/comments.xml', title: 'Example comments' },
  ]);
});

test('addFeed passes the legacy subscribe options to Feeds/add', async () => {
  installGlobals();
  const calls = stubFetch([{ text: JSON.stringify({ result: { code: 1, feed_id: 8 } }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.addFeed(backend, 'https://example.com/', {
    categoryId: 3,
    updateInterval: 60,
    needsAuth: true,
    authLogin: 'user',
    authPass: 'secret',
  });

  const body = calls[0].body;
  assert.ok(body.includes('method=add'));
  assert.ok(body.includes('feed=https%3A%2F%2Fexample.com%2F'));
  assert.ok(body.includes('cat=3'));
  assert.ok(body.includes('update_interval=60'));
  assert.ok(body.includes('need_auth=1'));
  assert.ok(body.includes('login=user'));
  assert.ok(body.includes('pass=secret'));
});

test('a handler that prints nothing on success still resolves', async () => {
  installGlobals();
  stubFetch([{ text: '' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const response = await backend.call('Pref_Feeds', 'removeCat', { ids: 1 });

  assert.equal(response.body, null);
});

test('mutating calls send the CSRF token and expected parameters', async () => {
  installGlobals();
  const calls = stubFetch([{ text: '' }, { text: '' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.markArticles(backend, [1, 2, 3], 2);
  assert.ok(calls[0].body.includes('method=markSelected'));
  assert.ok(calls[0].body.includes('cmode=2'));
  // RPC expects a comma-delimited `ids` string, not repeated `ids[]`.
  assert.ok(calls[0].body.includes('ids=1%2C2%2C3'));

  await endpoints.setArticleLabel(backend, 5, [9], 1);
  assert.ok(calls[1].body.includes('method=assignToLabel'));
  assert.ok(calls[1].body.includes('lid=5'));
});

test('read-only tree handlers skip CSRF so they work before login', async () => {
  installGlobals({ csrf: null });
  const calls = stubFetch([{ text: JSON.stringify({ items: [] }) }]);
  const backend = new LegacyBackend();

  await backend.call('Pref_Feeds', 'getfeedtree', { mode: 2 });

  assert.ok(!calls[0].body.includes('csrf_token'));
});

test('operations without a legacy endpoint fail loudly', () => {
  assert.throws(() => endpoints.purgeFeed(), /purge/i);
  assert.throws(() => endpoints.getPref(), /preference/i);
  assert.throws(() => endpoints.getArticle(), /article/i);
});

test('opmlExportUrl builds the export URL and honours include_settings', () => {
  assert.equal(endpoints.opmlExportUrl(false), '/backend.php?op=OPML&method=export');
  assert.equal(
    endpoints.opmlExportUrl(true),
    '/backend.php?op=OPML&method=export&include_settings=1'
  );
});

test('importOpml uploads the file as multipart with the CSRF token', async () => {
  installGlobals();
  const calls = stubFetch([{ text: 'Imported 2 feeds.<br/>' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const log = await endpoints.importOpml(backend, new Blob(['<opml/>']));

  const body = calls[0].body;
  assert.ok(body instanceof FormData);
  assert.equal(body.get('op'), 'Pref_Feeds');
  assert.equal(body.get('method'), 'importOpml');
  assert.equal(body.get('csrf_token'), 't');
  assert.ok(body.get('opml_file') instanceof Blob);
  assert.equal(log, 'Imported 2 feeds.<br/>');
});

test('uploadFeedIcon posts the icon as multipart and reads the result code', async () => {
  installGlobals();
  const calls = stubFetch([
    { text: JSON.stringify({ rc: 'E_ICON_UPLOAD_SUCCESS', icon_url: '/public.php?op=feed_icon&id=7&ts=1' }) },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const result = await endpoints.uploadFeedIcon(backend, 7, new Blob(['png']));

  const body = calls[0].body;
  assert.ok(body instanceof FormData);
  assert.equal(body.get('method'), 'uploadIcon');
  assert.equal(body.get('feed_id'), '7');
  assert.equal(body.get('csrf_token'), 't');
  assert.ok(body.get('icon_file') instanceof Blob);
  assert.equal(result.rc, endpoints.ICON_UPLOAD_SUCCESS);
  assert.equal(result.iconUrl, '/public.php?op=feed_icon&id=7&ts=1');
});

test('uploadFeedIcon surfaces a too-large result code', async () => {
  installGlobals();
  stubFetch([{ text: JSON.stringify({ rc: 'E_ICON_FILE_TOO_LARGE', icon_url: '' }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const result = await endpoints.uploadFeedIcon(backend, 7, new Blob(['png']));

  assert.equal(result.rc, endpoints.ICON_FILE_TOO_LARGE);
});

test('removeFeed unsubscribes by default and purges only when asked', async () => {
  installGlobals();
  const calls = stubFetch([{ text: '' }, { text: '' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.removeFeed(backend, 7);

  // Parsed rather than substring-matched: "purge=00" would also satisfy
  // includes('purge=0') while PHP reads it as a truthy string.
  const unsubscribe = new URLSearchParams(calls[0].body);
  assert.equal(unsubscribe.get('method'), 'remove');
  assert.equal(unsubscribe.get('ids'), '7');
  // Unsubscribing keeps starred articles in Archived: no purge.
  assert.equal(unsubscribe.get('purge'), '0');

  await endpoints.removeFeed(backend, 8, true);

  const purge = new URLSearchParams(calls[1].body);
  assert.equal(purge.get('ids'), '8');
  assert.equal(purge.get('purge'), '1');
});

test('removeFeedIcon calls removeIcon for the feed', async () => {
  installGlobals();
  const calls = stubFetch([{ text: '' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.removeFeedIcon(backend, 7);

  assert.ok(calls[0].body.includes('method=removeIcon'));
  assert.ok(calls[0].body.includes('feed_id=7'));
});

test('buildFeedOrderPayload groups feeds under their categories', () => {
  const payload = endpoints.buildFeedOrderPayload(
    [{ id: 3 }, { id: 4 }],
    [
      { id: 7, cat_id: null },
      { id: 9, cat_id: 3 },
      { id: 10, cat_id: 4 },
      { id: 11, cat_id: null },
    ]
  );

  assert.deepEqual(payload, {
    items: [
      {
        id: 'root',
        items: [
          { _reference: 'FEED:7' },
          { _reference: 'FEED:11' },
          { _reference: 'CAT:3' },
          { _reference: 'CAT:4' },
        ],
      },
      { id: 'CAT:3', _reference: 'CAT:3', items: [{ _reference: 'FEED:9' }] },
      { id: 'CAT:4', _reference: 'CAT:4', items: [{ _reference: 'FEED:10' }] },
    ],
  });
});

test('buildFeedOrderPayload keeps empty categories and drops unknown cat_ids', () => {
  const payload = endpoints.buildFeedOrderPayload(
    [{ id: 3 }],
    [{ id: 9, cat_id: 99 }]
  );

  assert.deepEqual(payload.items[0].items, [
    { _reference: 'FEED:9' },
    { _reference: 'CAT:3' },
  ]);
  assert.deepEqual(payload.items[1], { id: 'CAT:3', _reference: 'CAT:3', items: [] });
});

test('saveFeedOrder posts the JSON payload to savefeedorder', async () => {
  installGlobals();
  const calls = stubFetch([{ text: '' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.saveFeedOrder(backend, [{ id: 3 }], [{ id: 9, cat_id: 3 }]);

  const body = calls[0].body;
  assert.ok(body.includes('method=savefeedorder'));
  const payload = JSON.parse(decodeURIComponent(/payload=([^&]*)/.exec(body)[1]));
  assert.deepEqual(payload.items[0].items, [{ _reference: 'CAT:3' }]);
  assert.deepEqual(payload.items[1], {
    id: 'CAT:3',
    _reference: 'CAT:3',
    items: [{ _reference: 'FEED:9' }],
  });
});

test('changePassword posts the three fields and reads a notice as success', async () => {
  installGlobals();
  const calls = stubFetch([
    { text: '<div class="alert alert-info" id="">Password changed.</div>' },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const result = await endpoints.changePassword(backend, 'old', 'new', 'new');

  const body = calls[0].body;
  assert.ok(body.includes('method=changepassword'));
  assert.ok(body.includes('old_password=old'));
  assert.ok(body.includes('new_password=new'));
  assert.ok(body.includes('confirm_password=new'));
  assert.deepEqual(result, { ok: true, message: 'Password changed.' });
});

test('changePassword reads an alert-danger block as a failure', async () => {
  installGlobals();
  stubFetch([
    { text: '<div class="alert alert-danger" id="">Entered passwords do not match.</div>' },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const result = await endpoints.changePassword(backend, 'old', 'new', 'other');

  assert.equal(result.ok, false);
  assert.equal(result.message, 'Entered passwords do not match.');
});

test('catchupFeed sends the feed, is_cat flag and time window', async () => {
  installGlobals();
  const calls = stubFetch([{ text: JSON.stringify({ counters: [] }) }, { text: JSON.stringify({ counters: [] }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.catchupFeed(backend, 7, false, '2week');
  await endpoints.catchupFeed(backend, 3, true);

  assert.ok(calls[0].body.includes('method=catchupFeed'));
  assert.ok(calls[0].body.includes('feed_id=7'));
  assert.ok(calls[0].body.includes('is_cat=0'));
  assert.ok(calls[0].body.includes('mode=2week'));
  // Default mode is "all".
  assert.ok(calls[1].body.includes('is_cat=1'));
  assert.ok(calls[1].body.includes('mode=all'));
});

test('getHotkeyHelp returns the raw HTML fragment', async () => {
  installGlobals();
  const html = "<ul class='panel hotkeys-help'><li><div class='hk'><code>j</code></div></li></ul>";
  const calls = stubFetch([{ text: html }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const help = await endpoints.getHotkeyHelp(backend);

  assert.ok(calls[0].body.includes('method=hotkeyHelp'));
  assert.equal(help, html);
});

test('deleteArticles sends a comma-delimited ids list and skips empty input', async () => {
  installGlobals();
  const calls = stubFetch([{ text: '' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.deleteArticles(backend, [1, 2, 3]);
  await endpoints.deleteArticles(backend, []);

  // An empty list must not issue a request (it would delete nothing, but the
  // backend treats a missing `ids` as an error in some handlers).
  assert.equal(calls.length, 1);
  assert.ok(calls[0].body.includes('method=delete'));
  assert.ok(calls[0].body.includes('ids=1%2C2%2C3'));
});

test('getPluginsList maps the plugin payload', async () => {
  installGlobals();
  const payload = {
    plugins: [
      {
        name: 'auth_internal',
        is_local: false,
        system_enabled: true,
        user_enabled: true,
        has_data: false,
        is_system: true,
        version: '1.0',
        author: 'fox',
        description: 'Internal authentication',
        more_info: '',
      },
      {
        name: 'note',
        is_local: true,
        system_enabled: false,
        user_enabled: true,
        has_data: true,
        is_system: false,
        version: '',
        author: 'fox',
        description: 'Article notes',
        more_info: 'https://tt-rss.org',
      },
    ],
    is_admin: true,
  };
  const calls = stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const list = await endpoints.getPluginsList(backend);

  assert.ok(calls[0].body.includes('method=getPluginsList'));
  assert.equal(list.isAdmin, true);
  assert.equal(list.plugins.length, 2);
  assert.deepEqual(list.plugins[0], {
    name: 'auth_internal',
    is_local: false,
    system_enabled: true,
    user_enabled: true,
    has_data: false,
    is_system: true,
    version: '1.0',
    author: 'fox',
    description: 'Internal authentication',
    more_info: '',
  });
  assert.equal(list.plugins[1].more_info, 'https://tt-rss.org');
});

test('setEnabledPlugins posts the plugin names as plugins[]', async () => {
  installGlobals();
  const calls = stubFetch([{ text: '' }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.setEnabledPlugins(backend, ['note', 'share']);

  const body = calls[0].body;
  assert.ok(body.includes('method=setplugins'));
  assert.ok(body.includes('plugins%5B%5D=note'));
  assert.ok(body.includes('plugins%5B%5D=share'));
});

test('getPluginButtons maps the toolbar HTML fragments', async () => {
  installGlobals();
  const payload = {
    main_toolbar: '<i onclick="Plugins.Toggle_Sidebar.toggle()">menu</i>',
    toolbar: '<button onclick="Plugins.Foo.bar()">Bar</button>',
    feed_tree: '<div class="plugin-tree">Tree</div>',
    action_items: '<button onclick="Plugins.Foo.baz()">Baz</button>',
    headline_toolbar: '<button onclick="Plugins.Foo.qux()">Qux</button>',
    custom_sort_map: { relevance: 'Relevance' },
  };
  const calls = stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const surfaces = await endpoints.getPluginButtons(backend);

  assert.ok(calls[0].body.includes('op=RPC'));
  assert.ok(calls[0].body.includes('method=getPluginButtons'));
  assert.deepEqual(surfaces, {
    mainToolbar: payload.main_toolbar,
    toolbar: payload.toolbar,
    feedTree: payload.feed_tree,
    actionItems: payload.action_items,
    headlineToolbar: payload.headline_toolbar,
    customSortMap: payload.custom_sort_map,
  });
});

test('getPluginPrefsSection posts the section id', async () => {
  installGlobals();
  const calls = stubFetch([{ text: JSON.stringify({ html: '<button>Clear</button>' }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const html = await endpoints.getPluginPrefsSection(backend, 'prefFeedsPublishedGenerated');

  assert.ok(calls[0].body.includes('method=getPluginPrefsSection'));
  assert.ok(calls[0].body.includes('section=prefFeedsPublishedGenerated'));
  assert.equal(html, '<button>Clear</button>');
});

test('preparePluginSurfaceHtml forwards no-argument handlers as data attributes', () => {
  const html = '<button onclick="return Plugins.Share.clearArticleKeys()">Unshare</button>';

  assert.equal(
    endpoints.preparePluginSurfaceHtml(html),
    '<button data-plugin="Share" data-method="clearArticleKeys">Unshare</button>'
  );
});

test('preparePluginSurfaceHtml only rewrites forwardable handlers', () => {
  // Calls that need arguments cannot be forwarded to PluginHandler, and
  // sanitising is DOMPurify's job (PluginSurface sanitises the result), so
  // everything except the no-argument rewrite is left untouched here.
  const html = [
    '<i onclick="Plugins.Note.edit(7)">note</i>',
    '<img src="x.png" onerror="alert(1)">',
    '<button onclick="return Plugins.Share.clearArticleKeys()">Unshare</button>',
  ].join('');

  assert.equal(
    endpoints.preparePluginSurfaceHtml(html),
    [
      '<i onclick="Plugins.Note.edit(7)">note</i>',
      '<img src="x.png" onerror="alert(1)">',
      '<button data-plugin="Share" data-method="clearArticleKeys">Unshare</button>',
    ].join('')
  );
});

test('preparePluginSurfaceHtml keeps the data-dialog-close marker', () => {
  // Plugin dialogs ship their own Cancel button; the Vue host closes on this
  // attribute. Sanitising (DOMPurify, in PluginSurface) must keep it.
  const html = '<button data-dialog-close="1">Cancel</button>';

  assert.equal(
    endpoints.preparePluginSurfaceHtml(html),
    '<button data-dialog-close="1">Cancel</button>'
  );
});

test('getUsers maps the user list and access-level names', async () => {
  installGlobals();
  const payload = {
    users: [
      {
        id: 1,
        login: 'admin',
        access_level: 10,
        access_level_name: 'Administrator',
        email: 'admin@example.com',
        full_name: 'Admin',
        otp_enabled: false,
        num_feeds: 2,
        created: '2026-01-01 10:00',
        last_login: '2026-01-02 11:00',
      },
    ],
    access_level_names: { '10': 'Administrator' },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const result = await endpoints.getUsers(backend, 'adm', 'login');

  assert.equal(result.users.length, 1);
  assert.equal(result.users[0].login, 'admin');
  assert.equal(result.users[0].num_feeds, 2);
  assert.equal(result.accessLevelNames['10'], 'Administrator');
});

test('getSystemLog maps entries and pagination', async () => {
  installGlobals();
  const payload = {
    entries: [
      {
        errno: 256,
        errno_name: 'E_USER_ERROR',
        filename: 'classes/Feeds.php:12',
        message: 'boom',
        context: '',
        login: 'admin',
        date: '2026-01-01 10:00',
      },
    ],
    page: 0,
    pages: 2,
    total: 20,
    severity: 256,
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const result = await endpoints.getSystemLog(backend, 0, 256);

  assert.equal(result.entries[0].errno_name, 'E_USER_ERROR');
  assert.equal(result.pages, 2);
  assert.equal(result.total, 20);
});

test('getPersonalData maps the OTP QR code', async () => {
  installGlobals();
  stubFetch([
    {
      text: JSON.stringify({
        email: 'a@b',
        full_name: 'A',
        otp_enabled: false,
        otp_qrcode: 'data:image/png;base64,xxx',
      }),
    },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const result = await endpoints.getPersonalData(backend);

  assert.equal(result.email, 'a@b');
  assert.equal(result.otp_qrcode, 'data:image/png;base64,xxx');
});

test('getInactiveFeeds accepts a top-level JSON array', async () => {
  installGlobals();
  const payload = [
    {
      id: 7,
      title: 'Old feed',
      site_url: 'https://example.com',
      feed_url: 'https://example.com/feed.xml',
      last_article: '2025-01-01 10:00',
    },
  ];
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const result = await endpoints.getInactiveFeeds(backend);

  assert.equal(result.length, 1);
  assert.equal(result[0].title, 'Old feed');
});

test('getSharedUrl maps the generated feed URL', async () => {
  installGlobals();
  stubFetch([
    { text: JSON.stringify({ title: 'Published', link: 'https://example.com/public.php?op=rss&id=-2' }) },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const result = await endpoints.getSharedUrl(backend, -2, false);

  assert.equal(result.title, 'Published');
  assert.ok(result.link.includes('id=-2'));
});

test('getPluginPrefsTabs maps the plugin tab fragments', async () => {
  installGlobals();
  const payload = {
    tabs: [
      {
        id: 'prefFeeds-Psql_Trgm',
        section: 'prefFeeds',
        plugin: 'Psql_Trgm',
        title: 'Similar articles',
        html: '<form></form>',
      },
    ],
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const tabs = await endpoints.getPluginPrefsTabs(backend);

  assert.equal(tabs.length, 1);
  assert.equal(tabs[0].plugin, 'Psql_Trgm');
  assert.equal(tabs[0].title, 'Similar articles');
});

test('plugin Select-menu labels are text: unescaped once, never stripped', async () => {
  installGlobals();
  const payload = {
    headlines: {
      first_id: 1,
      toolbar: {
        // Decoding `&amp;` first would turn this into <b>, i.e. unescape the
        // same input twice (CodeQL js/double-escaping); the label is rendered
        // through Vue text interpolation, so markup must survive verbatim.
        plugin_menu_items: "<option value='x'>&amp;lt;b&amp;gt;</option><option value='y'><b>Bold</b></option>",
      },
      content: [],
    },
    'headlines-info': { count: 0 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, 7);

  assert.deepEqual(page.pluginMenuItems, [
    { value: 'x', title: '&lt;b&gt;', separator: false },
    { value: 'y', title: '<b>Bold</b>', separator: false },
  ]);
});

test('getHeadlines maps plugin Select-menu items, left buttons and row metadata', async () => {
  installGlobals();
  const payload = {
    headlines: {
      first_id: 42,
      is_vfeed: true,
      toolbar: {
        site_url: 'https://example.com',
        plugin_menu_items:
          "<option value='mark_all'>Mark all</option><option></option><option value='tag'>Tag</option>",
      },
      content: [
        {
          id: 42,
          title: 'Test Article',
          unread: true,
          buttons_left: '<i onclick="Plugins.Note.edit(42)" title="Note">note</i>',
          site_url: 'https://example.com/feed',
          has_icon: true,
          lang: 'de',
          imported: 'Imported yesterday',
        },
      ],
    },
    'headlines-info': { count: 1 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, 7);

  assert.equal(page.isVfeed, true);
  assert.equal(page.feedSiteUrl, 'https://example.com');
  assert.deepEqual(page.pluginMenuItems, [
    { value: 'mark_all', title: 'Mark all', separator: false },
    { value: '', title: '', separator: true },
    { value: 'tag', title: 'Tag', separator: false },
  ]);

  const [headline] = page.headlines;
  assert.deepEqual(headline.pluginLeftButtons, [
    { plugin: 'Note', method: 'edit', icon: 'note', title: 'Note' },
  ]);
  assert.equal(headline.feed_site_url, 'https://example.com/feed');
  assert.equal(headline.feed_has_icon, true);
  assert.equal(headline.lang, 'de');
  assert.equal(headline.imported, 'Imported yesterday');
});

test('getFeedTree keeps per-feed error/updated and the runtime info', async () => {
  installGlobals();
  const tree = {
    items: [
      {
        bare_id: 1,
        name: 'News',
        items: [
          { id: 'FEED:7', bare_id: 7, name: 'Broken feed', error: 'HTTP 500', updated: 'Never' },
        ],
      },
    ],
  };
  const counters = {
    counters: [{ id: 7, kind: 'feed', counter: 3 }],
    'runtime-info': {
      recent_log_events: 2,
      daemon_is_running: 0,
      daemon_stamp_ok: 0,
    },
  };
  stubFetch([{ text: JSON.stringify(tree) }, { text: JSON.stringify(counters) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getFeedTree(backend);

  assert.equal(page.feeds[0].error, 'HTTP 500');
  assert.equal(page.feeds[0].updated, 'Never');
  assert.deepEqual(page.runtime, {
    recentLogEvents: 2,
    daemonIsRunning: false,
    daemonStampOk: false,
  });
});

test('getFullText reads the af_readability content payload', async () => {
  installGlobals();
  const calls = stubFetch([{ text: JSON.stringify({ content: '<p>Full text</p>' }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const content = await endpoints.getFullText(backend, 42);

  assert.equal(content, '<p>Full text</p>');
  assert.ok(calls[0].body.includes('op=PluginHandler'));
  assert.ok(calls[0].body.includes('method=embed'));
  assert.ok(calls[0].body.includes('plugin=af_readability'));
  assert.ok(calls[0].body.includes('id=42'));
});

test('checkForUpdates maps the current version, release and plugin names', async () => {
  installGlobals();
  const payload = {
    current_version: '1.6.5',
    latest_release: {
      tag_name: '1.6.6',
      html_url: 'https://example.com/releases/1.6.6',
      published_at: '2026-11-24T10:00:00Z',
      body: '## 1.6.6',
    },
    releases: [
      {
        tag_name: '1.6.6',
        html_url: 'https://example.com/releases/1.6.6',
        published_at: '2026-11-24T10:00:00Z',
        body: '## 1.6.6',
      },
      {
        tag_name: '1.6.5',
        html_url: 'https://example.com/releases/1.6.5',
        published_at: '2026-11-20T10:00:00Z',
        body: '## 1.6.5',
      },
    ],
    changeset: {
      id: '1.6.6',
      timestamp: 1795517600,
      compare_url: 'https://example.com/compare',
    },
    plugins: [{ plugin: 'af_readability', rv: { need_update: true } }],
    checked_at: 1795517700,
  };
  const calls = stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const info = await endpoints.checkForUpdates(backend);

  assert.equal(info.current_version, '1.6.5');
  assert.equal(info.latest_release?.tag_name, '1.6.6');
  assert.deepEqual(info.releases.map((release) => release.tag_name), ['1.6.6', '1.6.5']);
  assert.equal(info.releases[1]?.body, '## 1.6.5');
  assert.equal(info.changeset?.id, '1.6.6');
  assert.deepEqual(info.plugins, ['af_readability']);
  assert.equal(info.checked_at, 1795517700);
  assert.equal(info.check_failed, false);
  assert.ok(calls[0].body.includes('method=checkforupdates'));
  assert.ok(!calls[0].body.includes('force=1'));
});

test('checkForUpdates reports a failed GitHub check', async () => {
  installGlobals();
  const payload = {
    current_version: '1.6.5',
    latest_release: null,
    releases: [],
    plugins: [],
    checked_at: 1795517700,
    check_failed: true,
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const info = await endpoints.checkForUpdates(backend);

  assert.equal(info.check_failed, true);
  assert.equal(info.latest_release, null);
});

test('checkForUpdates falls back to the latest release when the release list is empty', async () => {
  installGlobals();
  const payload = {
    current_version: '1.6.5',
    latest_release: {
      tag_name: '1.6.6',
      html_url: 'https://example.com/releases/1.6.6',
      published_at: '2026-11-24T10:00:00Z',
      body: '## 1.6.6',
    },
    releases: [],
    plugins: [],
    checked_at: 1795517700,
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const info = await endpoints.checkForUpdates(backend);

  assert.deepEqual(info.releases.map((release) => release.tag_name), ['1.6.6']);
  assert.equal(info.releases[0]?.body, '## 1.6.6');
});

test('checkForUpdates sends force=1 when the user asks to check again', async () => {
  installGlobals();
  const calls = stubFetch([
    { text: JSON.stringify({ current_version: '1.6.6', plugins: [] }) },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.checkForUpdates(backend, true);

  assert.ok(calls[0].body.includes('method=checkforupdates'));
  assert.ok(calls[0].body.includes('force=1'));
});

test('updateCore sends the backup choice and maps the running status', async () => {
  installGlobals();
  const calls = stubFetch([
    {
      text: JSON.stringify({
        state: 'running',
        tag: '1.6.6',
        backup: true,
        backup_file: '',
        progress: 25,
        message: 'Validating release archive...',
        log: '',
        started_at: 1795517700,
        finished_at: 0,
      }),
    },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const status = await endpoints.updateCore(backend, true);

  assert.equal(status.state, 'running');
  assert.equal(status.tag, '1.6.6');
  assert.equal(status.progress, 25);
  assert.equal(status.backup, true);
  assert.ok(calls[0].body.includes('method=updatecore'));
  assert.ok(calls[0].body.includes('backup=1'));
});

test('getCoreUpdateStatus maps progress and the failure log', async () => {
  installGlobals();
  stubFetch([
    {
      text: JSON.stringify({
        state: 'failed',
        tag: '1.6.6',
        progress: 85,
        message: 'Database migration failed.',
        log: 'migration output',
        finished_at: 1795517800,
      }),
    },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const status = await endpoints.getCoreUpdateStatus(backend);

  assert.equal(status.state, 'failed');
  assert.equal(status.progress, 85);
  assert.equal(status.message, 'Database migration failed.');
  assert.equal(status.log, 'migration output');
  assert.equal(status.checked_at, undefined);
});

test('getFullText reports why af_readability is unavailable', async () => {
  installGlobals();
  stubFetch([
    {
      text: JSON.stringify({
        error: {
          code: 'E_UNKNOWN_PLUGIN',
          params: { info: 'reports API version 1, this server requires 2 — update the plugin' },
        },
      }),
    },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await assert.rejects(
    () => endpoints.getFullText(backend, 42),
    (error) =>
      error instanceof LegacyProtocolError &&
      error.message.includes('af_readability') &&
      error.message.includes('API version 1')
  );
});

test('getFullText falls back to the enable hint when the backend gives no reason', async () => {
  installGlobals();
  stubFetch([
    { text: JSON.stringify({ error: { code: 'E_UNKNOWN_PLUGIN', params: [] } }) },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await assert.rejects(
    () => endpoints.getFullText(backend, 42),
    (error) =>
      error instanceof LegacyProtocolError && error.message.includes('is not enabled')
  );
});

test('getFullText rejects an empty extraction instead of blanking the article', async () => {
  installGlobals();
  stubFetch([{ text: JSON.stringify({ content: '' }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await assert.rejects(
    () => endpoints.getFullText(backend, 42),
    (error) => error instanceof LegacyProtocolError && error.message.includes('no readable text')
  );
});

test('getFullText returns the extracted content', async () => {
  installGlobals();
  stubFetch([{ text: JSON.stringify({ content: '<p>Full text</p>' }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  assert.equal(await endpoints.getFullText(backend, 42), '<p>Full text</p>');
});

test('getHeadlines reports the feeds-with-update-errors count next to the notice', async () => {
  installGlobals();
  const payload = {
    headlines: {
      first_id: 0,
      content:
        '<div class="whiteBox">No unread articles found to display.' +
        '<p><span class="text-muted">Feeds last updated at 8:01</span></p></div>',
      feeds_with_errors: 3,
    },
    'headlines-info': { count: 0 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, -3);

  assert.equal(page.message, 'No unread articles found to display. Feeds last updated at 8:01');
  assert.equal(page.feedsWithErrors, 3);
});

test('getHeadlines defaults feedsWithErrors to zero', async () => {
  installGlobals();
  const payload = {
    headlines: { first_id: 0, content: '<div class="whiteBox">No articles found to display.</div>' },
    'headlines-info': { count: 0 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, -4);

  assert.equal(page.feedsWithErrors, 0);
});

test('clearCoreUpdateStatus acknowledges the finished update', async () => {
  installGlobals();
  const calls = stubFetch([
    {
      text: JSON.stringify({
        state: 'idle',
        tag: '',
        backup: false,
        backup_file: '',
        progress: 0,
        message: '',
        log: '',
        started_at: 0,
        finished_at: 0,
      }),
    },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const status = await endpoints.clearCoreUpdateStatus(backend);

  assert.ok(calls[0].body.includes('method=updatecorestatus'));
  assert.ok(calls[0].body.includes('clear=1'));
  assert.equal(status.state, 'idle');
});

test('addUser returns the generated password separately from the message', async () => {
  installGlobals();
  stubFetch([{
    text: JSON.stringify({
      status: 0,
      login: 'newuser',
      password: 's3cret',
      message: 'Added user newuser with password s3cret',
    }),
  }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const result = await endpoints.addUser(backend, 'newuser');

  assert.equal(result.status, 0);
  assert.equal(result.password, 's3cret');
  assert.equal(result.message, 'Added user newuser with password s3cret');
});

test('addUser returns a duplicate-user error', async () => {
  installGlobals();
  stubFetch([{ text: JSON.stringify({ status: 1, error: 'User newuser already exists.' }) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const result = await endpoints.addUser(backend, 'newuser');

  assert.equal(result.status, 1);
  assert.equal(result.error, 'User newuser already exists.');
});

test('plugin update rows keep the git result and the empty no-work answer', async () => {
  installGlobals();
  stubFetch([
    {
      text: JSON.stringify({
        data: [
          { plugin: 'alpha', rv: { stdout: 'Already up to date.', stderr: '', git_status: 0 } },
          { plugin: 'beta', rv: [] },
          { plugin: 'gamma', rv: null },
        ],
      }),
    },
  ]);
  const backend = new LegacyBackend();

  const entries = await endpoints.updateLocalPlugins(backend, []);

  assert.deepEqual(entries, [
    { plugin: 'alpha', rv: { stdout: 'Already up to date.', stderr: '', git_status: 0 } },
    { plugin: 'beta', rv: null },
    { plugin: 'gamma', rv: null },
  ]);
});

test('a malformed plugin update result fails loudly instead of looking skipped', async () => {
  installGlobals();
  stubFetch([{ text: JSON.stringify({ data: [{ plugin: 'alpha', rv: 'nope' }] }) }]);
  const backend = new LegacyBackend();

  await assert.rejects(() => endpoints.checkForPluginUpdates(backend), LegacyProtocolError);
});

test('a non-empty array where a git result belongs is a protocol error', async () => {
  installGlobals();
  stubFetch([{ text: JSON.stringify({ data: [{ plugin: 'alpha', rv: [1, 2] }] }) }]);
  const backend = new LegacyBackend();

  await assert.rejects(() => endpoints.updateLocalPlugins(backend, ['alpha']), LegacyProtocolError);
});

test('a row without an rv field is a protocol error, not a skipped plugin', async () => {
  installGlobals();
  stubFetch([{ text: JSON.stringify({ data: [{ plugin: 'alpha' }] }) }]);
  const backend = new LegacyBackend();

  await assert.rejects(() => endpoints.checkForPluginUpdates(backend), LegacyProtocolError);
});

test('getHeadlines carries the HOOK_HEADLINES_BEFORE markup', async () => {
  installGlobals();
  // Feeds::view builds its reply as {headlines, headlines-info, runtime-info}
  // and sets headlines_before on the headlines object, so the markup arrives
  // nested — not at the top level.
  const payload = {
    headlines: {
      first_id: 1,
      content: [],
      headlines_before: '<div class="plugin-banner">Note</div>',
    },
    'headlines-info': { count: 0 },
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const page = await endpoints.getHeadlines(backend, 7);

  assert.equal(page.headlinesBefore, '<div class="plugin-banner">Note</div>');
});

test('getFeedDetails carries the HOOK_PREFS_EDIT_FEED markup', async () => {
  installGlobals();
  const payload = {
    feed: { id: 3, title: 'Feed', feed_url: 'u', site_url: 's', cat_id: null },
    cats: { enabled: false, select: '' },
    intervals: { update: {}, purge: {} },
    plugin_data: '<input name="plugin_setting" value="x">',
  };
  stubFetch([{ text: JSON.stringify(payload) }]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  const details = await endpoints.getFeedDetails(backend, 3);

  assert.match(details.pluginMarkup, /plugin_setting/);
});

test('saveFeed posts the plugin fields and cannot be shadowed by them', async () => {
  installGlobals();
  const details = {
    feed: {
      id: 3,
      title: 'Feed',
      feed_url: 'u',
      site_url: 's',
      cat_id: null,
      update_interval: 0,
      purge_interval: 0,
    },
    cats: { enabled: false, select: '' },
    intervals: { update: {}, purge: {} },
    plugin_data: '',
  };
  const calls = stubFetch([
    { text: JSON.stringify(details) },
    { text: JSON.stringify({ status: 0 }) },
  ]);
  const backend = new LegacyBackend();
  backend.setCsrfToken('t');

  await endpoints.saveFeed(backend, 3, {}, { plugin_setting: 'abc', title: 'shadowed' });

  const body = decodeURIComponent(calls[1].body);
  assert.match(body, /plugin_setting=abc/, 'plugin field reaches Pref_Feeds/editSave');
  assert.match(body, /title=Feed/, 'core fields win over a plugin field of the same name');
});
