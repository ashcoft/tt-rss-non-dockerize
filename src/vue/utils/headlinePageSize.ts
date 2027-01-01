/**
 * Headline page size, shared between the store that learns it and the store that
 * paginates with it.
 *
 * Feeds/view and the init-params payload both clamp the user's preference on the
 * server; this module holds the result so the headlines store compares what came
 * back against the size the server actually used. A constant there would drift
 * from the preference the moment anyone changed it.
 */

import { ref } from 'vue';

/**
 * Bounds for the headline page size.
 *
 * These mirror Feeds::HEADLINE_PAGE_SIZE_* on the server.
 */
export const HEADLINE_PAGE_SIZE_DEFAULT = 30;
export const HEADLINE_PAGE_SIZE_MIN = 10;
export const HEADLINE_PAGE_SIZE_MAX = 200;

/**
 * Clamp a page size into the range the server supports.
 *
 * Unset or nonsensical values fall back to the default rather than to the nearest
 * bound, matching Feeds::clamp_headline_page_size(), so a broken preference cannot
 * make the client expect a page the server will never send.
 */
export function clampHeadlinePageSize(limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) return HEADLINE_PAGE_SIZE_DEFAULT;

  return Math.max(HEADLINE_PAGE_SIZE_MIN, Math.min(HEADLINE_PAGE_SIZE_MAX, Math.trunc(limit)));
}

/** Rows per headline page, as the server will serve them to this user. */
export const headlinePageSize = ref(HEADLINE_PAGE_SIZE_DEFAULT);

/** Apply a page size that came from the server, clamped to the supported range. */
export function setHeadlinePageSize(limit: number): void {
  headlinePageSize.value = clampHeadlinePageSize(limit);
}
