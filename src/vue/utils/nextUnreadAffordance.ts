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

const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

/** 0 below `from`, 1 above `to`, linear in between. */
const ramp = (value: number, from: number, to: number): number =>
  to <= from ? (value >= to ? 1 : 0) : clamp01((value - from) / (to - from));

/** Pull at which the resting line starts and finishes leaving. */
export const REST_FADE_FROM = 0.3;
export const REST_FADE_TO = 0.5;

/** Pull at which the swipe line starts and finishes arriving. */
export const SWIPE_FADE_FROM = 0.45;
export const SWIPE_FADE_TO = 0.65;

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

/**
 * Split of the pill's copy between its resting line and its swipe line.
 *
 * The pill used to own a single line that faded out as the swipe committed, so
 * at the moment the gesture was about to work the offer was nearly blank. The
 * copy swaps instead: the resting line gives way to the line that names the
 * gesture, and the pill keeps telling the reader what the next movement does.
 *
 * The two ramps are offset rather than mirrored. A plain crossfade puts both
 * lines at half strength in the same spot, which reads as one smeared sentence;
 * here the resting line is gone before the swipe line is halfway in, so only a
 * narrow band of the pull shows both, and neither is ever at full strength
 * alongside the other.
 */
export function labelSwap(pull: number): { rest: number; swipe: number } {
  const t = clamp01(pull);
  return {
    rest: 1 - ramp(t, REST_FADE_FROM, REST_FADE_TO),
    swipe: ramp(t, SWIPE_FADE_FROM, SWIPE_FADE_TO),
  };
}
