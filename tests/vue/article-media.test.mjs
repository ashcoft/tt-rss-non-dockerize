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
    if (id === './sanitizeArticle') {
      return {
        contentHasYoutubeIframe: (html, id) => html.includes(`/embed/${id}`),
        youtubeVideoId: (url) => {
          const match = url.match(/\/vi\/([\w-]{11})\//);
          return match ? match[1] : null;
        },
      };
    }
    throw new Error(`Unexpected module: ${id}`);
  };

  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return module.exports;
}

const { canInlineMedia, canInlineVideo, mediaDisabled, youtubeEnclosureIds } = loadModule();

const idA = 'aaaaaaaaaaa';
const idB = 'bbbbbbbbbbb';

test('canInlineMedia requires explicit permission and no text-only mode', () => {
  assert.equal(canInlineMedia({ enclosuresCanInline: true }), true);
  assert.equal(canInlineMedia({ enclosuresCanInline: true, enclosuresInlineTextOnly: true }), false);
  assert.equal(canInlineMedia({}), false);
});

test('canInlineVideo allows video when only images are hidden', () => {
  assert.equal(canInlineVideo({ enclosuresCanInline: true }), true);
  assert.equal(canInlineVideo({ enclosuresCanInline: true, enclosuresInlineTextOnly: true }), true);
  assert.equal(canInlineVideo({}), false);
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
    enclosuresMediaDisabled: false,
    enclosures: [
      { content_url: `https://i1.ytimg.com/vi/${idA}/hqdefault.jpg` },
      { content_url: `https://i1.ytimg.com/vi/${idA}/hqdefault.jpg` },
      { content_url: `https://i1.ytimg.com/vi/${idB}/hqdefault.jpg` },
    ],
  };

  assert.deepEqual(youtubeEnclosureIds(article), [idA]);
});

test('youtubeEnclosureIds keeps videos when only images are hidden', () => {
  const article = {
    content: '',
    enclosuresCanInline: true,
    enclosuresInlineTextOnly: true,
    enclosures: [{ content_url: `https://i1.ytimg.com/vi/${idA}/hqdefault.jpg` }],
  };

  assert.deepEqual(youtubeEnclosureIds(article), [idA]);
});

test('youtubeEnclosureIds returns nothing when video inlining is off', () => {
  const article = {
    content: '',
    enclosuresCanInline: false,
    enclosures: [{ content_url: `https://i1.ytimg.com/vi/${idA}/hqdefault.jpg` }],
  };

  assert.deepEqual(youtubeEnclosureIds(article), []);
});

test('youtubeEnclosureIds keeps the enclosure when media sanitizing removes the body iframe', () => {
  const article = {
    content: `<iframe src="https://www.youtube.com/embed/${idB}"></iframe>`,
    enclosuresCanInline: true,
    enclosuresMediaDisabled: true,
    enclosures: [
      { content_url: `https://i1.ytimg.com/vi/${idA}/hqdefault.jpg` },
      { content_url: `https://i1.ytimg.com/vi/${idB}/hqdefault.jpg` },
    ],
  };

  assert.deepEqual(youtubeEnclosureIds(article), [idA, idB]);
});
