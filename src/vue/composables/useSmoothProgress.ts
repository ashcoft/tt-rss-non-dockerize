import { onUnmounted, ref, watch, type Ref } from 'vue';

export interface SmoothProgressOptions {
  /** Time in milliseconds to glide from the current value to a new target. */
  duration?: number;
  /** Easing curve; receives and returns a value between 0 and 1. */
  easing?: (progress: number) => number;
}

export interface SmoothProgress {
  /** Animated 0..100 value, safe to bind to a progress bar. */
  value: Ref<number>;
  /** Jump to a value without animating, e.g. for an already-finished update. */
  snapTo: (value: number) => void;
}

/** Clamp a raw backend value to the 0..100 range the progress bar expects. */
export const clampProgress = (value: number): number =>
  Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;

export const easeOutCubic = (progress: number): number =>
  1 - (1 - progress) ** 3;

/**
 * Value of an animation at `elapsed` milliseconds. Kept pure so the timing can
 * be tested without a browser frame loop.
 */
export const interpolateProgress = (
  from: number,
  to: number,
  elapsed: number,
  duration: number,
  easing: (progress: number) => number = easeOutCubic
): number => {
  if (duration <= 0) return to;

  const ratio = Math.min(1, Math.max(0, elapsed / duration));
  return ratio >= 1 ? to : from + (to - from) * easing(ratio);
};

/**
 * Glide a displayed progress value towards a target that the backend updates
 * in coarse stages. The updater reports 0, 5, 10, ... 100, so binding the raw
 * value makes the bar jump; animating it keeps the bar and its percentage
 * moving smoothly without ever running ahead of the latest reported value.
 */
export function useSmoothProgress(
  target: Ref<number>,
  options: SmoothProgressOptions = {}
): SmoothProgress {
  const requestedDuration = options.duration ?? 900;
  const baseDuration = Number.isFinite(requestedDuration)
    ? Math.max(0, requestedDuration)
    : 900;

  const reducedMotionQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  const prefersReducedMotion = ref(reducedMotionQuery?.matches ?? false);

  const easing = options.easing ?? easeOutCubic;

  type FrameHandle = number | ReturnType<typeof setTimeout>;
  const value = ref(clampProgress(target.value));
  let frame: FrameHandle | null = null;
  let activeDuration = 0;
  let from = value.value;
  let to = value.value;
  let startedAt = 0;

  const now = (): number =>
    typeof performance !== 'undefined' ? performance.now() : Date.now();

  const requestFrame = (callback: (time: number) => void): FrameHandle => {
    if (typeof requestAnimationFrame === 'function') {
      return requestAnimationFrame(callback);
    }
    return setTimeout(() => { callback(now()); }, 16);
  };

  const cancelFrame = (id: FrameHandle): void => {
    if (typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(id as number);
    } else {
      clearTimeout(id as ReturnType<typeof setTimeout>);
    }
  };

  const stop = (): void => {
    if (frame !== null) {
      cancelFrame(frame);
      frame = null;
    }
  };

  const onReducedMotionChange = (event: MediaQueryListEvent): void => {
    prefersReducedMotion.value = event.matches;
    if (event.matches) {
      // Finish any running animation immediately when the user asks for less motion.
      value.value = to;
      stop();
    }
  };
  reducedMotionQuery?.addEventListener?.('change', onReducedMotionChange);

  const tick = (time: number): void => {
    value.value = interpolateProgress(from, to, time - startedAt, activeDuration, easing);
    frame = value.value === to ? null : requestFrame(tick);
  };

  const animateTo = (next: number): void => {
    const goal = clampProgress(next);
    stop();

    // A new update starts at zero; snap down instead of sliding backwards.
    if (goal < value.value) {
      value.value = goal;
      from = to = goal;
      return;
    }

    from = value.value;
    to = goal;

    const duration = prefersReducedMotion.value ? 0 : baseDuration;
    if (from === to || duration === 0) {
      value.value = goal;
      return;
    }

    activeDuration = duration;
    startedAt = now();
    frame = requestFrame(tick);
  };

  const snapTo = (next: number): void => {
    stop();
    value.value = clampProgress(next);
    from = to = value.value;
  };

  const cleanup = (): void => {
    stop();
    reducedMotionQuery?.removeEventListener?.('change', onReducedMotionChange);
  };

  watch(target, animateTo);

  onUnmounted(cleanup);

  return { value, snapTo };
}
