/**
 * Tests for the `App.dialogOf()` compatibility shim.
 *
 * Plugin markup and plugin JS from the Dojo era call `App.dialogOf(node)` to
 * close the enclosing dialog or to toggle the field a batch checkbox controls.
 * There is no Dijit dialog any more, so the handle has to talk to the Vue host
 * through the `plugin-dialog-close` event and plain DOM lookups.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

function loadBridge() {
  const filename = fileURLToPath(new URL('../../src/vue/utils/legacyPlugins.ts', import.meta.url));
  const source = readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });

  const localRequire = (id) => {
    if (id === '../api/legacy') {
      return { __esModule: true, default: { call: async () => ({ body: null }) } };
    }
    throw new Error(`Refusing to require unexpected module: ${id}`);
  };

  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(localRequire, module, module.exports);
  return module.exports;
}

/** Minimal stand-in for the DOM nodes the shim touches. */
function fakeNode(extra = {}) {
  const events = [];
  return {
    events,
    dispatchEvent: (event) => {
      events.push(event);
      return true;
    },
    ...extra,
  };
}

globalThis.window = globalThis.window ?? {};

const bridge = loadBridge();

test('dialogOf().hide() asks the hosting dialog to close', () => {
  const dialog = fakeNode();
  const node = fakeNode({ closest: () => dialog });

  bridge.dialogOf(node).hide();

  assert.equal(node.events.length, 1);
  assert.equal(node.events[0].type, bridge.PLUGIN_DIALOG_CLOSE_EVENT);
  assert.equal(node.events[0].bubbles, true);
});

test('dialogOf().toggleField() enables the field a checked box controls', () => {
  const field = { disabled: true };
  const dialog = fakeNode({ querySelector: () => field });
  const node = fakeNode({ closest: () => dialog });
  const checkbox = fakeNode({
    checked: true,
    getAttribute: (name) => (name === 'data-control-for' ? 'update_interval' : null),
  });

  bridge.dialogOf(node).toggleField(checkbox);
  assert.equal(field.disabled, false);

  checkbox.checked = false;
  bridge.dialogOf(node).toggleField(checkbox);
  assert.equal(field.disabled, true);
});

test('dialogOf().toggleField() ignores a checkbox without data-control-for', () => {
  const field = { disabled: true };
  const dialog = fakeNode({ querySelector: () => field });
  const node = fakeNode({ closest: () => dialog });
  const checkbox = fakeNode({ checked: true, getAttribute: () => null });

  bridge.dialogOf(node).toggleField(checkbox);

  assert.equal(field.disabled, true);
});

test('installLegacyPluginBridge exposes dialogOf on App', () => {
  bridge.installLegacyPluginBridge({
    isCombined: () => false,
    selectArticle: () => {},
    notify: () => {},
  });

  assert.equal(typeof globalThis.window.App.dialogOf, 'function');
  assert.equal(globalThis.window.App.dialogOf, bridge.dialogOf);
});
