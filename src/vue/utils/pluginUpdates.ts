import type { PluginUpdateEntry } from '../api/legacyEndpoints';

/** Plugin identifiers compare the way the installer names directories — the
 *  lower-cased PHP class name — so `Foo-Bar` and `foo_bar` are the same plugin. */
export function normalisePluginName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const REPO_PREFIX = /^tt_?rss_?/;

/**
 * The update check reports the plugin *directory* (`basename`), while
 * `getPluginsList()` reports the lower-cased class name. A plugin cloned under
 * a repository-style name — `ttrss-foo` holding class `Foo` — therefore has two
 * identifiers, so compare them without the usual repository prefix.
 */
export function pluginNamesMatch(a: string, b: string): boolean {
  const left = normalisePluginName(a);
  const right = normalisePluginName(b);

  if (left === right) return true;

  const bareLeft = left.replace(REPO_PREFIX, '').replace(/^_+|_+$/g, '');
  const bareRight = right.replace(REPO_PREFIX, '').replace(/^_+|_+$/g, '');

  return bareLeft !== '' && bareLeft === bareRight;
}

export interface PluginUpdateSummary {
  /** Plugins whose `git pull` brought in commits. */
  updated: string[];
  /** Plugins whose `git pull` ran but had nothing to bring in. */
  unchanged: string[];
  /** Plugins the backend reported no work for (no `.git`, branch not allowed). */
  skipped: string[];
  /** Plugins whose `git pull` failed. */
  failed: string[];
}

/**
 * Drop ANSI colour sequences, which a plugin repo forcing `color.ui=always`
 * puts around the hash. Splitting on the escape character keeps every regex
 * literal free of control characters, so no dynamic `RegExp` is needed.
 */
function stripAnsi(text: string): string {
  return text
    .split(String.fromCodePoint(27))
    .map((part, index) => (index === 0 ? part : part.replace(/^\[[0-9;]*[A-Za-z]/, '')))
    .join('');
}

/**
 * `git pull` on an up-to-date plugin still exits 0, so the exit code alone
 * cannot tell a real update from a no-op. `_update_plugin` runs
 * `git log HEAD..origin/<branch> --oneline` before the pull, so the output only
 * carries `<sha> <subject>` lines when there was something to bring in. Test
 * for those instead of the pull message, which git localises. Shorter
 * abbreviations and coloured output are accepted in case a plugin repo forces
 * its own git config.
 */
function hasPulledCommits(stdout: unknown): boolean {
  // `stream_get_contents()` can hand back `false`, so anything but a string is
  // "no commits proved" rather than stringified into "[object Object]".
  if (typeof stdout !== 'string') return false;
  return /^[0-9a-f]{4,40}\s/m.test(stripAnsi(stdout));
}

/**
 * Split `updateLocalPlugins` rows by outcome. The backend answers with
 * `{plugin, rv}` where `rv` holds the `git pull` result (`git_status` is its
 * exit code) or an empty array when it did nothing — the endpoint adapter
 * turns that empty array into `null`. A row without a numeric `git_status`
 * never ran a command, so it counts as skipped rather than updated.
 */
export function summarisePluginUpdates(entries: PluginUpdateEntry[]): PluginUpdateSummary {
  const summary: PluginUpdateSummary = {
    updated: [],
    unchanged: [],
    skipped: [],
    failed: [],
  };

  for (const entry of entries) {
    const status = entry.rv?.['git_status'];
    if (typeof status !== 'number') summary.skipped.push(entry.plugin);
    else if (status !== 0) summary.failed.push(entry.plugin);
    else if (!hasPulledCommits(entry.rv?.['stdout'])) summary.unchanged.push(entry.plugin);
    else summary.updated.push(entry.plugin);
  }

  return summary;
}

/** Human-readable outcome, always naming the plugins involved. */
export function describePluginUpdates(summary: PluginUpdateSummary): string {
  const parts: string[] = [];

  if (summary.updated.length) parts.push(`Updated ${summary.updated.join(', ')}.`);
  if (summary.unchanged.length) parts.push(`Already up to date: ${summary.unchanged.join(', ')}.`);
  if (summary.skipped.length) parts.push(`Nothing to update for ${summary.skipped.join(', ')}.`);
  if (summary.failed.length) parts.push(`Failed to update ${summary.failed.join(', ')}.`);

  return parts.join(' ');
}

/**
 * Map a name reported by the update check (a plugin directory) onto the name
 * the plugin list reports (the class name). An exact match wins; the `tt-rss`
 * prefix is only ignored when it points at exactly one installed plugin, so
 * `foo` and `ttrss_foo` installed side by side stay distinct.
 */
export function resolveInstalledPlugin(
  pending: string,
  installed: Iterable<string>
): string | null {
  const names = [...installed];
  const normalised = normalisePluginName(pending);

  const exact = names.find((name) => normalisePluginName(name) === normalised);
  if (exact !== undefined) return exact;

  const aliases = names.filter((name) => pluginNamesMatch(name, pending));
  return aliases.length === 1 ? aliases[0] : null;
}

/**
 * Keep only the names that still belong to an installed plugin. A plugin can be
 * uninstalled after the update check found one, and a stale name would
 * otherwise be counted and submitted by the next update.
 */
export function retainInstalledPlugins(
  pending: Iterable<string>,
  installed: Iterable<string>
): Set<string> {
  const names = [...installed];
  return new Set([...pending].filter((name) => resolveInstalledPlugin(name, names) !== null));
}
