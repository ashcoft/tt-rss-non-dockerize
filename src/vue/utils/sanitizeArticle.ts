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
  'm.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
  'player.vimeo.com',
  'vimeo.com',
]);

const SRC_ATTR = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
const IMG_TAG = /<img\b[^>]*>/gi;
const HEADING_TAG = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi;

const entityChar = (code: number): string =>
  Number.isInteger(code) && code >= 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
    ? String.fromCodePoint(code)
    : '\uFFFD';

// `lt`/`gt` are deliberately absent: preview text keeps escaped markup
// escaped so DOMPurify still treats it as text.
const NAMED_ENTITIES = new Map<string, string>([
  ['amp', '&'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
  ['lsquo', "'"],
  ['rsquo', "'"],
  ['ldquo', '"'],
  ['rdquo', '"'],
  ['mdash', '\u2014'],
  ['ndash', '\u2013'],
  ['hellip', '\u2026'],
  ['agrave', '\u00e0'],
  ['aacute', '\u00e1'],
  ['acirc', '\u00e2'],
  ['atilde', '\u00e3'],
  ['auml', '\u00e4'],
  ['aring', '\u00e5'],
  ['aelig', '\u00e6'],
  ['ccedil', '\u00e7'],
  ['egrave', '\u00e8'],
  ['eacute', '\u00e9'],
  ['ecirc', '\u00ea'],
  ['euml', '\u00eb'],
  ['igrave', '\u00ec'],
  ['iacute', '\u00ed'],
  ['icirc', '\u00ee'],
  ['iuml', '\u00ef'],
  ['ntilde', '\u00f1'],
  ['ograve', '\u00f2'],
  ['oacute', '\u00f3'],
  ['ocirc', '\u00f4'],
  ['otilde', '\u00f5'],
  ['ouml', '\u00f6'],
  ['oslash', '\u00f8'],
  ['ugrave', '\u00f9'],
  ['uacute', '\u00fa'],
  ['ucirc', '\u00fb'],
  ['uuml', '\u00fc'],
  ['yacute', '\u00fd'],
  ['yuml', '\u00ff'],
  ['szlig', '\u00df'],
]);

const MARKUP_ENTITIES = new Map<string, string>([['lt', '<'], ['gt', '>']]);
const ENTITY = /&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]+));/gi;

// Decode every entity in one pass. Sequential `replace` calls would turn
// `&amp;lt;` into `<`, which is both wrong and a double-unescape hazard.
const decodeEntities = (value: string, markup: boolean): string =>
  value.replace(
    ENTITY,
    (match: string, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
      if (hex !== undefined) return entityChar(parseInt(hex, 16));
      if (dec !== undefined) return entityChar(Number(dec));
      const key = (name || '').toLowerCase();
      const decoded = NAMED_ENTITIES.get(key) ?? (markup ? MARKUP_ENTITIES.get(key) : undefined);
      return decoded ?? match;
    }
  );

const normalizeHeadingText = (source: string): string =>
  decodeEntities(source, true)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Only a leading duplicate is safe to remove; later headings are content. */
const MAX_TITLE_HEADING_OFFSET = 2000;
/** The title in a preview is preceded by at most a short category label. */
const MAX_TITLE_PREVIEW_OFFSET = 80;

/**
 * Drop the first heading that repeats the article title. Feeds often begin the
 * body with the title as an `<h1>`/`<h3>`, which the reader already shows above
 * the content.
 */
export const stripDuplicateTitleHtml = (source: string, title: string): string => {
  const wanted = normalizeHeadingText(title);
  if (!source || !wanted) return source;

  HEADING_TAG.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = HEADING_TAG.exec(source)) !== null) {
    if (match.index > MAX_TITLE_HEADING_OFFSET) break;
    const headingText = DOMPurify.sanitize(match[2], { ALLOWED_TAGS: [], ALLOWED_ATTR: [] });
    if (normalizeHeadingText(headingText) !== wanted) continue;
    return source.slice(0, match.index) + source.slice(match.index + match[0].length);
  }

  return source;
};

/**
 * Remove a repeated title from a plain-text excerpt. Feeds that start their
 * body with the headline make the collapsed preview begin with the same words
 * already shown as the row title.
 */
export const stripDuplicateTitleFromText = (text: string, title: string): string => {
  const wanted = normalizeHeadingText(title);
  if (!text || !wanted) return text;

  const normalized = decodeEntities(text, false)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
  const index = normalized.toLowerCase().indexOf(wanted);
  if (index === -1 || index > MAX_TITLE_PREVIEW_OFFSET) return text;

  const wordChar = /[\p{L}\p{N}_]/u;
  if (wordChar.test(normalized[index - 1] ?? '') || wordChar.test(normalized[index + wanted.length] ?? '')) {
    return text;
  }

  const before = normalized.slice(0, index).replace(/[\s\u2014\u2013\-:|]+$/u, '');
  const after = normalized.slice(index + wanted.length).replace(/^[\s\u2014\u2013\-:|]+/u, '');

  return [before, after]
    .filter(Boolean)
    .join(' ')
    .replace(/^[\s\u2014\u2013\-:|]+/u, '');
};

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
 * Remove disallowed iframes and duplicate images, and strip all media when
 * `mediaDisabled` is set. Exported with an explicit seen-set so the behavior is
 * testable without a browser DOM.
 */
export const sanitizeArticleElement = (
  currentNode: Node,
  tagName: string,
  seen: Set<string> = new Set(),
  mediaDisabled = false
): void => {
  const element = currentNode as Element;

  if (mediaDisabled && ['iframe', 'video', 'audio', 'img'].includes(tagName)) {
    element.parentNode?.removeChild(element);
    return;
  }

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
const decodeAttribute = (value: string): string =>
  value.replace(/&amp;/gi, '&').replace(/&#0*38;/g, '&').replace(/&#x0*26;/gi, '&');

let lastIframeHtml = '';
let lastIframeVideoIds: string[] = [];

/**
 * True when the article body contains a YouTube iframe that the sanitizer will
 * keep. Comments are skipped with a small scanner so a commented-out player
 * does not suppress the real enclosure; the last article is memoized because
 * both the preview check and the enclosure list ask for the same content.
 */
export const contentHasYoutubeIframe = (html: string, id: string): boolean => {
  if (!id) return false;
  if (html === lastIframeHtml) return lastIframeVideoIds.includes(id);

  const lower = html.toLowerCase();
  const videoIds: string[] = [];
  let index = 0;

  while (index < lower.length) {
    if (lower.charCodeAt(index) !== 60) {
      index++;
      continue;
    }

    // Skip <!-- ... --> so a commented-out player is not counted.
    if (
      lower.charCodeAt(index + 1) === 33 &&
      lower.charCodeAt(index + 2) === 45 &&
      lower.charCodeAt(index + 3) === 45
    ) {
      let end = index + 4;
      while (
        end < lower.length &&
        !(
          lower.charCodeAt(end) === 45 &&
          lower.charCodeAt(end + 1) === 45 &&
          lower.charCodeAt(end + 2) === 62
        )
      ) {
        end++;
      }
      if (end >= lower.length) break;
      index = end + 3;
      continue;
    }

    const tagName = '<iframe';
    let isIframe = true;
    for (let i = 0; i < tagName.length; i++) {
      if (lower.charCodeAt(index + i) !== tagName.charCodeAt(i)) {
        isIframe = false;
        break;
      }
    }
    if (!isIframe) {
      index++;
      continue;
    }

    let end = index + tagName.length;
    while (end < lower.length && lower.charCodeAt(end) !== 62) end++;
    if (end >= lower.length) break;

    let tag = '';
    for (let i = index; i <= end; i++) tag += html[i];

    const src = decodeAttribute(extractSrc(tag));
    if (src && isAllowedEmbedUrl(src)) {
      const videoId = youtubeVideoId(src);
      if (videoId) videoIds.push(videoId);
    }

    index = end + 1;
  }

  lastIframeHtml = html;
  lastIframeVideoIds = videoIds;
  return videoIds.includes(id);
};

/**
 * Sanitize article HTML, keep safe embeds, collapse duplicate images, and strip
 * iframes/video/audio/images when `mediaDisabled` is set.
 */
export const sanitizeArticleHtml = (content: string, mediaDisabled = false): string => {
  if (!content) return '';

  const seen = new Set<string>();
  const hook = (node: Node, data: { tagName: string }): void => {
    sanitizeArticleElement(node, data.tagName, seen, mediaDisabled);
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
