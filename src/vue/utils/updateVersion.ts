import type { UpdateInfo } from '../api/legacyEndpoints';

export interface VersionDisplay {
  value: string;
  label: string;
  source: 'backend' | 'update' | 'page';
}

/**
 * What the update panel should show as the version, and how to label it.
 *
 * Three sources, in order of trust:
 *
 *  - the backend answer (`checkforupdates`), the only one that reports what the
 *    server is running right now;
 *  - the tag a finished update reported as installed — the status poll knows it
 *    before the release check answers, but it is the last *web* update, which a
 *    manual deployment or rollback can move past;
 *  - the version this page was rendered with (`__ttrss_version`, set by
 *    include/vue_shell.php), which is only accurate until the next deploy.
 *
 * Only the first is labelled "Current version". The others say what they are,
 * so a stale value cannot masquerade as the running version.
 */
export function describeVersion(
  backendVersion: string | null | undefined,
  updateTag: string | null | undefined,
  pageVersion: string | null | undefined
): VersionDisplay {
  const backend = (backendVersion ?? '').trim();
  if (backend !== '') {
    return { value: backend, label: 'Current version', source: 'backend' };
  }

  const updated = (updateTag ?? '').trim();
  if (updated !== '') {
    return { value: updated, label: 'Updated to', source: 'update' };
  }

  const page = (pageVersion ?? '').trim();
  return {
    value: page !== '' ? page : 'unknown',
    label: 'Page loaded with version',
    source: 'page',
  };
}

/**
 * Same rule as RPC::_version_number(): the tag is the last hyphen-separated
 * segment, optionally prefixed with "v", and a bare hash never reads as one.
 */
export function versionParts(version: string | null | undefined): number[] | null {
  const trimmed = (version ?? '').trim();
  const segment = trimmed.slice(trimmed.lastIndexOf('-') + 1).replace(/^v/i, '');

  if (segment === '' || !/^[0-9.]+$/.test(segment)) return null;
  const parts = segment.split('.');
  if (parts.some((part) => part === '')) return null;

  return parts.map(Number);
}

/** Orders like PHP's `version_compare`: `1.26` is older than `1.26.0`. */
export function compareVersions(left: number[], right: number[]): number {
  const pendingLeft = [...left];
  const pendingRight = [...right];

  while (pendingLeft.length > 0 && pendingRight.length > 0) {
    const a = pendingLeft.shift() ?? 0;
    const b = pendingRight.shift() ?? 0;
    if (a !== b) return a - b;
  }

  return left.length - right.length;
}

/** True only when both versions read as releases and `candidate` is the later one. */
export function isNewer(
  candidate: string | null | undefined,
  current: string | null | undefined
): boolean {
  const left = versionParts(candidate);
  const right = versionParts(current);
  if (!left || !right) return false;

  return compareVersions(left, right) > 0;
}

/**
 * A quiet refresh reads the server's hour-long cache, which drops the release
 * when GitHub cannot be reached. Keep the offer the toolbar is still announcing,
 * but only where the server would still act on it: `RPC::_is_newer_release()`
 * treats a version it cannot read as never newer, so an untagged build gets no
 * offer from either side and the Update button cannot be dead.
 */
export function mergeReleaseAnswer(known: UpdateInfo | null, answer: UpdateInfo): UpdateInfo {
  if (!answer.check_failed || !known) return answer;

  // The notes already loaded are better than none, but a release the server has
  // moved past must not be labelled "Latest release".
  const notes = {
    latest_release: answer.latest_release
      ?? (isNewer(answer.current_version, known.latest_release?.tag_name) ? null : known.latest_release),
    releases: answer.releases.length > 0 ? answer.releases : known.releases,
  };

  // A changeset the server sent wins over a copy of an older one.
  if (answer.changeset || !known.changeset) return { ...answer, ...notes };
  if (!isNewer(known.changeset.id, answer.current_version)) return { ...answer, ...notes };

  return { ...answer, ...notes, changeset: known.changeset };
}
