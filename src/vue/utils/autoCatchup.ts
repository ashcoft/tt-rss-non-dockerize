/** Catch-up rule for CDM_AUTO_CATCHUP, shared by the list component and its tests. */

/** One observed headline row, reduced to what the catch-up rule needs. */
export interface AutoCatchupRow {
  /** Headline id, or NaN when the row carries none. */
  id: number;
  /** True while the row is inside the reading viewport. */
  isIntersecting: boolean;
  /** True once the row has been inside the viewport since the list was rendered. */
  wasVisible: boolean;
  /** Height of the row's box; 0 when the row is not rendered. */
  height: number;
  /** Bottom edge of the row, relative to the reading viewport. */
  bottom: number;
  /** True when the row already renders as read. */
  isRead: boolean;
}

/**
 * Ids of the rows that scrolled past the top of the reading list and should be
 * marked read.
 *
 * Two cases look like "scrolled past" but are not:
 *
 * - A row that leaves the DOM reports an empty box. Replacing the list swaps
 *   the rows for the loading state, so every observed row unmounts at once
 *   with `height: 0` and `bottom: 0`.
 * - A row that is inserted above the viewport — a reload keeps the scroll
 *   position, and a moved feed changes which articles the view holds — was
 *   never read by anyone.
 *
 * Both marked the first unread articles of the previous view read, which is
 * what showed up after moving a feed to another category. So a row counts only
 * once it has actually been inside the viewport.
 */
export function catchUpIds(rows: readonly AutoCatchupRow[], rootTop: number): number[] {
  const ids: number[] = [];

  for (const row of rows) {
    if (row.isRead || row.isIntersecting) continue;
    if (!row.wasVisible) continue;
    if (!(row.height > 0)) continue;
    if (!(row.bottom <= rootTop)) continue;
    if (!Number.isFinite(row.id)) continue;
    ids.push(row.id);
  }

  return ids;
}
