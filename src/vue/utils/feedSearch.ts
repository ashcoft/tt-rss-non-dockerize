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
  query: string | null | undefined,
  categoryTitle = ''
): boolean {
  const needle = (query ?? '').trim().toLowerCase();
  if (!needle) return true;

  return [feed.title, feed.feed_url, feed.site_url, categoryTitle]
    .some(value => (value ?? '').toLowerCase().includes(needle));
}

export function filterFeedsByQuery<T extends SearchableFeed>(
  feeds: readonly T[],
  query: string | null | undefined,
  keepId: number | null,
  categoryTitleFor?: (feed: T) => string
): T[] {
  const needle = (query ?? '').trim().toLowerCase();
  if (!needle) return [...feeds];

  const matched = feeds.filter(feed =>
    feedMatchesQuery(feed, needle, categoryTitleFor?.(feed) ?? ''));

  const selected = keepId === null ? undefined : feeds.find(feed => feed.id === keepId);
  return selected && !matched.some(feed => feed.id === selected.id)
    ? [selected, ...matched]
    : matched;
}

export interface SearchableFeedGroup<T extends SearchableFeed> {
  key: string;
  title: string;
  feeds: T[];
  depth: number;
  count: number;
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

  // `count` is the subtree count, not just the direct matches. Recompute it
  // from the retained groups so a parent header stays consistent when both it
  // and one of its children have matching feeds.
  for (let i = 0; i < result.length; i++) {
    let count = result[i].feeds.length;
    for (let j = i + 1; j < result.length && result[j].depth > result[i].depth; j++) {
      count += result[j].feeds.length;
    }
    result[i] = { ...result[i], count };
  }

  return result;
}
