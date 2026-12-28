/**
 * Keyboard shortcuts, driven by the backend's `RPC/get_hotkeys_map()` table.
 *
 * The backend map is plugin-merged (e.g. hotkeys_swap_jk), so the legacy
 * sequences are parsed here instead of being hardcoded. It also carries
 * keydown notation such as `*(33)` (Shift+PageUp) and mode-specific entries
 * like `{3}(38)` (three-panel Up).
 */

import { onMounted, onUnmounted } from 'vue';

/**
 * A value the shell reads lazily: the backend table arrives after setup, so a
 * snapshot taken when the composable is installed would stay empty.
 */
type Deferred<T> = T | (() => T);

const resolveDeferred = <T>(value: Deferred<T> | undefined): T | undefined =>
  typeof value === 'function' ? (value as () => T)() : value;

export interface KeyboardShortcuts {
  onAction: (action: string) => void;
  /** Prefixes from the backend map; falls back to the legacy set. */
  prefixes?: Deferred<string[]>;
  /** Backend hotkey map (sequences already stripped of `|mnemonic`). */
  map?: Deferred<Record<string, string>>;
  /** Combined mode selects `{C}` entries instead of `{3}` ones. */
  isCombined?: () => boolean;
  /** False while the reader is behind the login form. */
  enabled?: () => boolean;
}

/** Fallback used before the backend map arrives, and by tests. */
const DEFAULT_PREFIXES = ['a', 'c', 'f', 'g'];

/*
 * The backend table is authoritative but not complete: the stock
 * `RPC::get_hotkeys_map()` has no Enter binding (only the Google Reader Keys
 * plugin adds one), so the legacy spellings stay underneath it.
 */

const DEFAULT_HOTKEYS: Record<string, string> = {
  k: 'next_feed',
  K: 'next_unread_feed',
  j: 'prev_feed',
  J: 'prev_unread_feed',
  n: 'next_article_noscroll',
  p: 'prev_article_noscroll',
  N: 'article_page_down',
  P: 'article_page_up',
  ArrowUp: 'prev_article',
  ArrowDown: 'next_article',
  // The backend spells the arrows `(38)`/`(40)`; the `_or_scroll` actions scroll
  // the inline list in combined mode and move the cursor everywhere else.
  '(38)': 'prev_article_or_scroll',
  '(40)': 'next_article_or_scroll',
  '(13)': 'open_article',
  Enter: 'open_article',
  '/': 'search_dialog',
  '\\': 'cancel_search',
  s: 'toggle_mark',
  S: 'toggle_publ',
  u: 'toggle_unread',
  T: 'edit_tags',
  o: 'open_in_new_window',
  'c p': 'catchup_below',
  'c n': 'catchup_above',
  'a W': 'toggle_widescreen',
  'a e': 'toggle_full_text',
  e: 'email_article',
  'a q': 'close_article',
  'a s': 'article_span_grid',
  'a a': 'select_all',
  'a u': 'select_unread',
  'a U': 'select_marked',
  'a p': 'select_published',
  'a i': 'select_invert',
  'a n': 'select_none',
  'f r': 'feed_refresh',
  'f a': 'feed_unhide_read',
  'f s': 'feed_subscribe',
  'f e': 'feed_edit',
  'f q': 'feed_catchup',
  'f x': 'feed_reverse',
  'f g': 'feed_toggle_vgroup',
  'f G': 'feed_toggle_grid',
  'f D': 'feed_debug_update',
  'f %': 'feed_debug_viewfeed',
  'f C': 'toggle_combined_mode',
  'f c': 'toggle_cdm_expanded',
  Q: 'catchup_all',
  x: 'cat_toggle_collapse',
  'g a': 'goto_all',
  'g f': 'goto_fresh',
  'g s': 'goto_marked',
  'g p': 'goto_published',
  'g r': 'goto_read',
  'g P': 'goto_prefs',
  r: 'select_article_cursor',
  'c l': 'create_label',
  'c f': 'create_filter',
  'c s': 'collapse_sidebar',
  '?': 'help_dialog',
};

/** Keydown-only keys, in the legacy `(keyCode)` notation. */
const KEY_CODES: Record<string, number> = {
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
  PageUp: 33,
  PageDown: 34,
  Enter: 13,
  Escape: 27,
  Insert: 45,
  Delete: 46,
  Home: 36,
  End: 35,
};

/** Legacy map spellings for keys whose DOM names differ. */
const KEY_NAMES: Record<string, string> = {
  ArrowLeft: 'Left',
  ArrowUp: 'Up',
  ArrowRight: 'Right',
  ArrowDown: 'Down',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
};

/** Keys a focused control owns; every other key still runs the shortcuts. */
const NATIVE_ACTIVATION_KEYS = new Set(['Enter', ' ']);
/** Controls that activate themselves with Enter/Space. */
const ACTIVATABLE_SELECTOR = 'button, a, [role="button"]';
/** Overlays that own the keyboard while they are open. */
const MODAL_SELECTOR = '.v-overlay--active, .v-dialog, [role="dialog"], [aria-modal="true"]';

/** True when the focused control owns the key: a text field, a select, or the
 * control's own activation key. */
function ignoredByTarget(event: KeyboardEvent): boolean {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return false;

  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return true;

  // A dialog owns the keyboard: the reader must not move its cursor (and mark
  // rows read) behind a modal that has focus.
  if (target.closest(MODAL_SELECTOR) !== null) return true;

  // A select owns its arrow keys.
  if (target.tagName === 'SELECT') return true;

  // Only the keys a control activates are skipped: clicking a toolbar or
  // headline button leaves focus on it, and the reading shortcuts must keep
  // working.
  return NATIVE_ACTIVATION_KEYS.has(event.key) && target.closest(ACTIVATABLE_SELECTOR) !== null;
}
/** Modifier prefix used by the legacy keydown notation. */
function modifierPrefix(event: KeyboardEvent): string {
  let prefix = '';
  if (event.metaKey) prefix += '%';
  if (event.altKey) prefix += '+';
  if (event.ctrlKey) prefix += '^';
  if (event.shiftKey) prefix += '*';
  return prefix;
}

export function useKeyboard(shortcuts: KeyboardShortcuts) {
  let prefix: string | null = null;
  let prefixTimer: ReturnType<typeof setTimeout> | null = null;

  /** The backend table, or null until the display preferences arrive. */
  const backendMap = (): Record<string, string> | null => {
    const table = resolveDeferred(shortcuts.map);
    return table && Object.keys(table).length > 0 ? table : null;
  };

  const prefixes = (): Set<string> => {
    const list = resolveDeferred(shortcuts.prefixes);
    return new Set(list && list.length > 0 ? list : DEFAULT_PREFIXES);
  };

  const clearPrefix = () => {
    prefix = null;
    if (prefixTimer) {
      clearTimeout(prefixTimer);
      prefixTimer = null;
    }
  };

  /** Candidate legacy sequences for this key event, most specific first. */
  const sequencesFor = (event: KeyboardEvent): string[] => {
    const sequences: string[] = [];
    const modifiers = modifierPrefix(event);
    const keyCode = KEY_CODES[event.key];

    // Named navigation keys only exist in the numeric notation. Printable
    // characters are also matched by their literal key.
    if (keyCode !== undefined) {
      sequences.push(`${modifiers}(${keyCode})`);
    } else if (event.key.length === 1) {
      // Legacy handled both keydown and keypress; the keypress form carries
      // the character only, so a shifted letter still matches `a W`.
      if (modifiers) sequences.push(`${modifiers}${event.key}`);
      sequences.push(event.key);
    }

    // The legacy map also spells a few keys by name (Shift+PgUp); accept the
    // readable form when a plugin/backend uses it.
    if (keyCode !== undefined) {
      const name = KEY_NAMES[event.key] ?? event.key;
      sequences.push(`${event.shiftKey ? 'Shift+' : ''}${name}`);
    }

    return sequences;
  };

  /** Resolve one sequence against one table, mode-prefixed spellings included. */
  const resolve = (sequence: string, table: Record<string, string>): string | undefined => {
    // The backend ships the three-panel prefixes, so combined mode also tries
    // `{3}`: those actions branch on the mode themselves (the arrow keys scroll
    // the combined list instead of opening the next article).
    const modes = shortcuts.isCombined?.() ? ['{C}', '{3}'] : ['{3}'];
    const entries = new Map(Object.entries(table));

    for (const spelling of [sequence, ...modes.map((mode) => `${mode}${sequence}`)]) {
      const action = entries.get(spelling);
      if (action) return action;
    }

    return undefined;
  };

  /**
   * First action bound to the key event, backend bindings first.
   *
   * A backend binding beats a fallback one in any spelling: plugins such as
   * googlereaderkeys override a stock key by adding the bare `(40)` next to the
   * stock `{3}(40)`. Only keys the backend leaves out entirely (Enter) reach
   * the legacy table.
   */
  const lookup = (sequences: string[]): string | undefined => {
    const backend = backendMap();
    if (backend) {
      for (const sequence of sequences) {
        const action = resolve(sequence, backend);
        if (action) return action;
      }
    }

    for (const sequence of sequences) {
      const action = resolve(sequence, DEFAULT_HOTKEYS);
      if (action) return action;
    }

    return undefined;
  };

  /** Arm a prefix, for single printable keys with no modifiers. */
  const startPrefix = (event: KeyboardEvent): boolean => {
    if (prefix || event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) return false;
    if (!prefixes().has(event.key)) return false;

    prefix = event.key;
    if (prefixTimer) clearTimeout(prefixTimer);
    prefixTimer = setTimeout(clearPrefix, 3000);
    event.preventDefault();
    return true;
  };

  const keyHandler = (event: KeyboardEvent): void => {
    if (shortcuts.enabled && !shortcuts.enabled()) return;

    if (ignoredByTarget(event)) {
      // Escape belongs to whatever took the focus, but it still ends a shortcut
      // in progress: the next key starts fresh instead of completing `g f`.
      if (event.key === 'Escape') clearPrefix();
      return;
    }

    if (event.key === 'Escape') {
      clearPrefix();
      return;
    }

    if (startPrefix(event)) return;

    const sequences = sequencesFor(event);
    const action = lookup(prefix ? sequences.map((sequence) => `${prefix} ${sequence}`) : sequences);

    if (!action) {
      // Any key after a prefix completes the attempt; never leave it dangling.
      if (prefix) clearPrefix();
      return;
    }

    clearPrefix();
    event.preventDefault();
    shortcuts.onAction(action);
  };

  onMounted(() => {
    document.addEventListener('keydown', keyHandler);
  });

  onUnmounted(() => {
    document.removeEventListener('keydown', keyHandler);
    clearPrefix();
  });
}

export default useKeyboard;
