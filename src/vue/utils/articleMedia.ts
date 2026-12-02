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

/** Video enclosures may still inline when per-feed image hiding is on.
 *  `enclosuresCanInline` is already false when bw_limit or STRIP_IMAGES is set. */
export const canInlineVideo = (article: ArticleMediaFlags): boolean =>
  article.enclosuresCanInline === true;

/** Whether the reader's settings disable media entirely; missing flags fail closed. */
export const mediaDisabled = (article: ArticleMediaFlags): boolean =>
  article.enclosuresMediaDisabled !== false;

/** YouTube ids to inline, excluding duplicates and videos already in the body. */
export const youtubeEnclosureIds = (
  article: ArticleMediaFlags & { content: string; enclosures?: MediaEnclosure[] }
): string[] => {
  if (!canInlineVideo(article)) return [];

  const ids: string[] = [];
  // A body iframe only replaces the enclosure player when the sanitizer keeps
  // it; with media disabled it is stripped, so the enclosure must remain.
  const bodyRendersVideo = !mediaDisabled(article);

  for (const enclosure of article.enclosures ?? []) {
    const id = enclosure.youtube_id || youtubeVideoId(enclosure.content_url);
    const inBody = id !== null && bodyRendersVideo && contentHasYoutubeIframe(article.content, id);
    if (id && !ids.includes(id) && !inBody) {
      ids.push(id);
    }
  }

  return ids;
};
