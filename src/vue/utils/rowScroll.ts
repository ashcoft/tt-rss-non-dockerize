/**
 * Scroll arithmetic for the headline list, kept out of the component so the
 * keyboard-cursor behaviour can be tested without a DOM.
 */

export interface RowScrollInput {
  /** Viewport offset of the scrolling container. */
  containerTop: number;
  containerHeight: number;
  /** Viewport offset of the row. */
  rowTop: number;
  rowHeight: number;
}

/** Context left between the row and the edge it is brought in from. */
const MAX_MARGIN = 48;

/**
 * Pixels to add to the container's `scrollTop` so the row sits fully inside it,
 * or null when it already does.
 *
 * A row is revealed by the smallest move that brings it in from the edge it
 * crossed, plus a little context, so stepping through the list never jumps a
 * page at a time.
 */
export function rowScrollOffset(input: RowScrollInput): number | null {
  const { containerTop, containerHeight, rowTop, rowHeight } = input;
  const containerBottom = containerTop + containerHeight;
  const rowBottom = rowTop + rowHeight;

  // A row taller than the viewport cannot be shown whole; aligning its top is
  // all that keeps the cursor in sight.
  if (rowHeight >= containerHeight) return rowTop === containerTop ? null : rowTop - containerTop;

  const margin = Math.min(MAX_MARGIN, containerHeight - rowHeight);

  if (rowTop < containerTop) return rowTop - containerTop - margin;
  if (rowBottom > containerBottom) return rowBottom - containerBottom + margin;
  return null;
}
