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
