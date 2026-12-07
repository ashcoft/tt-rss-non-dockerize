import DOMPurify from 'dompurify';
import { contentHasYoutubeIframe, youtubeVideoId } from './sanitizeArticle';

export interface ArticleMediaFlags {
  enclosuresCanInline?: boolean;
  enclosuresInlineTextOnly?: boolean;
  enclosuresMediaDisabled?: boolean;
}

export interface MediaEnclosure {
  content_url: string;
  youtube_id?: string;
}

/** Whether enclosure media may be rendered inline. */
export const canInlineMedia = (article: ArticleMediaFlags): boolean =>
  article.enclosuresCanInline === true && !article.enclosuresInlineTextOnly;

/** Whether the reader's settings disable media entirely; missing flags fail closed. */
export const mediaDisabled = (article: ArticleMediaFlags): boolean =>
  article.enclosuresMediaDisabled !== false;

/** True when the body has text once markup is removed. */
const hasReadableText = (content: string): boolean =>
  DOMPurify.sanitize(content, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] })
    .replace(/&nbsp;/gi, ' ')
    .trim() !== '';

/**
 * True for a YouTube video post with no readable body. Readability has nothing
 * to extract from these. The source link must also be YouTube: an ordinary
 * article can carry a YouTube enclosure and still be readable.
 */
export const isVideoOnlyArticle = (
  article: { content: string; link?: string; enclosures?: MediaEnclosure[] }
): boolean =>
  !hasReadableText(article.content) &&
  youtubeVideoId(article.link ?? '') !== null &&
  (article.enclosures ?? []).some(enclosure =>
    Boolean(enclosure.youtube_id || youtubeVideoId(enclosure.content_url))
  );

/** YouTube ids to inline, excluding duplicates and videos already in the body. */
export const youtubeEnclosureIds = (
  article: ArticleMediaFlags & { content: string; enclosures?: MediaEnclosure[] }
): string[] => {
  if (!canInlineMedia(article)) return [];

  const ids: string[] = [];

  for (const enclosure of article.enclosures ?? []) {
    const id = enclosure.youtube_id || youtubeVideoId(enclosure.content_url);
    if (id && !ids.includes(id) && !contentHasYoutubeIframe(article.content, id)) {
      ids.push(id);
    }
  }

  return ids;
};
