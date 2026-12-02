import DOMPurify from 'dompurify';

/**
 * Tags the server-side Sanitizer keeps. Article content is sanitized again in
 * the browser, so this list must stay in sync with classes/Sanitizer.php or
 * plugins (readability, comics, YouTube embeds) lose their markup.
 */
const ALLOWED_TAGS = [
  'a', 'abbr', 'address', 'acronym', 'audio', 'article', 'aside',
  'b', 'bdi', 'bdo', 'big', 'blockquote', 'br',
  'caption', 'cite', 'center', 'code', 'col', 'colgroup',
  'data', 'dd', 'del', 'details', 'description', 'dfn', 'div', 'dl', 'font',
  'dt', 'em', 'figcaption', 'figure', 'footer',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i',
  'iframe', 'img', 'ins', 'kbd', 'li', 'main', 'mark', 'nav', 'noscript',
  'ol', 'p', 'picture', 'pre', 'q', 'rp', 'rt', 'ruby', 's', 'samp', 'section',
  'small', 'source', 'span', 'strike', 'strong', 'sub', 'summary',
  'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time',
  'tr', 'track', 'tt', 'u', 'ul', 'var', 'video', 'wbr',
];

const ALLOWED_ATTR = [
  'alt', 'allow', 'allowfullscreen', 'class', 'colspan', 'controls', 'dir',
  'frameborder', 'height', 'href', 'lang', 'loading', 'media', 'poster',
  'referrerpolicy', 'rel', 'rowspan', 'sandbox', 'scope', 'sizes', 'src',
  'srcset', 'target', 'title', 'type', 'width',
];

/** Hosts allowed to frame content. Mirrors the default YouTube/Vimeo policy. */
const ALLOWED_EMBED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
  'player.vimeo.com',
  'vimeo.com',
]);

const SRC_ATTR = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
const IMG_TAG = /<img\b[^>]*>/gi;
const IFRAME_TAG = /<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>|<iframe\b[^>]*\/?>/gi;

const extractSrc = (tag: string): string => {
  const match = SRC_ATTR.exec(tag);
  if (!match) return '';
  return match[1] || match[2] || match[3] || '';
};

const baseUrl = (): string =>
  typeof window !== 'undefined' ? window.location.origin : 'https://example.invalid';

const normalizeImageKey = (src: string): string => {
  if (!src) return '';
  try {
    // Keep the full URL, including query parameters: cached media uses
    // `public.php?op=cached&file=...`, where the query identifies the image.
    return new URL(src, baseUrl()).href;
  } catch {
    return src;
  }
};

/** True when an iframe URL is from a host the app is willing to frame. */
export const isAllowedEmbedUrl = (src: string): boolean => {
  try {
    const url = new URL(src, baseUrl());
    return (url.protocol === 'https:' || url.protocol === 'http:') &&
      ALLOWED_EMBED_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
};

/** True when the HTML already renders an <img> for the given URL. */
export const contentHasImage = (html: string, url: string): boolean => {
  const key = normalizeImageKey(url);
  if (!key) return false;

  return (html.match(IMG_TAG) ?? []).some((tag) => normalizeImageKey(extractSrc(tag)) === key);
};

/** True when the HTML renders any image at all. */
export const contentHasAnyImage = (content: string): boolean =>
  content.match(/<img\b/i) !== null;

/**
 * Remove iframes from hosts we do not frame and repeated images. Exported with
 * an explicit seen-set so the behavior is testable without a browser DOM.
 */
export const sanitizeArticleElement = (
  currentNode: Node,
  tagName: string,
  seen: Set<string> = new Set()
): void => {
  const element = currentNode as Element;

  if (tagName === 'iframe') {
    const src = element.getAttribute('src') ?? '';
    if (!isAllowedEmbedUrl(src)) element.parentNode?.removeChild(element);
    return;
  }

  if (tagName === 'img') {
    const key = normalizeImageKey(element.getAttribute('src') ?? '');
    if (!key) return;
    if (seen.has(key)) element.parentNode?.removeChild(element);
    else seen.add(key);
  }
};

/**
 * Extract a YouTube video id from watch, short, embed, or thumbnail URLs.
 * The hostname is validated so a non-YouTube URL containing a YouTube-looking
 * path is not turned into a player.
 */
export const youtubeVideoId = (url: string): string | null => {
  try {
    const parsed = new URL(url, baseUrl());
    const host = parsed.hostname.toLowerCase();

    if (host === 'youtu.be') {
      return parsed.pathname.match(/^\/([\w-]{11})(?:$|[/?#])/)?.[1] ?? null;
    }

    if (/^(?:i\d?\.ytimg\.com|img\.youtube\.com)$/.test(host)) {
      return parsed.pathname.match(/^\/vi\/([\w-]{11})\//)?.[1] ?? null;
    }

    if (![
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'youtube-nocookie.com',
      'www.youtube-nocookie.com',
    ].includes(host)) {
      return null;
    }

    const video = parsed.searchParams.get('v');
    if (video && /^[\w-]{11}$/.test(video)) return video;

    return parsed.pathname.match(/^\/(?:v|embed|shorts)\/([\w-]{11})(?:$|[/?#])/)?.[1] ?? null;
  } catch {
    return null;
  }
};

/** True when the HTML already embeds the given YouTube video. */
export const contentHasYoutubeIframe = (html: string, id: string): boolean => {
  if (!id) return false;

  return (html.match(IFRAME_TAG) ?? []).some((tag) => youtubeVideoId(extractSrc(tag)) === id);
};

const INTERACTIVE_SELECTOR =
  'a, button, summary, video, audio, iframe, input, select, textarea, label, details, [contenteditable="true"]';

/** True when a click should operate the content instead of opening the article. */
export const isInteractiveArticleTarget = (target: EventTarget | null): boolean =>
  typeof HTMLElement !== 'undefined' &&
  target instanceof HTMLElement &&
  target.closest(INTERACTIVE_SELECTOR) !== null;

/** Sanitize article HTML, keep safe embeds, and collapse duplicate images. */
export const sanitizeArticleHtml = (content: string): string => {
  if (!content) return '';

  const seen = new Set<string>();
  const hook = (node: Node, data: { tagName: string }): void => {
    sanitizeArticleElement(node, data.tagName, seen);
  };
  const canHook =
    typeof DOMPurify.addHook === 'function' && typeof DOMPurify.removeHook === 'function';

  if (canHook) DOMPurify.addHook('uponSanitizeElement', hook);

  try {
    return DOMPurify.sanitize(content, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOW_DATA_ATTR: false,
    });
  } finally {
    if (canHook) DOMPurify.removeHook('uponSanitizeElement', hook);
  }
};
