import type { PluginUpdateEntry } from '../api/legacyEndpoints';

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
 * `git pull` on an up-to-date plugin still exits 0, so the exit code alone
 * cannot tell a real update from a no-op. `_update_plugin` runs
 * `git log HEAD..origin/<branch>` before the pull, so this message only
 * appears on its own when there was nothing to fetch.
 */
function isNoOpPull(stdout: unknown): boolean {
  return /^already up[ -]to[ -]date\.?$/i.test(String(stdout ?? '').trim());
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
    else if (isNoOpPull(entry.rv?.['stdout'])) summary.unchanged.push(entry.plugin);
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
 * Keep only the names that are still installed. A plugin can be uninstalled
 * after the update check found one, and a stale name would otherwise be
 * counted and submitted by the next update.
 */
export function retainInstalledPlugins(
  pending: Iterable<string>,
  installed: Iterable<string>
): Set<string> {
  const installedNames = new Set(installed);
  return new Set([...pending].filter((name) => installedNames.has(name)));
}
