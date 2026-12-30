/**
 * Scroll-linked presentation for the end-of-list "next unread" affordance.
 *
 * The pill used to appear at full strength the moment the list rendered, so the
 * only thing that changed while the reader scrolled was the list itself. On a
 * phone the swipe that opens the next feed has to be discoverable from the list,
 * so the pill fades in as the end of the list comes into reach and dissolves
 * while the swipe commits. The maths lives here so the curve can be tested
 * without a browser.
 */

/** Distance in CSS pixels over which the pill fades in as it comes into reach. */
export const APPROACH_RANGE_PX = 240;

/** Opacity of the pill while the end of the list is still out of reach. */
export const RESTING_OPACITY = 0.15;

/** Share of the label the commit gesture erases at full pull. */
export const LABEL_FADE = 0.85;

const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

/**
 * 0 while the pill is out of reach, 1 once its top edge reaches the fold.
 * `distancePx` is the gap between the pill and the bottom of the scroll
 * container, so negative values (already visible) count as fully approached.
 */
export function approachProgress(
  distancePx: number,
  range: number = APPROACH_RANGE_PX
): number {
  if (!Number.isFinite(distancePx)) return 0;
  if (range <= 0) return distancePx <= 0 ? 1 : 0;
  return clamp01(1 - distancePx / range);
}

/** Opacity of the pill for a given approach progress. */
export function affordanceOpacity(approach: number): number {
  return RESTING_OPACITY + (1 - RESTING_OPACITY) * clamp01(approach);
}

/** Label opacity as the swipe commits: solid at rest, transparent at full pull. */
export function labelOpacity(pull: number): number {
  return clamp01(1 - LABEL_FADE * clamp01(pull));
}
