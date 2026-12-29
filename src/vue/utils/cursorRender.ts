/**
 * Runs the reading pane for the row the keyboard cursor stopped on.
 *
 * Holding an arrow key moves the cursor every ~30 ms, and every article it
 * passes costs a sanitize, a DOM swap and the plugin hooks. The list follows the
 * cursor immediately; the pane only has to show the row the cursor rests on, so
 * a burst of moves is coalesced into one render.
 */

/** How long the cursor has to sit still before the pane follows it. */
export const CURSOR_RENDER_SETTLE_MS = 60;

type TimerHandle = ReturnType<typeof setTimeout>;

export interface CursorRenderOptions {
  /** Quiet period before the render runs. */
  settleMs?: number;
  setTimer?: (callback: () => void, ms: number) => TimerHandle;
  clearTimer?: (handle: TimerHandle) => void;
}

export interface CursorRenderScheduler {
  /** Point the pane at `articleId` once the moves stop. */
  request: (articleId: number) => void;
  /** Render now instead of waiting, for an action that needs the pane current. */
  flush: () => void;
  /** Drop a render that has not run yet, e.g. when the feed changes under it. */
  cancel: () => void;
  /** Whether a render is still waiting for the cursor to settle. */
  pending: () => boolean;
}

export function createCursorRenderScheduler(
  render: (articleId: number) => void,
  options: CursorRenderOptions = {}
): CursorRenderScheduler {
  const settleMs = options.settleMs ?? CURSOR_RENDER_SETTLE_MS;
  const setTimer = options.setTimer ?? ((callback: () => void, ms: number) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((pending: TimerHandle) => {
    clearTimeout(pending);
  });

  let handle: TimerHandle | null = null;
  let target: number | null = null;

  const flush = (): void => {
    if (handle !== null) clearTimer(handle);
    handle = null;
    const articleId = target;
    target = null;
    if (articleId !== null) render(articleId);
  };

  return {
    request(articleId: number): void {
      target = articleId;
      if (handle !== null) clearTimer(handle);
      handle = setTimer(flush, settleMs);
    },
    flush,
    cancel(): void {
      if (handle !== null) clearTimer(handle);
      handle = null;
      target = null;
    },
    pending(): boolean {
      return handle !== null;
    },
  };
}
