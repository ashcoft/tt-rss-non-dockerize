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
