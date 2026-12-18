/**
 * Version shown in the update panel.
 *
 * The backend answer wins, but it only arrives after a GitHub round trip (and
 * never arrives if that request fails). The page itself was rendered by the
 * running code and the shell already knows that version
 * (include/vue_shell.php sets `__ttrss_version`), so it is the better fallback
 * than the literal "unknown" the panel used to show on first open.
 */
/**
 * Version to trust when the backend has not answered yet: a finished update
 * reports the release it installed, which is newer than the version this page
 * was rendered with (another tab or a deployment may have upgraded since).
 */
export function confirmedUpdateVersion(
  backendVersion: string | null | undefined,
  statusTag: string | null | undefined
): string {
  const backend = (backendVersion ?? '').trim();
  if (backend !== '') return backend;

  return (statusTag ?? '').trim();
}

export function resolveCurrentVersion(
  fromBackend: string | null | undefined,
  pageVersion: string | null | undefined
): string {
  const backend = (fromBackend ?? '').trim();
  if (backend !== '') return backend;

  const page = (pageVersion ?? '').trim();
  return page !== '' ? page : 'unknown';
}

/**
 * How to label the value. The shell version is what this page was rendered
 * with, which can be older than the running server after another tab or a
 * deployment upgrades it, so it must not claim to be the current version.
 */
export function describeVersionLabel(confirmedVersion: string): string {
  return confirmedVersion !== '' ? 'Current version' : 'Page loaded with version';
}
