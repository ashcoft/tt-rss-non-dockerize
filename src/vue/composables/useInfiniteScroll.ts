/**
 * Infinite Scroll Composable
 * Handles loading more content when scrolling to bottom
 *
 * The trigger is based on remaining article count (not pixel distance),
 * so loading starts when only N articles are left below the viewport,
 * regardless of screen size or article height.
 *
 * A ResizeObserver re-checks when the container size changes (window
 * resize, sidebar collapse/expand) so loading doesn't stall while
 * scrolling is idle.
 *
 * Scroll handling measures remaining articles on every scroll event;
 * callers should keep getRemaining cheap (e.g. count DOM nodes).
 */

import { ref, onUnmounted, type Ref } from 'vue';

export interface UseInfiniteScrollOptions {
  /** Number of remaining articles below the viewport that triggers load-more. */
  threshold?: number;
  /** Function returning the number of articles below the viewport (required). */
  getRemaining: () => number;
  onLoadMore: () => Promise<void> | void;
  /** Called on every scroll event, before the load-more check. */
  onScroll?: () => void;
  onError?: (error: unknown) => void;
  enabled?: Ref<boolean>;
}

export function useInfiniteScroll(options: UseInfiniteScrollOptions) {
  const {
    threshold = 8,
    getRemaining,
    onLoadMore,
    onScroll,
    onError,
    enabled = ref(true),
  } = options;

  const loading = ref(false);
  let container: HTMLElement | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let scrollFrame: number | null = null;

  /** Re-check whether to load more based on remaining article count. */
  const checkNow = () => {
    if (!enabled.value || loading.value) return;

    const remainingArticles = getRemaining();

    if (remainingArticles <= threshold) {
      loading.value = true;
      Promise.resolve().then(onLoadMore)
        .catch((err) => {
          onError?.(err);
        })
        .finally(() => {
          loading.value = false;
        });
    }
  };

  /** Throttled scroll handler: at most one check per animation frame. */
  const handleScroll = () => {
    onScroll?.();
    if (scrollFrame !== null) return;
    if (typeof requestAnimationFrame !== 'undefined') {
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = null;
        checkNow();
      });
    } else {
      checkNow();
    }
  };

  const cleanup = () => {
    if (scrollFrame !== null) {
      if (typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(scrollFrame);
      }
      scrollFrame = null;
    }
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (container) {
      container.removeEventListener('scroll', handleScroll);
      container = null;
    }
  };

  const setupScrollListener = (el: HTMLElement) => {
    cleanup();
    container = el;
    el.addEventListener('scroll', handleScroll);

    // Re-check when the container size changes (window resize, sidebar
    // collapse/expand, font/theme change) so loading doesn't stall while
    // scrolling is idle.
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        checkNow();
      });
      resizeObserver.observe(el);
    }
  };

  onUnmounted(cleanup);

  return {
    loading,
    setupScrollListener,
    checkNow,
  };
}

export default useInfiniteScroll;
