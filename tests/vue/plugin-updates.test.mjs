import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';

const {
  summarisePluginUpdates,
  describePluginUpdates,
  retainInstalledPlugins,
  pluginNamesMatch,
  resolveInstalledPlugin,
} = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/pluginUpdates.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

test('summarisePluginUpdates splits rows by git exit status', () => {
  const summary = summarisePluginUpdates([
    { plugin: 'alpha', rv: { stdout: 'a1b2c3d Fix the thing\nFast-forward\n', git_status: 0 } },
    { plugin: 'beta', rv: { stderr: 'conflict', git_status: 1 } },
    { plugin: 'gamma', rv: null },
  ]);

  assert.deepEqual(summary.updated, ['alpha']);
  assert.deepEqual(summary.failed, ['beta']);
  assert.deepEqual(summary.skipped, ['gamma']);
});

test('summarisePluginUpdates treats a row without a git status as skipped', () => {
  const summary = summarisePluginUpdates([{ plugin: 'alpha', rv: { stdout: '' } }]);

  assert.deepEqual(summary.skipped, ['alpha']);
  assert.deepEqual(summary.updated, []);
  assert.deepEqual(summary.failed, []);
});

test('summarisePluginUpdates treats the backend empty result as skipped', () => {
  // `_update_plugin()` answers `[]` when there is no `.git` or the branch is
  // not allowed; the endpoint adapter turns that into `null`, and a raw empty
  // array must not be mistaken for a successful pull either.
  const summary = summarisePluginUpdates([
    { plugin: 'alpha', rv: [] },
    { plugin: 'beta', rv: null },
  ]);

  assert.deepEqual(summary.skipped, ['alpha', 'beta']);
  assert.deepEqual(summary.updated, []);
});

test('summarisePluginUpdates reports a no-op pull as unchanged', () => {
  const summary = summarisePluginUpdates([
    { plugin: 'alpha', rv: { stdout: 'Already up to date.\n', git_status: 0 } },
    // The decision reads the commit list, not git's localised pull message.
    { plugin: 'beta', rv: { stdout: 'Bereits aktuell.\n', git_status: 0 } },
    {
      plugin: 'gamma',
      rv: { stdout: 'a1b2c3d Fix the thing\nUpdating a1b2c3d..d4e5f6a\nFast-forward\n', git_status: 0 },
    },
  ]);

  assert.deepEqual(summary.unchanged, ['alpha', 'beta']);
  assert.deepEqual(summary.updated, ['gamma']);
});

test('describePluginUpdates names every plugin it reports on', () => {
  const text = describePluginUpdates({
    updated: ['alpha'],
    unchanged: ['delta'],
    skipped: ['gamma'],
    failed: ['beta'],
  });

  assert.equal(
    text,
    'Updated alpha. Already up to date: delta. Nothing to update for gamma. Failed to update beta.'
  );
});

test('describePluginUpdates says nothing when there is nothing to report', () => {
  assert.equal(
    describePluginUpdates({ updated: [], unchanged: [], skipped: [], failed: [] }),
    ''
  );
});

test('retainInstalledPlugins drops names that are no longer installed', () => {
  const kept = retainInstalledPlugins(['alpha', 'beta'], ['alpha']);

  assert.deepEqual([...kept], ['alpha']);
});

test('retainInstalledPlugins keeps everything still installed', () => {
  const kept = retainInstalledPlugins(['alpha', 'beta'], ['alpha', 'beta', 'gamma']);

  assert.deepEqual([...kept], ['alpha', 'beta']);
});

test('pluginNamesMatch treats a repository directory and a class name as one plugin', () => {
  assert.equal(pluginNamesMatch('ttrss-foo', 'foo'), true);
  assert.equal(pluginNamesMatch('tt-rss_foo', 'Foo'), true);
  assert.equal(pluginNamesMatch('foo', 'foo'), true);
  assert.equal(pluginNamesMatch('ttrss-foo', 'bar'), false);
  // Nothing but the prefix left on both sides is not a match.
  assert.equal(pluginNamesMatch('ttrss', 'tt-rss'), false);
});

test('retainInstalledPlugins keeps a pending directory name for an installed class', () => {
  const kept = retainInstalledPlugins(['ttrss-foo', 'gone'], ['foo', 'other']);

  assert.deepEqual([...kept], ['ttrss-foo']);
});

test('resolveInstalledPlugin prefers an exact name over the prefix alias', () => {
  // Both installed: the pending directory must map to its own row.
  assert.equal(resolveInstalledPlugin('ttrss_foo', ['foo', 'ttrss_foo']), 'ttrss_foo');
  // Only the class name installed: fall back to the alias.
  assert.equal(resolveInstalledPlugin('ttrss-foo', ['foo']), 'foo');
  // Ambiguous aliases are not guessed.
  assert.equal(resolveInstalledPlugin('ttrss-foo', ['foo', 'tt-rss_foo']), null);
  // Nothing installed under that name.
  assert.equal(resolveInstalledPlugin('gone', ['foo']), null);
});

test('retainInstalledPlugins keeps distinct prefixed plugins apart', () => {
  const kept = retainInstalledPlugins(['ttrss_foo', 'gone'], ['foo', 'ttrss_foo']);

  assert.deepEqual([...kept], ['ttrss_foo']);
});

test('summarisePluginUpdates reads abbreviated or coloured commit lines', () => {
  const summary = summarisePluginUpdates([
    { plugin: 'alpha', rv: { stdout: 'a1b2c Fix it\nFast-forward\n', git_status: 0 } },
    { plugin: 'beta', rv: { stdout: '\u001b[33md4e5f6a\u001b[m Fix it\n', git_status: 0 } },
    { plugin: 'gamma', rv: { stdout: 'Bereits aktuell.\n', git_status: 0 } },
  ]);

  assert.deepEqual(summary.updated, ['alpha', 'beta']);
  assert.deepEqual(summary.unchanged, ['gamma']);
});

test('summarisePluginUpdates treats a non-string stdout as no commits', () => {
  // `stream_get_contents()` can return false; it must not stringify to
  // "[object Object]" and look like a commit.
  const summary = summarisePluginUpdates([{ plugin: 'alpha', rv: { stdout: false, git_status: 0 } }]);

  assert.deepEqual(summary.unchanged, ['alpha']);
  assert.deepEqual(summary.updated, []);
});
