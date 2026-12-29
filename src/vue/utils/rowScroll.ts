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

/** Context kept above a row the cursor walked down into. */
const MAX_MARGIN = 48;

/**
 * Pixels to add to the container's `scrollTop` so the row sits fully inside it,
 * or null when it already does.
 */
export function rowScrollOffset(input: RowScrollInput): number | null {
  const { containerTop, containerHeight, rowTop, rowHeight } = input;
  if (rowTop >= containerTop && rowTop + rowHeight <= containerTop + containerHeight) return null;

  // A row taller than the viewport has no margin to spare: aligning its top is
  // all that keeps the cursor in sight.
  const margin = Math.min(MAX_MARGIN, Math.max(0, (containerHeight - rowHeight) / 4));
  return rowTop - containerTop - margin;
}
