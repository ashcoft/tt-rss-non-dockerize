/**
 * Small, testable pieces of headline navigation shared with App.vue.
 */

export interface NextUnreadGuard {
  /** Reserve the next-unread action; false while one is in flight or cooling down. */
  tryAcquire(now?: number): boolean;
  /** Release the guard when navigation finishes or the view changes. */
  release(): void;
}

/**
 * Prevents a swipe and its follow-up click from advancing two feeds, while a
 * failsafe timer releases the guard if the feed load stalls.
 */
export function createNextUnreadGuard(
  cooldownMs = 500,
  failsafeMs = 2000
): NextUnreadGuard {
  let inFlight = false;
  let readyAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const release = () => {
    inFlight = false;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const tryAcquire = (now = Date.now()) => {
    if (inFlight || now < readyAt) return false;

    inFlight = true;
    readyAt = now + cooldownMs;
    timer = setTimeout(release, failsafeMs);
    return true;
  };

  return { tryAcquire, release };
}

/** Keep the reload action when a reload attempt failed. */
export function restoreReloadAction(store: {
  firstIdChanged: boolean;
  error: string | null;
}): void {
  if (store.error) store.firstIdChanged = true;
}

export interface NextUnreadReadiness {
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  firstIdChanged: boolean;
  /** Number of rows currently rendered in the list. */
  headlineCount: number;
  /** The end-of-list action is visible at the bottom of the scroll container. */
  linkVisible: boolean;
  /** The touch started on the end-of-list action, not on a headline row. */
  startInEndRegion: boolean;
}

/**
 * Whether a swipe may advance to the next unread feed.
 *
 * A short list (one article) keeps the end link on screen, so checking only
 * "the link is visible" made a normal upward scroll jump to another feed. With
 * rows on screen the gesture must start on the end affordance itself; an empty
 * list has nothing to scroll, so its end link is the whole view.
 */
export function canAdvanceToNextUnread(state: NextUnreadReadiness): boolean {
  if (state.hasMore || state.loading || state.loadingMore || state.firstIdChanged) {
    return false;
  }
  if (!state.linkVisible) return false;
  if (state.headlineCount > 0 && !state.startInEndRegion) return false;
  return true;
}
