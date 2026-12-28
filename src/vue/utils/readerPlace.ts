/**
 * Where the reader is: the view they are looking at and the row they were on.
 * Kept out of App.vue so the guards around a reload can be tested without
 * mounting the shell.
 */

/** The feed and mode a reload must not cross. */
export function viewKey(feedId: number | string | null, isCat: boolean, allFeedId: number): string {
  return `${feedId ?? allFeedId}:${isCat ? 1 : 0}`;
}

/** Overlapping opens settle out of order: only the article still on screen counts. */
export function shouldAnnounceArticle(openedId: number, selectedArticleId: number | null): boolean {
  return selectedArticleId === openedId;
}
