import type { PluginUpdateEntry } from '../api/legacyEndpoints';

export interface PluginUpdateSummary {
  /** Plugins whose `git pull` exited cleanly. */
  updated: string[];
  /** Plugins the backend reported no work for (no `.git`, branch not allowed). */
  skipped: string[];
  /** Plugins whose `git pull` failed. */
  failed: string[];
}

/**
 * Split `updateLocalPlugins` rows by outcome. The backend answers with
 * `{plugin, rv}` where `rv` is `null` when it did nothing and otherwise holds
 * the `git pull` result, whose exit code is `git_status`.
 */
export function summarisePluginUpdates(entries: PluginUpdateEntry[]): PluginUpdateSummary {
  const summary: PluginUpdateSummary = { updated: [], skipped: [], failed: [] };

  for (const entry of entries) {
    const status = entry.rv?.['git_status'];
    if (!entry.rv) summary.skipped.push(entry.plugin);
    else if (typeof status === 'number' && status !== 0) summary.failed.push(entry.plugin);
    else summary.updated.push(entry.plugin);
  }

  return summary;
}

/** Human-readable outcome, always naming the plugins involved. */
export function describePluginUpdates(summary: PluginUpdateSummary): string {
  const parts: string[] = [];

  if (summary.updated.length) parts.push(`Updated ${summary.updated.join(', ')}.`);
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
