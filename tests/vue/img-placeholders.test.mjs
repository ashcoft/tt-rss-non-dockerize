/**
 * Regression test for the image placeholder plugin.
 *
 * The Vue render hook runs after the rows are committed, so a cached image can
 * already be complete when the plugin attaches its load listener. The plugin
 * must clear the placeholder dimensions immediately in that case; otherwise
 * every image keeps its 300px minimum and never shrinks to its real size.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(
  new URL('../../plugins/af_img_placeholders/init.js', import.meta.url),
  'utf8'
);

function loadPlugin() {
  const hooks = new Map();
  const host = {
    HOOK_ARTICLE_RENDERED_CDM: 2,
    HOOK_ARTICLE_RENDERED: 1,
    register: (name, callback) => hooks.set(name, callback),
  };
  // eslint-disable-next-line no-new-func
  new Function('window', 'PluginHost', source)({ PluginHost: host }, host);
  return hooks;
}

function fakeImage({ complete = false } = {}) {
  const listeners = new Map();
  return {
    style: {},
    complete,
    addEventListener: (name, callback) => listeners.set(name, callback),
    fire: (name) => listeners.get(name)?.(),
  };
}

function cdmRoot(image) {
  return {
    querySelector: (selector) => (selector === '.content' ? { querySelectorAll: () => [image] } : null),
  };
}

test('placeholder dimensions are cleared when the image is already loaded', () => {
  const hooks = loadPlugin();
  const image = fakeImage({ complete: true });

  hooks.get(2)(cdmRoot(image));

  assert.equal(image.style.minWidth, '');
  assert.equal(image.style.minHeight, '');
  assert.equal(image.style.backgroundImage, '');
});

test('placeholder dimensions are cleared when a pending image loads', () => {
  const hooks = loadPlugin();
  const image = fakeImage();

  hooks.get(2)(cdmRoot(image));
  assert.equal(image.style.minWidth, '300px');
  assert.equal(image.style.minHeight, '300px');

  image.fire('load');

  assert.equal(image.style.minWidth, '');
  assert.equal(image.style.minHeight, '');
});

test('a failed image also drops the placeholder dimensions', () => {
  const hooks = loadPlugin();
  const image = fakeImage();

  hooks.get(2)(cdmRoot(image));
  image.fire('error');

  assert.equal(image.style.minWidth, '');
  assert.equal(image.style.minHeight, '');
  assert.equal(image.style.backgroundColor, '');
});
