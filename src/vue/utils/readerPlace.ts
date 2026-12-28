/**
 * Where the reader is: the view they are looking at and the row they were on.
 * Kept out of App.vue so the guards around a reload can be tested without
 * mounting the shell.
 */

/** The feed and mode a reload must not cross. */
export function viewKey(feedId: number | null, isCat: boolean, allFeedId: number): string {
  return `${feedId ?? allFeedId}:${isCat ? 1 : 0}`;
}

/**
 * Rows the cursor may return to after a reload, best first.
 *
 * Three-panel mode can keep an article open after a toolbar refresh reset the
 * cursor, so the pane wins there. Combined mode expands rows without opening
 * them, so the cursor row is the reader's place.
 */
export function cursorRestoreCandidates(place: {
  combined: boolean;
  cursorId: number | null;
  articleId: number | null;
}): number[] {
  const ordered = place.combined ? [place.cursorId, place.articleId] : [place.articleId, place.cursorId];
  return ordered.filter((id): id is number => id !== null);
}

/** Overlapping opens settle out of order: only the article still on screen counts. */
export function shouldAnnounceArticle(openedId: number, selectedArticleId: number | null): boolean {
  return selectedArticleId === openedId;
}
