/**
 * Geometry helpers for the draggable pane splitters.
 *
 * Kept free of DOM access so the clamping and keyboard rules can be tested
 * without a browser.
 */

export interface PaneBounds {
  min: number;
  max: number;
}

/**
 * Clamp a pane size to the allowed range. `NaN` means "no stored size" and
 * falls back to the minimum; infinities clamp to the matching bound.
 */
export function clampPaneSize(size: number, { min, max }: PaneBounds): number {
  const ceiling = Math.max(min, max);
  if (Number.isNaN(size)) return Math.round(min);
  return Math.round(Math.min(Math.max(size, min), ceiling));
}

/**
 * New size for a key press on a focused splitter handle, or `null` when the key
 * is not a resize key. Shift makes the step coarser, as in the legacy client.
 */
export function keyboardPaneSize(
  current: number,
  key: string,
  shiftKey: boolean,
  bounds: PaneBounds,
  orientation: 'vertical' | 'horizontal',
): number | null {
  const step = shiftKey ? 64 : 16;

  if (key === 'Home') return clampPaneSize(bounds.min, bounds);
  if (key === 'End') return clampPaneSize(bounds.max, bounds);

  // A vertical splitter (side by side) moves with left/right; a horizontal one
  // (stacked) grows upwards, so ArrowUp increases the size.
  if (orientation === 'vertical') {
    if (key === 'ArrowLeft') return clampPaneSize(current - step, bounds);
    if (key === 'ArrowRight') return clampPaneSize(current + step, bounds);
    return null;
  }

  if (key === 'ArrowUp') return clampPaneSize(current + step, bounds);
  if (key === 'ArrowDown') return clampPaneSize(current - step, bounds);
  return null;
}
