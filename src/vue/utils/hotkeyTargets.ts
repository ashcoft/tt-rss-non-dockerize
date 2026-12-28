/**
 * Targets the article hotkeys act on, kept out of App.vue so they can be
 * tested without mounting the shell.
 */

/** Which pane the scroll/page hotkeys drive. */
export type ScrollPane = 'headlines' | 'article';

/** What moving the keyboard cursor needs from the app. */
export interface CursorMove {
  /** Row the cursor sat on before the move, if any. */
  cursorId: number | null;
  /** Moves the cursor and returns the row it now sits on (null at the ends). */
  moveCursor: (delta: number) => { id: number } | null;
  /** Opens the row under the cursor in the reader pane. */
  openCursor: () => void;
  /** Combined mode lists the articles inline, so moving expands a row. */
  combined: boolean;
}

/**
 * Ids a toggle hotkey (`s`, `S`, `u`) applies to.
 *
 * Mirrors the legacy `selectionToggle*` actions: the selected rows win, and
 * with no selection the article under the cursor is the target.
 */
export function hotkeyArticleIds(selectedIds: Iterable<number>, cursorId: number | null): number[] {
  const selected = [...selectedIds];
  if (selected.length > 0) return selected;
  return cursorId === null ? [] : [cursorId];
}

/**
 * Pane the scroll/page hotkeys drive.
 *
 * Outside combined mode the reading pane carries the article, so scrolling
 * belongs there; combined mode scrolls the headline list.
 */
export function scrollPaneFor(combined: boolean, hasArticle: boolean): ScrollPane {
  return combined || !hasArticle ? 'headlines' : 'article';
}

/**
 * Move the keyboard cursor by `delta` rows.
 *
 * Outside combined mode the reader pane follows the cursor, as the legacy
 * `Headlines.move()` did through `Article.view()`: opening the row is what
 * marks it read, so a bare cursor move would leave the article unread.
 *
 * Returns whether the move opened an article.
 */
export function moveCursorAndOpen(move: CursorMove, delta: number): boolean {
  const next = move.moveCursor(delta);
  // The store clamps at the ends of the list; a clamped move must not reopen
  // the row, which would mark a deliberately unread article read again.
  if (next === null || next.id === move.cursorId) return false;
  if (move.combined) return false;

  move.openCursor();
  return true;
}
