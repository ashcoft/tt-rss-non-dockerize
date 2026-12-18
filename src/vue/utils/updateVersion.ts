/**
 * Version shown in the update panel.
 *
 * The backend answer wins, but it only arrives after a GitHub round trip (and
 * never arrives if that request fails). The page itself was rendered by the
 * running code and the shell already knows that version
 * (include/vue_shell.php sets `__ttrss_version`), so it is the better fallback
 * than the literal "unknown" the panel used to show on first open.
 */
export function resolveCurrentVersion(
  fromBackend: string | null | undefined,
  pageVersion: string | null | undefined
): string {
  const backend = (fromBackend ?? '').trim();
  if (backend !== '') return backend;

  const page = (pageVersion ?? '').trim();
  return page !== '' ? page : 'unknown';
}
