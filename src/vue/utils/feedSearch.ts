/**
 * Live feed search shared by the Preferences feed pickers and the maintenance
 * list. Matching starts at the first character so the list narrows while the
 * user types, and the current selection is kept visible even when it stops
 * matching.
 */

export interface SearchableFeed {
  id: number;
  title: string;
  feed_url?: string;
  site_url?: string;
}

export function feedMatchesQuery(
  feed: SearchableFeed,
  query: string,
  categoryTitle = ''
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;

  return [feed.title, feed.feed_url, feed.site_url, categoryTitle]
    .some(value => (value ?? '').toLowerCase().includes(needle));
}

export function filterFeedsByQuery<T extends SearchableFeed>(
  feeds: readonly T[],
  query: string,
  keepId: number | null,
  categoryTitleFor?: (feed: T) => string
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...feeds];

  const matched = feeds.filter(feed =>
    feedMatchesQuery(feed, needle, categoryTitleFor?.(feed) ?? ''));

  const selected = keepId === null ? undefined : feeds.find(feed => feed.id === keepId);
  return selected && !matched.some(feed => feed.id === selected.id)
    ? [selected, ...matched]
    : matched;
}
