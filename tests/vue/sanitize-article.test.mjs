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
  const domPurify = { sanitize: (html) => html };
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
});
