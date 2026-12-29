/**
 * Cache of sanitized article bodies.
 *
 * DOMPurify on a long article is the most expensive step of the reading pane,
 * and walking the list with the keyboard reopens rows that were rendered
 * moments before. The cache is keyed by article id and only reused while the
 * body and the media setting are the same, so a refreshed or re-fetched article
 * is sanitized again.
 */

export interface SanitizeCacheEntry<T> {
  body: string;
  /** Headline the body was compared against when the entry was built. */
  title: string;
  /** Whether inline media was removed when the entry was built. */
  mediaOff: boolean;
  value: T;
}

export interface SanitizeCache<T> {
  /** Cached value, or the result of `compute` stored under the article id. */
  get: (id: number, body: string, title: string, mediaOff: boolean, compute: () => T) => T;
  /** Dropped entries, e.g. when a full-text plugin replaces the body. */
  forget: (id: number) => void;
  readonly size: number;
}

export const SANITIZE_CACHE_LIMIT = 24;

export function createSanitizeCache<T>(limit = SANITIZE_CACHE_LIMIT): SanitizeCache<T> {
  const entries = new Map<number, SanitizeCacheEntry<T>>();

  return {
    get(id, body, title, mediaOff, compute) {
      const cached = entries.get(id);
      if (cached && cached.body === body && cached.title === title && cached.mediaOff === mediaOff) {
        // Refresh the entry's position so the limit evicts the coldest article.
        entries.delete(id);
        entries.set(id, cached);
        return cached.value;
      }

      const value = compute();
      entries.delete(id);
      entries.set(id, { body, title, mediaOff, value });
      if (entries.size > limit) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      return value;
    },
    forget(id) {
      entries.delete(id);
    },
    get size() {
      return entries.size;
    },
  };
}
