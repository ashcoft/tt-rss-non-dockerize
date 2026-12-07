/**
 * Tests for the shared article media rules used by both reading views.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

function loadModule() {
  const filename = fileURLToPath(new URL('../../src/vue/utils/articleMedia.ts', import.meta.url));
  const source = readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });

  const module = { exports: {} };
  const localRequire = (id) => {
    if (id === 'dompurify') {
      return {
        __esModule: true,
        default: {
          // Test stub: drop markup, keep the text between tags.
          sanitize: (value) => String(value)
            .split('<')
            .map(part => (part.includes('>') ? part.slice(part.indexOf('>') + 1) : part))
            .join(''),
        },
      };
    }
    if (id === './sanitizeArticle') {
      return {
        contentHasYoutubeIframe: (html, id) => html.includes(`/embed/${id}`),
        youtubeVideoId: (url) => {
          const watch = url.match(/[?&]v=([\w-]{11})(?:[&#]|$)/);
          if (watch) return watch[1];
          const path = url.match(/\/(?:embed|shorts|v)\/([\w-]{11})(?:[/?#]|$)/);
          if (path) return path[1];
          const thumb = url.match(/\/vi\/([\w-]{11})\//);
          return thumb ? thumb[1] : null;
        },
      };
    }
    throw new Error(`Unexpected module: ${id}`);
  };

  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return module.exports;
}

const { canInlineMedia, isVideoOnlyArticle, mediaDisabled, youtubeEnclosureIds } = loadModule();

const idA = 'aaaaaaaaaaa';
const idB = 'bbbbbbbbbbb';

test('canInlineMedia requires explicit permission and no text-only mode', () => {
  assert.equal(canInlineMedia({ enclosuresCanInline: true }), true);
  assert.equal(canInlineMedia({ enclosuresCanInline: true, enclosuresInlineTextOnly: true }), false);
  assert.equal(canInlineMedia({}), false);
});

test('mediaDisabled fails closed when the flag is missing', () => {
  assert.equal(mediaDisabled({ enclosuresMediaDisabled: true }), true);
  assert.equal(mediaDisabled({ enclosuresMediaDisabled: false }), false);
  assert.equal(mediaDisabled({}), true);
});

test('youtubeEnclosureIds dedupes videos and skips ones already in the body', () => {
  const article = {
    content: `<iframe src="https://www.youtube.com/embed/${idB}"></iframe>`,
    enclosuresCanInline: true,
    enclosures: [
      { content_url: `https://i1.ytimg.com/vi/${idA}/hqdefault.jpg` },
      { content_url: `https://i1.ytimg.com/vi/${idA}/hqdefault.jpg` },
      { content_url: `https://i1.ytimg.com/vi/${idB}/hqdefault.jpg` },
    ],
  };

  assert.deepEqual(youtubeEnclosureIds(article), [idA]);
});

test('youtubeEnclosureIds returns nothing when inline media is off', () => {
  const article = {
    content: '',
    enclosuresCanInline: true,
    enclosuresInlineTextOnly: true,
    enclosures: [{ content_url: `https://i1.ytimg.com/vi/${idA}/hqdefault.jpg` }],
  };

  assert.deepEqual(youtubeEnclosureIds(article), []);
});

test('isVideoOnlyArticle detects a YouTube post with no body text', () => {
  assert.equal(isVideoOnlyArticle({
    content: '',
    link: `https://www.youtube.com/watch?v=${idA}`,
    enclosures: [{ content_url: `https://i1.ytimg.com/vi/${idA}/hqdefault.jpg` }],
  }), true);

  assert.equal(isVideoOnlyArticle({
    content: '   ',
    link: `https://www.youtube.com/shorts/${idA}`,
    enclosures: [{ content_url: '', youtube_id: idA }],
  }), true);

  assert.equal(isVideoOnlyArticle({
    content: '<p><br></p>',
    link: `https://www.youtube.com/watch?v=${idA}`,
    enclosures: [{ content_url: `https://i1.ytimg.com/vi/${idA}/hqdefault.jpg` }],
  }), true);

  assert.equal(isVideoOnlyArticle({
    content: `<img src="https://i1.ytimg.com/vi/${idA}/hqdefault.jpg">`,
    link: `https://www.youtube.com/watch?v=${idA}`,
    enclosures: [{ content_url: `https://i1.ytimg.com/vi/${idA}/hqdefault.jpg` }],
  }), true);
});

test('isVideoOnlyArticle leaves readable and non-YouTube articles alone', () => {
  assert.equal(isVideoOnlyArticle({
    content: '<p>Readable text</p>',
    link: `https://www.youtube.com/watch?v=${idA}`,
    enclosures: [{ content_url: `https://i1.ytimg.com/vi/${idA}/hqdefault.jpg` }],
  }), false);

  assert.equal(isVideoOnlyArticle({
    content: '',
    link: 'https://example.com/post-with-video',
    enclosures: [{ content_url: `https://i1.ytimg.com/vi/${idA}/hqdefault.jpg` }],
  }), false);

  assert.equal(isVideoOnlyArticle({
    content: '',
    link: `https://www.youtube.com/watch?v=${idA}`,
    enclosures: [],
  }), false);
  assert.equal(isVideoOnlyArticle({ content: '', link: `https://www.youtube.com/watch?v=${idA}` }), false);
});

