/**
 * Motion for a feed switch.
 *
 * The legacy client cut straight to the next feed: it set `scrollTop = 0` and
 * toggled `smooth-scroll` off so the reset could not animate. The Vue list
 * keeps that instant offset reset (a swipe's momentum has to be neutralised,
 * see `pinScrollToTop`) but animates the rows it lands on, so the reader can
 * tell the list belongs to another feed instead of seeing the same list
 * silently swapped.
 */

export type FeedSwitchDirection = -1 | 0 | 1;

/**
 * Class that animates the incoming list.
 *
 * `next` enters from below, `prev` from above, and 0 returns nothing so an
 * ordinary reload keeps the plain entrance.
 */
export function feedSwitchClass(direction: number): string {
  if (direction > 0) return 'feed-switch-next';
  if (direction < 0) return 'feed-switch-prev';
  return '';
}

/**
 * Whether a navigation carries a switch: a direction and a feed to land on.
 *
 * A direction without a target cannot be compared against the list later, so
 * it is dropped here rather than animating whatever happens to arrive next.
 */
export function isFeedSwitchTarget(
  direction: number,
  feedId: number | string | null | undefined
): boolean {
  return direction !== 0 && feedId !== null && feedId !== undefined;
}

/**
 * Direction of the feed change an action causes, or 0 when it stays inside the
 * current feed.
 *
 * Only feed navigation animates. Paging, reloading, search and opening an
 * article all keep the reader's place, so they must not slide the list.
 */
export function feedSwitchDirectionForAction(action: string): FeedSwitchDirection {
  switch (action) {
    case 'next_feed':
    case 'next_unread_feed':
      return 1;
    case 'prev_feed':
    case 'prev_unread_feed':
      return -1;
    default:
      return 0;
  }
}
