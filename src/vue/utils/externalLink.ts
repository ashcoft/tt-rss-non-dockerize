/**
 * Open a link that came from feed content in a new tab.
 *
 * Only http(s) is allowed: a `javascript:` or `data:` URL in an article link
 * would run in the new tab's context, and `noopener` does not stop that.
 */
export function openExternalLink(link: string | null | undefined, opener = window): void {
  if (!link) return;

  let url: URL;
  try {
    url = new URL(link, opener.location.href);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  opener.open(url.toString(), '_blank', 'noopener,noreferrer');
}
