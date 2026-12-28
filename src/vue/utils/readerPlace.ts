/**
 * Where the reader is: the view they are looking at and the row they were on.
 * Kept out of App.vue so the guards around a reload can be tested without
 * mounting the shell.
 */

/** The feed and mode a reload must not cross. */
export function viewKey(feedId: number | string | null, isCat: boolean, allFeedId: number): string {
  return `${feedId ?? allFeedId}:${isCat ? 1 : 0}`;
}

/**
 * Rows the cursor may return to after a reload, best first.
 *
 * The cursor row is the reader's position in both modes (combined mode expands
 * rows without opening them, and `n`/`p` move without opening either), so it
 * wins; the article in the pane is only a fallback for a cursor that is gone.
 */
export function cursorRestoreCandidates(place: {
  cursorId: number | null;
  articleId: number | null;
}): number[] {
  return [place.cursorId, place.articleId].filter((id): id is number => id !== null);
}

/** Overlapping opens settle out of order: only the article still on screen counts. */
export function shouldAnnounceArticle(openedId: number, selectedArticleId: number | null): boolean {
  return selectedArticleId === openedId;
}
