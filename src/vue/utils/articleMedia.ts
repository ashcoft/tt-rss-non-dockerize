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

/** Video enclosures may still inline when per-feed image hiding is on. */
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

  for (const enclosure of article.enclosures ?? []) {
    const id = enclosure.youtube_id || youtubeVideoId(enclosure.content_url);
    if (id && !ids.includes(id) && !contentHasYoutubeIframe(article.content, id)) {
      ids.push(id);
    }
  }

  return ids;
};
