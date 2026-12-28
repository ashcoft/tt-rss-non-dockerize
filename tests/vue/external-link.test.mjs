/**
 * Feed-supplied links open only when they are http(s).
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const { openExternalLink } = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/externalLink.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

function fakeWindow() {
  const opened = [];
  return {
    opened,
    location: { href: 'https://reader.example/index.php' },
    open: (...args) => opened.push(args),
  };
}

test('an http(s) article link opens in a new tab without a handle', () => {
  const win = fakeWindow();

  openExternalLink('https://example.com/post', win);

  assert.deepEqual(win.opened, [['https://example.com/post', '_blank', 'noopener,noreferrer']]);
});

test('a relative link is resolved against the reader before opening', () => {
  const win = fakeWindow();

  openExternalLink('/post/1', win);

  assert.deepEqual(win.opened, [['https://reader.example/post/1', '_blank', 'noopener,noreferrer']]);
});

test('script and data URLs are not opened', () => {
  const win = fakeWindow();

  openExternalLink('javascript:alert(1)', win);
  openExternalLink('JaVaScRiPt:alert(1)', win);
  openExternalLink('java\nscript:alert(1)', win);
  openExternalLink('data:text/html,<script>alert(1)</script>', win);
  openExternalLink('vbscript:msgbox(1)', win);

  assert.deepEqual(win.opened, []);
});

test('external handler schemes a feed could smuggle in do not open', () => {
  const win = fakeWindow();

  openExternalLink('ms-msdt:/id PCWDiagnostic', win);
  openExternalLink('search-ms:query=evil', win);
  openExternalLink('zoommtg://zoom.us/join?confno=1', win);

  assert.deepEqual(win.opened, []);
});

test('the other schemes feeds use still open', () => {
  const win = fakeWindow();

  openExternalLink('mailto:someone@example.com', win);
  openExternalLink('tel:+15551234', win);
  openExternalLink('magnet:?xt=urn:btih:abc', win);
  openExternalLink('ftp://ftp.example.com/pub/file.txt', win);

  assert.deepEqual(win.opened.map(([url]) => url), [
    'mailto:someone@example.com',
    'tel:+15551234',
    'magnet:?xt=urn:btih:abc',
    'ftp://ftp.example.com/pub/file.txt',
  ]);
});

test('an empty or unparsable link opens nothing', () => {
  const win = fakeWindow();

  openExternalLink(null, win);
  openExternalLink('', win);
  openExternalLink('http://[bad', win);

  assert.deepEqual(win.opened, []);
});
