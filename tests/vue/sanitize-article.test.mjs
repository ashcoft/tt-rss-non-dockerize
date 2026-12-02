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
  const localRequire = (id) => {
    if (id === 'dompurify') {
      return { __esModule: true, default: { sanitize: (html) => html } };
    }
    throw new Error(`Unexpected module: ${id}`);
  };

  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return module.exports;
}

const {
  contentHasAnyImage,
  contentHasImage,
  contentHasYoutubeIframe,
  isAllowedEmbedUrl,
  sameImageUrl,
  sanitizeArticleHtml,
  youtubeVideoId,
} = loadModule();

test('youtubeVideoId recognises watch, short, embed and thumbnail URLs', () => {
  const id = 'lhKYkBj2kg4';
  assert.equal(youtubeVideoId(`https://www.youtube.com/watch?v=${id}`), id);
  assert.equal(youtubeVideoId(`https://youtu.be/${id}`), id);
  assert.equal(youtubeVideoId(`https://www.youtube-nocookie.com/embed/${id}`), id);
  assert.equal(youtubeVideoId(`https://i1.ytimg.com/vi/${id}/hqdefault.jpg`), id);
  assert.equal(youtubeVideoId('https://example.com/video'), null);
});

test('isAllowedEmbedUrl only accepts known video hosts', () => {
  assert.equal(isAllowedEmbedUrl('https://www.youtube.com/embed/abc'), true);
  assert.equal(isAllowedEmbedUrl('https://player.vimeo.com/video/123'), true);
  assert.equal(isAllowedEmbedUrl('https://evil.example/embed/abc'), false);
  assert.equal(isAllowedEmbedUrl('javascript:alert(1)'), false);
});

test('sanitizeArticleHtml keeps YouTube iframes and drops others', () => {
  const html =
    '<iframe src="https://www.youtube.com/embed/lhKYkBj2kg4"></iframe>' +
    '<iframe src="https://evil.example/embed/x"></iframe>';

  const clean = sanitizeArticleHtml(html);
  assert.match(clean, /youtube\.com\/embed\/lhKYkBj2kg4/);
  assert.ok(!clean.includes('evil.example'));
});

test('sanitizeArticleHtml removes duplicate images by path', () => {
  const html =
    '<p><img src="https://cdn.example/a.jpg?w=100"></p>' +
    '<p><img src="https://cdn.example/a.jpg?w=500"></p>' +
    '<p><img src="https://cdn.example/b.jpg"></p>';

  const clean = sanitizeArticleHtml(html);
  assert.equal((clean.match(/<img/g) ?? []).length, 2);
  assert.ok(clean.includes('a.jpg'));
  assert.ok(clean.includes('b.jpg'));
});

test('contentHasImage ignores plain links to the image', () => {
  const image = 'https://cdn.example/a.jpg';
  assert.equal(contentHasImage(`<a href="${image}">${image}</a>`, image), false);
  assert.equal(contentHasImage(`<p><img src="${image}?w=200"></p>`, image), true);
});

test('contentHasAnyImage detects inline images only', () => {
  assert.equal(contentHasAnyImage('<p>text</p>'), false);
  assert.equal(contentHasAnyImage('<a href="https://cdn.example/a.jpg">image</a>'), false);
  assert.equal(contentHasAnyImage('<img src="https://cdn.example/a.jpg">'), true);
});

test('sameImageUrl ignores query strings and empty values', () => {
  assert.equal(sameImageUrl('https://cdn.example/a.jpg?w=100', 'https://cdn.example/a.jpg?w=500'), true);
  assert.equal(sameImageUrl('https://cdn.example/a.jpg', 'https://cdn.example/b.jpg'), false);
  assert.equal(sameImageUrl('', ''), false);
});

test('contentHasYoutubeIframe only matches an actual iframe', () => {
  const id = 'lhKYkBj2kg4';
  assert.equal(contentHasYoutubeIframe(`<a href="https://youtu.be/${id}">watch</a>`, id), false);
  assert.equal(
    contentHasYoutubeIframe(`<iframe src="https://www.youtube.com/embed/${id}"></iframe>`, id),
    true,
  );
});
