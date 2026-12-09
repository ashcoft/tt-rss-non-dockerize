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
  unread?: number;
}

export function feedMatchesQuery(
  feed: SearchableFeed,
  query: string | null | undefined,
  categoryTitle = ''
): boolean {
  const needle = (query ?? '').trim().toLowerCase();
  if (!needle) return true;

  return [feed.title, feed.feed_url, feed.site_url, categoryTitle]
    .some(value => (value ?? '').toLowerCase().includes(needle));
}

/**
 * Vuetify autocomplete calls the custom filter with its internal item, whose
 * original feed is under `raw`. Keep the selected feed visible even when the
 * query no longer matches it.
 */
export function feedAutocompleteMatches<T extends SearchableFeed>(
  _value: unknown,
  query: string | null | undefined,
  item: { raw?: T } | undefined,
  selectedId: number | null,
  categoryTitleFor?: (feed: T) => string
): boolean {
  const feed = item?.raw;
  if (!feed) return false;
  if (feed.id === selectedId) return true;
  return feedMatchesQuery(feed, query, categoryTitleFor?.(feed) ?? '');
}

export interface SearchableFeedGroup<T extends SearchableFeed> {
  key: string;
  title: string;
  feeds: T[];
  depth: number;
  count: number;
  /** Preserved through filtering so the header can show an unread badge. */
  unread?: number;
}

/**
 * Filter the maintenance tree. A category-name match keeps the category and
 * its whole subtree; a feed match keeps only the matching feeds in that group.
 * Groups stay in tree order so `hiddenByCollapsedAncestor` can still see the
 * real hierarchy.
 */
export function filterFeedGroupsByQuery<T extends SearchableFeed>(
  groups: readonly SearchableFeedGroup<T>[],
  query: string | null | undefined,
  categoryTitleFor?: (feed: T) => string
): SearchableFeedGroup<T>[] {
  const needle = (query ?? '').trim().toLowerCase();
  if (!needle) return [...groups];

  const result: SearchableFeedGroup<T>[] = [];
  // Depth of a matched category whose descendants are all included.
  let includeSubtreeDepth: number | null = null;

  for (const group of groups) {
    if (includeSubtreeDepth !== null) {
      if (group.depth > includeSubtreeDepth) {
        result.push(group);
        continue;
      }
      includeSubtreeDepth = null;
    }

    if (group.title.toLowerCase().includes(needle)) {
      result.push(group);
      includeSubtreeDepth = group.depth;
      continue;
    }

    const feeds = group.feeds.filter(feed =>
      feedMatchesQuery(feed, needle, categoryTitleFor?.(feed) ?? ''));
    if (feeds.length > 0) {
      result.push({ ...group, feeds, count: feeds.length });
    }
  }

  // `count` and `unread` describe the retained subtree, not just the direct
  // matches. Recompute both so a parent header stays consistent when only
  // some of its feeds match the search.
  const unreadOf = (feeds: readonly T[]): number =>
    feeds.reduce((total, feed) => total + (feed.unread ?? 0), 0);

  return result.map((group, index) => {
    let count = group.feeds.length;
    let unread = unreadOf(group.feeds);

    for (const descendant of result.slice(index + 1)) {
      if (descendant.depth <= group.depth) break;
      count += descendant.feeds.length;
      unread += unreadOf(descendant.feeds);
    }

    return { ...group, count, unread };
  });
}
