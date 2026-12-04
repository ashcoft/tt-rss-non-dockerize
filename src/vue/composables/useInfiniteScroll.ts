/**
 * Infinite Scroll Composable
 * Handles loading more content when scrolling to bottom
 */

import { ref, onUnmounted, type Ref } from 'vue';

export interface UseInfiniteScrollOptions {
  threshold?: number;
  onLoadMore: () => Promise<void> | void;
  /** Called on every scroll event, before the load-more check. */
  onScroll?: () => void;
  onError?: (error: unknown) => void;
  enabled?: Ref<boolean>;
}

export function useInfiniteScroll(options: UseInfiniteScrollOptions) {
  const { threshold = 400, onLoadMore, onScroll, onError, enabled = ref(true) } = options;
  
  const loading = ref(false);
  const container = ref<HTMLElement | null>(null);

  /** Re-check the current distance from the bottom without a scroll event. */
  const checkNow = () => {
    if (!container.value || !enabled.value || loading.value) return;

    const { scrollTop, scrollHeight, clientHeight } = container.value;
    const distanceFromBottom = scrollHeight - scrollTop - clientHeight;

    if (distanceFromBottom < threshold) {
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

  const handleScroll = () => {
    onScroll?.();
    checkNow();
  };

  const cleanup = () => {
    if (container.value) {
      container.value.removeEventListener('scroll', handleScroll);
      container.value = null;
    }
  };

  const setupScrollListener = (el: HTMLElement) => {
    cleanup();
    container.value = el;
    el.addEventListener('scroll', handleScroll);
  };

  onUnmounted(cleanup);

  return {
    loading,
    setupScrollListener,
    checkNow,
  };
}

export default useInfiniteScroll;
