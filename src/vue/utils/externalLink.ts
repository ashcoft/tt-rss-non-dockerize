/**
 * Schemes a feed link may open. Everything else is dropped: besides the
 * schemes that run code in the new tab (`javascript:`, `data:`), a blocklist
 * would let a feed hand the browser an external-handler URL such as
 * `ms-msdt:` or `search-ms:`, and `noopener` does not stop that either.
 */
const OPENABLE_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:', 'magnet:', 'ftp:']);

/**
 * Open a link that came from feed content in a new tab.
 *
 * The URL is resolved first, so the protocol read here is the one the browser
 * would use (whitespace and case are normalised).
 */
export function openExternalLink(link: string | null | undefined, opener = window): void {
  if (!link) return;

  let url: URL;
  try {
    url = new URL(link, opener.location.href);
  } catch {
    return;
  }

  if (!OPENABLE_SCHEMES.has(url.protocol)) return;

  opener.open(url.toString(), '_blank', 'noopener,noreferrer');
}
