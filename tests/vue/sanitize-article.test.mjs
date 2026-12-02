/**
 * Tests for the article sanitizer's embed whitelist and image deduplication.
 * DOMPurify itself is stubbed here; these tests cover the extra passes that run
 * after it and the helpers shared by the article views.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

function loadModule() {
  const filename = fileURLToPath(new URL('../../src/vue/utils/sanitizeArticle.ts', import.meta.url));
  const source = readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });

  const module = { exports: {} };
  const domPurify = {
    sanitize: (html, config) => {
      let withoutComments = html;
      let start = withoutComments.indexOf('<!--');
      while (start !== -1) {
        const end = withoutComments.indexOf('-->', start + 4);
        if (end === -1) break;
        withoutComments = withoutComments.slice(0, start) + withoutComments.slice(end + 3);
        start = withoutComments.indexOf('<!--');
      }
      return config && Array.isArray(config.ALLOWED_TAGS) && config.ALLOWED_TAGS.length === 0
        ? withoutComments.replace(/<[^>]*>/g, ' ')
        : withoutComments;
    },
  };
  const localRequire = (id) => {
    if (id === 'dompurify') {
      return { __esModule: true, default: domPurify };
    }
    throw new Error(`Unexpected module: ${id}`);
  };

  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return { ...module.exports, domPurify };
}

const {
  contentHasAnyImage,
  contentHasImage,
  contentHasYoutubeIframe,
  domPurify,
  isAllowedEmbedUrl,
  sanitizeArticleElement,
  sanitizeArticleHtml,
  stripDuplicateTitleHtml,
  stripDuplicateTitleFromText,
  youtubeVideoId,
} = loadModule();

/** Minimal DOM element surface for the DOMPurify hook. */
const makeNode = (attrs) => ({
  getAttribute: (name) => attrs[name] ?? null,
  parentNode: { removeChild: (node) => { node.removed = true; } },
});

test('youtubeVideoId recognises watch, short, embed and thumbnail URLs', () => {
  const id = 'lhKYkBj2kg4';
  assert.equal(youtubeVideoId(`https://www.youtube.com/watch?v=${id}`), id);
  assert.equal(youtubeVideoId(`https://youtu.be/${id}`), id);
  assert.equal(youtubeVideoId(`https://www.youtube-nocookie.com/embed/${id}`), id);
  assert.equal(youtubeVideoId(`https://i1.ytimg.com/vi/${id}/hqdefault.jpg`), id);
  assert.equal(youtubeVideoId('https://example.com/video'), null);
  assert.equal(
    youtubeVideoId(`https://evil.example/?next=youtube.com/watch?v=${id}`),
    null,
    'a YouTube-looking path on another host must not become a player',
  );
});

test('isAllowedEmbedUrl only accepts known video hosts', () => {
  assert.equal(isAllowedEmbedUrl('https://www.youtube.com/embed/abc'), true);
  assert.equal(isAllowedEmbedUrl('https://m.youtube.com/embed/abc'), true);
  assert.equal(isAllowedEmbedUrl('https://player.vimeo.com/video/123'), true);
  assert.equal(isAllowedEmbedUrl('https://evil.example/embed/abc'), false);
  assert.equal(isAllowedEmbedUrl('javascript:alert(1)'), false);
});

test('sanitizeArticleElement keeps YouTube iframes and drops others', () => {
  const unsafe = makeNode({ src: 'https://evil.example/embed/x' });
  sanitizeArticleElement(unsafe, 'iframe');
  assert.equal(unsafe.removed, true);

  const safe = makeNode({ src: 'https://www.youtube.com/embed/lhKYkBj2kg4' });
  sanitizeArticleElement(safe, 'iframe');
  assert.equal(safe.removed, undefined);
});

test('sanitizeArticleElement removes exact duplicate images', () => {
  const seen = new Set();
  const first = makeNode({ src: 'https://cdn.example/a.jpg?w=100' });
  const second = makeNode({ src: 'https://cdn.example/a.jpg?w=100' });
  const other = makeNode({ src: 'https://cdn.example/a.jpg?w=500' });

  sanitizeArticleElement(first, 'img', seen);
  sanitizeArticleElement(second, 'img', seen);
  sanitizeArticleElement(other, 'img', seen);

  assert.equal(first.removed, undefined);
  assert.equal(second.removed, true);
  assert.equal(other.removed, undefined);
});

test('sanitizeArticleHtml scopes the hook to one call', () => {
  const added = [];
  const removed = [];
  const originalAdd = domPurify.addHook;
  const originalRemove = domPurify.removeHook;

  domPurify.addHook = (_name, hook) => added.push(hook);
  domPurify.removeHook = (_name, hook) => removed.push(hook);

  try {
    assert.equal(sanitizeArticleHtml('<p>one</p>'), '<p>one</p>');
    assert.equal(added.length, 1);
    assert.equal(removed.length, 1);
    assert.equal(added[0], removed[0], 'the per-call hook must be removed');
  } finally {
    if (originalAdd === undefined) delete domPurify.addHook;
    else domPurify.addHook = originalAdd;
    if (originalRemove === undefined) delete domPurify.removeHook;
    else domPurify.removeHook = originalRemove;
  }
});

test('sanitizeArticleElement drops media when media is disabled', () => {
  for (const tagName of ['iframe', 'img', 'video', 'audio']) {
    const node = makeNode({ src: 'https://cdn.example/media' });
    sanitizeArticleElement(node, tagName, new Set(), true);
    assert.equal(node.removed, true, `${tagName} should be removed`);
  }
});

test('sanitizeArticleHtml passes mediaDisabled to the hook', () => {
  const removed = [];
  const originalAdd = domPurify.addHook;
  const originalRemove = domPurify.removeHook;

  domPurify.addHook = (_name, hook) => {
    const node = makeNode({ src: 'https://www.youtube.com/embed/lhKYkBj2kg4' });
    node.parentNode = { removeChild: () => removed.push('iframe') };
    hook(node, { tagName: 'iframe' });
  };
  domPurify.removeHook = () => {};

  try {
    sanitizeArticleHtml('<p>one</p>', true);
    assert.deepEqual(removed, ['iframe']);
  } finally {
    if (originalAdd === undefined) delete domPurify.addHook;
    else domPurify.addHook = originalAdd;
    if (originalRemove === undefined) delete domPurify.removeHook;
    else domPurify.removeHook = originalRemove;
  }
});

test('contentHasImage matches the exact image URL', () => {
  const image = 'https://cdn.example/a.jpg';
  assert.equal(contentHasImage(`<a href="${image}">${image}</a>`, image), false);
  assert.equal(contentHasImage(`<p><img src="${image}?w=200"></p>`, image), false);
  assert.equal(contentHasImage(`<p><img src="${image}"></p>`, image), true);
});

test('contentHasAnyImage detects inline images only', () => {
  assert.equal(contentHasAnyImage('<p>text</p>'), false);
  assert.equal(contentHasAnyImage('<a href="https://cdn.example/a.jpg">image</a>'), false);
  assert.equal(contentHasAnyImage('<img src="https://cdn.example/a.jpg">'), true);
});

test('contentHasYoutubeIframe only matches an actual iframe', () => {
  const id = 'lhKYkBj2kg4';
  assert.equal(contentHasYoutubeIframe(`<a href="https://youtu.be/${id}">watch</a>`, id), false);
  assert.equal(
    contentHasYoutubeIframe(`<iframe src="https://www.youtube.com/embed/${id}"></iframe>`, id),
    true,
  );
  assert.equal(
    contentHasYoutubeIframe(`<!-- <iframe src="https://www.youtube.com/embed/${id}"></iframe> -->`, id),
    false,
  );
  assert.equal(
    contentHasYoutubeIframe(`<iframe src="https://www.youtube.com/watch?x=1&amp;v=${id}"></iframe>`, id),
    true,
  );
  assert.equal(
    contentHasYoutubeIframe(`<iframe src="https://i.ytimg.com/vi/${id}/hqdefault.jpg"></iframe>`, id),
    false,
  );
});

test('stripDuplicateTitle removes a leading heading that repeats the title', () => {
  const title = 'XLSmart Tambah Cakupan Jaringan 5G di 4 Wilayah Kalimantan';
  const html = '<div><h2>e-Business</h2><h3><a href="#">' + title + '</a></h3><p>Body</p></div>';
  const result = stripDuplicateTitleHtml(html, title);

  assert.equal(result, '<div><h2>e-Business</h2><p>Body</p></div>');
});

test('stripDuplicateTitle compares decoded, whitespace-normalised text', () => {
  const html = '<h1>\n  Fish &amp; Chips&#8217;   Guide \n</h1><p>Body</p>';
  assert.equal(stripDuplicateTitleHtml(html, 'Fish & Chips\u2019 Guide'), '<p>Body</p>');
});

test('stripDuplicateTitle leaves unrelated headings alone', () => {
  const html = '<h2>Related</h2><h3>Another article</h3>';
  assert.equal(stripDuplicateTitleHtml(html, 'The actual title'), html);
});

test('stripDuplicateTitle removes only the first matching heading', () => {
  const html = '<h3 id="first">Same</h3><h3 id="second">Same</h3>';
  assert.equal(stripDuplicateTitleHtml(html, 'Same'), '<h3 id="second">Same</h3>');
});

test('stripDuplicateTitle is a no-op without a title', () => {
  const html = '<h1>Title</h1>';
  assert.equal(stripDuplicateTitleHtml(html, ''), html);
});

test('stripDuplicateTitleFromText removes the title from an excerpt', () => {
  const title = 'Samsung Galaxy A08: HP Terjangkau dengan Baterai 6.000 mAh';
  const excerpt = '&mdash; \n\t Gadget \n\t ' + title + ' \n\t Simak promo Samsung Galaxy A08&hellip;';
  const result = stripDuplicateTitleFromText(excerpt, title);

  assert.equal(result, 'Gadget Simak promo Samsung Galaxy A08\u2026');
});

test('stripDuplicateTitleFromText leaves a distant title alone', () => {
  const title = 'Repeated';
  const text = 'x'.repeat(250) + ' ' + title;
  assert.equal(stripDuplicateTitleFromText(text, title), text);
});

test('stripDuplicateTitleFromText is a no-op without a match', () => {
  assert.equal(stripDuplicateTitleFromText('Some excerpt', 'Another title'), 'Some excerpt');
});

test('entity decoding is single-pass and does not double-unescape', () => {
  assert.equal(stripDuplicateTitleHtml('<h1>A &lt; B</h1><p>Body</p>', 'A < B'), '<p>Body</p>');
  assert.equal(
    stripDuplicateTitleHtml('<h1>A &amp;lt; B</h1><p>Body</p>', 'A < B'),
    '<h1>A &amp;lt; B</h1><p>Body</p>',
  );
});

test('stripDuplicateTitle decodes common named entities', () => {
  assert.equal(stripDuplicateTitleHtml('<h1>Caf&eacute;</h1><p>Body</p>', 'Caf\u00e9'), '<p>Body</p>');
});

test('stripDuplicateTitle ignores a title heading far down the article', () => {
  const html = '<p>' + 'x'.repeat(2100) + '</p><h1>Title</h1>';
  assert.equal(stripDuplicateTitleHtml(html, 'Title'), html);
});

test('stripDuplicateTitle tolerates invalid numeric entities', () => {
  const html = '<h1>&#xD800;</h1><p>Body</p>';
  assert.equal(stripDuplicateTitleHtml(html, 'Title'), html);
});

test('stripDuplicateTitleFromText keeps escaped markup escaped', () => {
  const result = stripDuplicateTitleFromText('&lt;script&gt; Title', 'Title');
  assert.equal(result, '&lt;script&gt;');
  assert.equal(result.includes('<script>'), false);
});

test('stripDuplicateTitleFromText tolerates invalid numeric entities', () => {
  assert.equal(stripDuplicateTitleFromText('&#xD800; excerpt', 'Title'), '&#xD800; excerpt');
});

test('stripDuplicateTitleFromText does not remove a title inside a word', () => {
  const text = 'SAID the model';
  assert.equal(stripDuplicateTitleFromText(text, 'AI'), text);
});

test('stripDuplicateTitleFromText normalises curly quotes', () => {
  const title = 'Reader\u2019s guide';
  const text = '&mdash; Notes Reader\u2019s guide Body';
  assert.equal(stripDuplicateTitleFromText(text, title), 'Notes Body');
});

test('stripDuplicateTitleHtml normalises curly quotes', () => {
  assert.equal(
    stripDuplicateTitleHtml('<h1>Reader\u2019s guide</h1><p>Body</p>', "Reader's guide"),
    '<p>Body</p>',
  );
});
