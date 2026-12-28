/**
 * Schemes that run code in the new tab, which `noopener` does not stop. Every
 * other scheme opens: feeds legitimately carry `mailto:`, `tel:`, `magnet:` and
 * `ftp:` links, and the backend's own `UrlHelper` keeps them.
 */
const CODE_SCHEMES = new Set(['javascript:', 'data:', 'vbscript:']);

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

  if (CODE_SCHEMES.has(url.protocol)) return;

  opener.open(url.toString(), '_blank', 'noopener,noreferrer');
}
