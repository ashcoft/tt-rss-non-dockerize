/** Visual status helpers shared by the feed maintenance list. */

export interface FeedStatus {
  id: number;
  error?: string;
}

/** Yellow that stays readable on the light and dark Vuetify palettes. */
export function inactiveFeedColor(isDark: boolean): string {
  return isDark ? '#e6c84f' : '#8a6d00';
}

/**
 * An inactive feed is marked yellow, but an update error is the stronger
 * signal and keeps the row red.
 */
export function isInactiveFeed(feed: FeedStatus, inactiveIds: ReadonlySet<number>): boolean {
  return !feed.error && inactiveIds.has(feed.id);
}
