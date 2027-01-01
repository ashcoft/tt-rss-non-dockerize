/**
 * Headlines Store - Pinia store for headlines and articles management
 */

import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import api from '../api/client';
import type { HeadlinesPage } from '../api/legacyEndpoints';
import { isVideoOnlyArticle } from '../utils/articleMedia';
import { HOOKS, runPluginHook } from '../utils/pluginHost';
import { headlinePageSize } from '../utils/headlinePageSize';
import { useFeedsStore } from './feeds';

export interface Headline {
  id: number;
  guid: string;
  title: string;
  link: string;
  content: string;
  excerpt: string;
  updated: string;
  updated_long: string;
  is_marked: boolean;
  is_read: boolean;
  is_published: boolean;
  tags: string[];
  labels: unknown[];
  feed_id: number;
  feed_title: string;
  comments_count: number;
  comments_link: string;
  author: string;
  score: number;
  note: string;
  feed_site_url?: string;
  feed_has_icon?: boolean;
  lang?: string;
  imported?: string;
  /** Attachments (podcast audio, video, files) offered by the reading pane. */
  enclosures?: Array<{
    content_url: string;
    content_type: string;
    title: string;
    duration: string;
    width: number;
    height: number;
    youtube_id?: string;
  }>;
  pluginLeftButtons?: Array<{ plugin: string; method: string; icon: string; title: string }>;
}

export interface Article {
  id: number;
  guid: string;
  title: string;
  link: string;
  content: string;
  excerpt: string;
  updated: string;
  updated_long: string;
  is_marked: boolean;
  is_read: boolean;
  is_published: boolean;
  tags: string[];
  labels: unknown[];
  feed_id: number;
  feed_title: string;
  comments_count: number;
  comments_link: string;
  author: string;
  score: number;
  note: string;
  feed_site_url?: string;
  feed_has_icon?: boolean;
  lang?: string;
  imported?: string;
  pluginLeftButtons?: Array<{ plugin: string; method: string; icon: string; title: string }>;
  pluginButtons?: Array<{ plugin: string; method: string; icon: string; title: string }>;
  enclosures?: Array<{
    content_url: string;
    content_type: string;
    title: string;
    duration: string;
    width: number;
    height: number;
    youtube_id?: string;
  }>;
  enclosuresCanInline?: boolean;
  enclosuresInlineTextOnly?: boolean;
  enclosuresMediaDisabled?: boolean;
  enclosuresAlwaysDisplay?: boolean;
  image_preview?: string;
  feed_bg_color?: string;
}

/**
 * Where the cursor should land. With no current position, a forward move starts
 * at the first entry and a backward move at the last; otherwise it is clamped
 * to the list bounds.
 */
function resolveCursorTarget(current: number, delta: number, length: number): number {
  if (current === -1) {
    return delta > 0 ? 0 : length - 1;
  }

  return Math.min(length - 1, Math.max(0, current + delta));
}

/**
 * Tag autocomplete suggestions for the tag editor. Stateless, so it lives
 * outside the store.
 */
async function suggestTags(search: string): Promise<string[]> {
  const response = await api.completeTags(search);
  return response.status === 0 ? response.content : [];
}

/** Assign or unassign a label on a single article. Stateless. */
async function assignLabel(labelId: number, articleId: number, assign: 0 | 1): Promise<void> {
  try {
    await runMutation('label', [articleId], () => api.setLabelForArticles(labelId, [articleId], assign));
  } catch (err) {
    console.error('Failed to assign label:', err);
    throw err;
  }
}

/**
 * Legacy `Headlines.syncModified()` fired HOOK_HEADLINE_MUTATIONS with the
 * pending rows before the request and HOOK_HEADLINE_MUTATIONS_SYNCED with the
 * server results after it. The Vue store applies one mutation per call, so each
 * call reports its action and the ids it touched.
 */
async function runMutation<T>(action: string, ids: number[], request: () => Promise<T>): Promise<T> {
  runPluginHook(HOOKS.HEADLINE_MUTATIONS, { action, ids });
  try {
    const result = await request();
    runPluginHook(HOOKS.HEADLINE_MUTATIONS_SYNCED, { action, ids, ok: true });
    return result;
  } catch (err) {
    runPluginHook(HOOKS.HEADLINE_MUTATIONS_SYNCED, { action, ids, ok: false });
    throw err;
  }
}

/**
 * A batch whose other half the backend accepted: the rows in `applied` already
 * carry the requested value, so the caller must not offer them for a retry.
 */
export class PartialBatchError extends Error {
  readonly applied: number[];

  constructor(message: string, applied: number[]) {
    super(message);
    this.name = 'PartialBatchError';
    this.applied = applied;
  }
}

/**
 * The client reports a backend rejection as `{status: 1}` instead of raising,
 * so a bulk toggle must check before it touches the rows.
 */
function assertOk(response: { status: number; error?: string; message?: string }, action: string): void {
  // `message` is the backend's own sentence; `error` may carry the serialised
  // `E_CODE {…}` form meant for logs.
  if (response.status !== 0) throw new Error(response.message ?? response.error ?? `Failed to ${action}`);
}

/** Ask the server for the new read state, reporting a failure as a message. */
async function requestReadState(articleIds: number[], read: boolean): Promise<string | null> {
  const action = read ? 'mark_read' : 'mark_unread';

  try {
    const response = await runMutation(action, articleIds, () => api.catchupArticles(articleIds, read ? 0 : 1));
    // `wrap` answers a failed request with a status instead of rejecting, so
    // an HTTP error or a broken answer would otherwise count as success.
    return response.status === 0 ? null : (response.error ?? 'The server did not record the change');
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** Ids in order, as one string, so no per-index property access is needed. */
function headlineIdOrder(rows: Headline[]): string {
  return rows.map(row => row.id).join(',');
}

/**
 * Copy the server's fields onto the rows that are already on screen.
 *
 * Used when a refresh returns the same articles in the same order: reusing the
 * row objects keeps the DOM (and the plugin card/image markup) intact, while
 * still applying edits made elsewhere — a star, a read flag, an edited title.
 * A pure id comparison would drop those, which is why this merges instead.
 */
function mergeHeadlineFields(
  current: Headline[],
  incoming: Headline[],
  refreshBodies: boolean,
  keepBody: (id: number) => boolean
): boolean {
  const byId = new Map(incoming.map(row => [row.id, row] as const));
  let bodiesChanged = false;

  for (const row of current) {
    const fresh = byId.get(row.id);
    if (!fresh) continue;

    const fields: Partial<Headline> = { ...fresh };
    // The body and the preview are what `v-html` renders, so replacing them
    // re-renders the row and drops the card-view markup. They are only taken
    // from the server on an explicit refresh, and never while the reader is
    // showing extracted full text for that article.
    if (!refreshBodies || keepBody(row.id)) {
      delete fields.content;
      delete fields.excerpt;
    } else if (row.content !== fresh.content || row.excerpt !== fresh.excerpt) {
      bodiesChanged = true;
    }

    Object.assign(row, fields);
  }

  return bodiesChanged;
}

/**
 * Merge a background page into the list that is on screen.
 *
 * A background refresh only re-reads the first page, so the comparison covers
 * exactly that many rows: a list paged past 30 rows can still be "unchanged",
 * and an unchanged page keeps its rows (and their DOM) as they are. When page
 * one itself moved, the old tail cannot be trusted — a row may have shifted
 * onto page two — so the new page replaces the list and paging resumes from it.
 */
function applyBackgroundPage(
  current: Headline[],
  incoming: Headline[],
  refreshBodies: boolean,
  keepBody: (id: number) => boolean
): { rows: Headline[]; bodiesChanged: boolean } {
  // An empty page means nothing matches the view any more.
  if (incoming.length === 0) return { rows: [], bodiesChanged: false };

  const head = current.slice(0, incoming.length);
  if (current.length >= incoming.length && headlineIdOrder(head) === headlineIdOrder(incoming)) {
    const bodiesChanged = mergeHeadlineFields(head, incoming, refreshBodies, keepBody);
    return { rows: current, bodiesChanged };
  }

  // Page one moved. A reader who paged past it keeps their list: replacing it
  // would drop their cursor and selection. The next foreground load catches up.
  if (current.length > incoming.length) return { rows: current, bodiesChanged: false };

  // Page one moved, so start from it. Keeping the old tail would leave a gap
  // where a row shifted onto page two, and would keep rows the view dropped.
  return { rows: incoming, bodiesChanged: false };
}

/** Drop ids that are no longer in the list. */
function keepLoadedSelection(selection: Set<number>, rows: Headline[]): Set<number> {
  const loaded = new Set(rows.map(row => row.id));
  return new Set([...selection].filter(id => loaded.has(id)));
}

export const useHeadlinesStore = defineStore('headlines', () => {
  // State
  const headlines = ref<Headline[]>([]);
  const selectedArticle = ref<Article | null>(null);
  const loading = ref(false);
  /** Number of background refreshes in flight; the list stays visible. */
  const pendingBackground = ref(0);
  const refreshing = computed(() => pendingBackground.value > 0);
  /** Bumped after an explicit pull-to-refresh, so the list can reset its own state. */
  const refreshToken = ref(0);
  /** Bumped when a refresh replaced article bodies, so render hooks run again. */
  const contentRevision = ref(0);
  const loadingMore = ref(false);
  const error = ref<string | null>(null);
  /** Empty-state text from Feeds/view (not an error, e.g. "No articles found"). */
  const notice = ref<string | null>(null);
  /** Feeds whose last update failed, reported alongside the empty-state notice. */
  const feedsWithErrors = ref(0);
  /** The current feed's last update error, from the toolbar payload. */
  const feedError = ref<string | null>(null);
  /** The current feed's site URL, from the toolbar payload. */
  const feedSiteUrl = ref('');
  /** Plugin entries for the headlines Select menu. */
  const pluginMenuItems = ref<Array<{ value: string; title: string; separator: boolean }>>([]);
  const headlinesBefore = ref('');
  /** True when the list mixes several feeds (a virtual feed). */
  const isVfeed = ref(false);
  /** Feeds/view reports that the first article changed while paging. */
  const firstIdChanged = ref(false);
  const viewMode = ref<string>('adaptive');
  /** Feeds/view `order_by`; must be one of default/feed_dates/date_reverse/title. */
  const orderBy = ref<string>('default');
  const searchQuery = ref('');
  // Search needs a PostgreSQL text-search config name; the backend turns an
  // empty one into a query that matches nothing. Populated from Feeds/search.
  const searchLanguage = ref('english');
  const hasMore = ref(false);
  const skip = ref(0);
  /**
   * Offset to use instead of the one derived from the held rows. Set when a full
   * page brought only rows already in the list: the same offset would fetch them
   * again, so the next page starts after them.
   */
  let skipPast: number | null = null;
  /** Bumped when a read settles, which invalidates any offset a page saved. */
  let skipEpoch = 0;
  let skipPastEpoch = 0;
  /**
   * Rows per page, as the server clamps it for this user. The store compares
   * what came back against this to decide whether another page exists, so it
   * has to be the size Feeds/view actually used rather than a constant.
   */
  const pageSize = computed(() => headlinePageSize.value);
  /** Id of the headline under the keyboard cursor, if any. */
  const cursorId = ref<number | null>(null);
  /** Ids checked via the per-row selection checkbox. */
  const selectedHeadlineIds = ref<Set<number>>(new Set());
  // Bumped by every foreground load. A caller that reloads and then restores
  // the cursor can tell whether its own page is still the one on screen.
  const loadGeneration = ref(0);
  /** Original content saved while af_readability full text is shown. */
  const fullTextOriginal = new Map<number, string>();
  /** Articles with a readability request in flight, to avoid double fetches. */
  const fullTextPending = new Set<number>();
  /**
   * Read states this client set that the server has not confirmed yet. A page
   * that was requested before the change carries the older flag, so it must not
   * overwrite these rows when it lands.
   */
  const pendingReadState = new Map<number, boolean>();
  /**
   * Owner of each entry: the write that set it. Two reads can be in flight for
   * the same row, and the older request must not clear the newer one's overlay
   * when it settles, so a clear only happens while the owner is the same.
   */
  const pendingReadOwner = new Map<number, object>();
  /** Show `read` for this row until the request that wrote it settles. */
  function markPendingRead(id: number, read: boolean): object {
    const owner = {};

    pendingReadState.set(id, read);
    pendingReadOwner.set(id, owner);

    return owner;
  }

  /** Drop an overlay, but only while it is still the one this write made. */
  function clearPendingRead(id: number, owner: object): boolean {
    if (!Object.is(pendingReadOwner.get(id), owner)) return false;

    pendingReadState.delete(id);
    pendingReadOwner.delete(id);

    return true;
  }

  /**
   * Put back the rows this request flipped, and only the ones no other write has
   * taken over. Two overlapping writes can ask for opposite flags, so a local
   * inverse cannot know which one the server kept; the reload below answers it
   * instead.
   */
  function revertRows(ids: number[], read: boolean) {
    for (const id of ids) {
      if (pendingReadState.has(id)) continue;

      const visible = headlines.value.find(h => h.id === id);
      if (visible?.is_read === read) visible.is_read = !read;

      // The pane keeps its own copy of the row when a refresh drops it from the
      // list, so it needs the same repair.
      if (selectedArticle.value?.id === id && selectedArticle.value.is_read === read) {
        selectedArticle.value.is_read = !read;
      }
    }
  }

  // Getters
  const unreadCount = computed(() => {
    return headlines.value.filter(h => !h.is_read).length;
  });

  /**
   * Headlines the active view mode lists, so the toolbar counter follows the
   * selection instead of the feed's server-side total. In the unread view it
   * drops as auto-catchup marks scrolled rows read.
   */
  const viewCount = computed(() => {
    switch (viewMode.value) {
      case 'unread':
        return headlines.value.filter(h => !h.is_read).length;
      case 'marked':
        return headlines.value.filter(h => h.is_marked).length;
      case 'published':
        return headlines.value.filter(h => h.is_published).length;
      case 'has_note':
        return headlines.value.filter(h => Boolean(h.note)).length;
      default:
        return headlines.value.length;
    }
  });

  const selectionCount = computed(() => selectedHeadlineIds.value.size);

  const selectedHeadline = computed(() => {
    return headlines.value.find(h => h.id === selectedArticle.value?.id);
  });

  const cursorIndex = computed(() => {
    if (cursorId.value === null) return -1;
    return headlines.value.findIndex(h => h.id === cursorId.value);
  });

  const cursorHeadline = computed(() => {
    if (cursorId.value === null) return null;
    return headlines.value.find(h => h.id === cursorId.value) ?? null;
  });

  /** Move the keyboard cursor by `delta` entries, clamped to the list. */
  function moveCursor(delta: number): Headline | null {
    if (headlines.value.length === 0) return null;

    const next = resolveCursorTarget(cursorIndex.value, delta, headlines.value.length);
    const target = headlines.value.at(next);

    if (target === undefined) {
      return null;
    }

    cursorId.value = target.id;
    return cursorHeadline.value;
  }

  function setCursor(articleId: number | null) {
    cursorId.value = articleId;
  }

  /**
   * Ids of the unread headlines strictly above (`above = true`) or below the
   * given article, mirroring the legacy "Mark above/below as read" action.
   */
  function unreadRelativeTo(articleId: number, above: boolean): number[] {
    const index = headlines.value.findIndex(h => h.id === articleId);
    if (index === -1) return [];
    const slice = above ? headlines.value.slice(0, index) : headlines.value.slice(index + 1);
    return slice.filter(h => !h.is_read).map(h => h.id);
  }

  // Actions
  function toggleHeadlineSelected(id: number, checked: boolean): void {
    const next = new Set(selectedHeadlineIds.value);
    if (checked) {
      next.add(id);
    } else {
      next.delete(id);
    }
    selectedHeadlineIds.value = next;
  }

  /** Apply the legacy Select menu's All/Unread/Invert/None modes. */
  function selectHeadlinesBy(mode: string): void {
    if (mode === 'all') {
      selectedHeadlineIds.value = new Set(headlines.value.map(h => h.id));
    } else if (mode === 'none') {
      selectedHeadlineIds.value = new Set();
    } else if (mode === 'unread') {
      selectedHeadlineIds.value = new Set(
        headlines.value.filter(h => !h.is_read).map(h => h.id)
      );
    } else if (mode === 'marked') {
      selectedHeadlineIds.value = new Set(
        headlines.value.filter(h => h.is_marked).map(h => h.id)
      );
    } else if (mode === 'published') {
      selectedHeadlineIds.value = new Set(
        headlines.value.filter(h => h.is_published).map(h => h.id)
      );
    } else if (mode === 'invert') {
      const next = new Set<number>();
      for (const headline of headlines.value) {
        if (!selectedHeadlineIds.value.has(headline.id)) next.add(headline.id);
      }
      selectedHeadlineIds.value = next;
    }
  }

  function clearHeadlineSelection(): void {
    selectedHeadlineIds.value = new Set();
  }

  /** Drop the given rows from the selection and keep the rest. */
  function deselectHeadlineIds(ids: Iterable<number>): void {
    if (selectedHeadlineIds.value.size === 0) return;

    const next = new Set(selectedHeadlineIds.value);
    for (const id of ids) next.delete(id);
    selectedHeadlineIds.value = next;
  }

  // Selecting feeds quickly can leave an older Feeds/view request in flight;
  // only the newest request may write the list.
  let loadSequence = 0;
  // Ordering for background refreshes, which do not consume a loadSequence.
  let backgroundSequence = 0;
  // The feed the current view belongs to, set by every foreground load.
  let activeFeedId: number | string | null = null;

  /**
   * Write a Feeds/view page into the store.
   *
   * A foreground load replaces the list and resets the navigation state. A
   * background load keeps the rendered rows, merging the page into them and
   * keeping the cursor and the selection where the user left them.
   */
  function applyHeadlinesPage(page: HeadlinesPage, background: boolean, refreshBodies: boolean): void {
    const incoming = page.headlines;
    const previousCursor = cursorId.value;

    if (background) {
      mergePage(page, refreshBodies, previousCursor);
    } else {
      headlines.value = incoming;
      fullTextOriginal.clear();
      skip.value = 0;
      skipPast = null;
      cursorId.value = incoming[0]?.id ?? null;
      selectedHeadlineIds.value = new Set();
    }

    hasMore.value = page.firstIdChanged === false && incoming.length >= pageSize.value;
    notice.value = page.message;
    feedsWithErrors.value = page.feedsWithErrors;
    feedError.value = page.feedError;
    feedSiteUrl.value = page.feedSiteUrl;
    pluginMenuItems.value = page.pluginMenuItems;
    headlinesBefore.value = page.headlinesBefore;
    isVfeed.value = page.isVfeed;
    firstIdChanged.value = page.firstIdChanged;

    if (pendingReadState.size === 0) return;
    for (const row of headlines.value) {
      const pending = pendingReadState.get(row.id);
      if (pending === undefined || row.is_read === pending) continue;

      row.is_read = pending;
    }
  }

  /**
   * Fold a background page into the rendered rows, keeping the cursor and the
   * selection where the user left them.
   */
  function mergePage(page: HeadlinesPage, refreshBodies: boolean, previousCursor: number | null): void {
    const applied = applyBackgroundPage(
      headlines.value,
      page.headlines,
      refreshBodies,
      id => fullTextOriginal.has(id)
    );
    headlines.value = applied.rows;
    // A row that left the list must not keep its full-text override: the next
    // load would restore a body that belongs to a different article.
    const live = new Set(headlines.value.map(row => row.id));
    for (const id of fullTextOriginal.keys()) {
      if (!live.has(id)) fullTextOriginal.delete(id);
    }
    // A collapsed reader (null cursor) stays collapsed, and a cursor on a row
    // that survived stays put; only a cursor pointing at a gone row moves.
    const kept = previousCursor !== null && headlines.value.some(row => row.id === previousCursor);
    cursorId.value = previousCursor === null || kept ? previousCursor : (page.headlines[0]?.id ?? null);
    selectedHeadlineIds.value = keepLoadedSelection(selectedHeadlineIds.value, headlines.value);
    skip.value = headlines.value.length;
    skipPast = null;
    // Re-run the render hooks only when a body actually changed: they pause
    // videos and rebuild cards, which should not touch untouched rows.
    if (applied.bodiesChanged) contentRevision.value += 1;
  }

  /** Reset the view state for a foreground load, or mark a background one running. */
  function beginLoad(background: boolean, feedId: number | string): void {
    error.value = null;

    if (background) {
      pendingBackground.value += 1;
      return;
    }

    activeFeedId = feedId;
    loading.value = true;
    notice.value = null;
    skip.value = 0;
    // The banner belongs to the view that produced it; drop it as soon as the
    // user moves to another feed so a stale, still-clickable block cannot sit
    // above the list if the new request fails.
    headlinesBefore.value = '';
  }

  /** Whether a response still belongs to the view that is on screen. */
  function isCurrentLoad(
    background: boolean,
    sequence: number,
    backgroundOrder: number,
    feedId: number | string
  ): boolean {
    if (sequence !== loadSequence) return false;
    if (!background) return true;
    // An older poll must not apply after a newer refresh, and a page for a feed
    // the user has left must not land in the new feed's list.
    if (backgroundOrder !== backgroundSequence) return false;
    return activeFeedId === null || activeFeedId === feedId;
  }

  /** Release whatever `beginLoad` took. */
  function endLoad(background: boolean, sequence: number): void {
    if (background) {
      pendingBackground.value = Math.max(0, pendingBackground.value - 1);
      return;
    }
    // Only the foreground request owns the loading state; a background load
    // finishing must not hide the spinner of a feed the user is opening.
    if (sequence === loadSequence) loading.value = false;
  }

  async function loadHeadlines(
    feedId: number | string,
    isCat: boolean = false,
    forceUpdate: boolean = false,
    options: { background?: boolean; shouldApply?: () => boolean } = {}
  ): Promise<boolean> {
    const background = options.background === true;
    const sequence = background ? loadSequence : ++loadSequence;
    if (!background) loadGeneration.value += 1;
    // Background loads do not take a foreground sequence number, so they need
    // their own ordering.
    const backgroundOrder = background ? ++backgroundSequence : 0;

    beginLoad(background, feedId);

    try {
      const response = await api.getHeadlines(feedId, {
        isCat,
        viewMode: viewMode.value,
        skip: 0,
        search: searchQuery.value,
        searchLanguage: searchLanguage.value,
        orderBy: orderBy.value,
        firstId: headlines.value[0]?.id,
        forceUpdate,
      });

      // An explicit pull signals completion even when a newer poll won the race
      // for the list, but only for the view it belongs to: a pull from the feed
      // the user just left must not reset the new feed's swiped rows.
      const sameView = activeFeedId === null || activeFeedId === feedId;
      if (background && forceUpdate && response.status === 0 && sameView) refreshToken.value += 1;

      if (!isCurrentLoad(background, sequence, backgroundOrder, feedId)) return false;

      if (response.status !== 0) {
        error.value = response.error ?? 'Failed to load headlines';
        return false;
      }

      // A background refresh must not land under a reader who scrolled into the
      // list while the request was in flight.
      if (options.shouldApply && !options.shouldApply()) return false;

      applyHeadlinesPage(response.content, background, forceUpdate);
      return true;
    } catch (err) {
      if (sequence !== loadSequence) return false;
      error.value = err instanceof Error ? err.message : 'Unknown error';
      console.error('Failed to load headlines:', err);
      return false;
    } finally {
      endLoad(background, sequence);
    }
  }

  async function loadMore(feedId: number | string, isCat: boolean = false) {
    if (loadingMore.value || !hasMore.value) return;

    const sequence = loadSequence;
    // A read that settles while this page is in flight moves the server's
    // result set, so any offset this page computes is stale by the time it
    // lands. Remember the epoch it started under.
    const epoch = skipEpoch;
    // The offset below is computed against this exact array. If a refresh
    // replaces the list while the page is in flight, appending rows fetched for
    // the old list would skip the rows the new list introduced.
    const listVersion = headlines.value;
    loadingMore.value = true;

    // Unread-only views drop rows from the result set as they are marked read
    // (including read-on-scroll), so the next offset must be the number of
    // loaded rows that still match the view, not a fixed page counter. A row
    // with a read in flight is left out: the server may have committed it
    // already, and counting it would move the page past articles nobody has
    // seen. The other order costs one row that comes back in the page and is
    // dropped as a duplicate below.
    const unreadOnly = viewMode.value === 'adaptive' || viewMode.value === 'unread';
    // A read that settled since this offset was saved moved the server's
    // result set, so the offset would skip rows the read uncovered.
    const stepPast = skipPastEpoch === skipEpoch ? skipPast : null;
    skipPast = null;
    const offset = stepPast ?? (unreadOnly
      ? headlines.value.filter(headline => !headline.is_read).length
      : headlines.value.length);
    skip.value = offset;

    try {
      const response = await api.getHeadlines(feedId, {
        isCat,
        viewMode: viewMode.value,
        skip: offset,
        search: searchQuery.value,
        searchLanguage: searchLanguage.value,
        orderBy: orderBy.value,
        // Feeds/view answers -1 ("first article changed") instead of a page when
        // the first row of the result set is not the one the client names. That
        // check only holds for a view whose result set is stable: in an unread
        // view every row read while scrolling leaves it, so the server's first
        // row is a different article and paging would stop after page one.
        firstId: unreadOnly ? undefined : headlines.value[0]?.id,
      });

      if (sequence !== loadSequence) return;
      if (headlines.value !== listVersion) return;

      if (response.status === 0) {
        const newHeadlines = response.content.headlines;
        const existing = new Set(headlines.value.map(headline => headline.id));
        const unique = newHeadlines.filter(headline => !existing.has(headline.id));

        firstIdChanged.value = response.content.firstIdChanged;

        // Legacy stops appending and shows the reload link when the first
        // article changed; continuing here mixes the old and new result sets.
        if (response.content.firstIdChanged) {
          skipPast = null;
          hasMore.value = false;
          return;
        }

        headlines.value.push(...unique);
        // A full page that brought nothing new would come back from the same
        // offset forever, so step past it once instead of stopping: the previous
        // client grew its offset the same way, and the rows behind it have not
        // been seen yet. Keeping the override would then skip the rows the reads
        // uncover, so it is dropped as soon as a read settles.
        skipPast = unique.length > 0 || newHeadlines.length < pageSize.value
          ? null
          : offset + newHeadlines.length;
        skipPastEpoch = epoch;
        // Only a short page means the end of the list.
        hasMore.value = newHeadlines.length >= pageSize.value;
      } else {
        console.warn('Load more returned non-success status:', response.status);
        skipPast = null;
        hasMore.value = false;
      }
    } catch (err) {
      // Stop auto-paging after a failure; the post-load re-check would
      // otherwise immediately retry the same request in a loop.
      skipPast = null;
      hasMore.value = false;
      console.error('Failed to load more headlines:', err);
    } finally {
      // Always reset loadingMore, even if loadSequence changed (e.g. a feed
      // switch interrupted this load). Otherwise loadingMore stays true and
      // infinite scroll is permanently blocked.
      loadingMore.value = false;
    }
  }

  /**
   * Put an article in the reader pane without touching its read state.
   *
   * The legacy backend returns full article content with the headline list, so
   * there is no per-article fetch: the loaded row is simply promoted. The
   * keyboard path marks a row read when the cursor lands on it, so the render
   * that follows must not write again: an explicit "mark unread" pressed in
   * between would otherwise be undone a moment later.
   */
  function showArticle(articleId: number): Article | null {
    error.value = null;
    const headline = headlines.value.find(h => h.id === articleId);
    if (!headline) {
      error.value = 'Article is not loaded in the current headline list.';
      return null;
    }
    selectedArticle.value = { ...headline };
    return selectedArticle.value;
  }

  async function loadArticle(articleId: number) {
    error.value = null;

    try {
      const article = showArticle(articleId);
      if (!article) return;
      const headline = headlines.value.find(h => h.id === articleId);
      if (!headline) return;

      if (!headline.is_read) {
        // The copy in the reader pane shows the article as read at once. The row
        // itself is left to markAsRead, which flags it, holds the overlay that
        // keeps an older page from showing it unread, and owns the counter
        // deltas, so a failure undoes exactly what it wrote.
        article.is_read = true;

        try {
          await markAsRead([articleId]);
        } catch {
          // Nothing to report here: markAsRead put the row back, and the counters
          // with it, or it lost the row to a newer write that keeps its state.
        } finally {
          // The list may hold a copy of the article now: the reader shows what
          // the row shows, not what the captured object did.
          const visible = headlines.value.find(h => h.id === articleId);
          if (selectedArticle.value === article) {
            article.is_read = visible ? visible.is_read : headline.is_read;
          }
        }
      }
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Unknown error';
      console.error('Failed to load article:', err);
    }
  }

  /** True when a virtual feed's list would hold this headline. */
  function virtualFeedLists(feedId: number, headline: Headline): boolean {
    if (feedId === -1) return headline.is_marked;
    if (feedId === -2) return headline.is_published;
    // Recently read lists articles that are already read, so it has no unread
    // queue to keep in step.
    return feedId !== -6;
  }

  /**
   * Flip the rows that need it and collect the counter deltas they imply.
   *
   * The flags and the deltas go in before the request: a row that scrolled past
   * has to look read, and the badges have to drop with it, while the reader
   * keeps scrolling. Waiting for the round trip leaves the unread counts
   * standing for as long as the slowest batch takes.
   */
  function flagRows(articleIds: number[], read: boolean) {
    // Which rows the server considers unread may have changed with this write,
    // so an offset derived from an older page no longer holds.
    skipPast = null;

    const step = read ? -1 : 1;
    const changed: Headline[] = [];
    const feedDeltas = new Map<number, number>();

    for (const id of articleIds) {
      const headline = headlines.value.find(h => h.id === id);
      if (!headline || headline.is_read === read) continue;

      headline.is_read = read;
      changed.push(headline);
      feedDeltas.set(headline.feed_id, (feedDeltas.get(headline.feed_id) ?? 0) + step);
    }

    return { changed, feedDeltas };
  }

  /**
   * Put back the rows a failed request flagged, but only the ones it still
   * owns: a newer request for the same row has taken over both the overlay and
   * the state, and this one must not undo it.
   */
  /** Drop the overlays this request wrote, leaving a newer write in place. */
  function forgetPendingReads(owned: Map<number, { owner: object }>) {
    for (const [id, entry] of owned) clearPendingRead(id, entry.owner);
  }

  /**
   * Undo a read the server refused. A request that was alone in flight knows
   * exactly what it moved and puts it back; one that overlapped another write
   * cannot, because either write may have reached the server first. Both cases
   * end with a read from the server, which is the only party that knows.
   */
  async function settleFailedRead(state: {
    owned: Map<number, { owner: object }>;
    read: boolean;
    flipped: Set<Headline>;
    countersBefore: ReturnType<ReturnType<typeof useFeedsStore>['captureCounters']>;
    feedIds: Iterable<number>;
    specialIds: number[];
  }) {
    const feedsStore = useFeedsStore();

    // The overlays belong to the change that just failed: drop them first so the
    // read below can show the server's flag.
    forgetPendingReads(state.owned);
    // The window has to close first: a counters request started inside it is
    // dropped as stale, and its failure would look like a dead network. The
    // answer also says whether another mutation could have moved these numbers.
    const overlapping = feedsStore.endCounterMutation();

    if (!overlapping) {
      revertRows([...state.flipped].map(row => row.id), state.read);
    }

    const refreshed = await feedsStore.refreshCounters();
    if (!refreshed && !overlapping) {
      feedsStore.restoreCounters(state.countersBefore, state.feedIds, state.specialIds);
    }

    // Rows are the one thing a local inverse cannot always settle: a page can
    // bring a row after the request flipped its copy, and another write may have
    // taken it over. The list itself knows, so it is asked.
    await reloadCurrentView();
  }

  /** Re-read the list the reader is looking at, keeping their scroll position. */
  async function reloadCurrentView() {
    const feedsStore = useFeedsStore();
    if (feedsStore.currentFeedId === null) return;

    await loadHeadlines(feedsStore.currentFeedId, feedsStore.currentIsCat, false, {
      background: true,
    }).catch(() => {});
  }

  /**
   * Move rows to the requested read state, then keep the counters in step: the
   * source feeds, and the virtual feed the reader is in (which has no per-feed
   * counter, so catch-up would otherwise wait for the server poll).
   */
  async function applyReadState(articleIds: number[], read: boolean) {
    const feedsStore = useFeedsStore();
    // Captured before the request: the reader may switch views while it runs.
    const virtualFeedId = feedsStore.currentIsCat ? null : feedsStore.currentFeedId;
    const step = read ? -1 : 1;
    const { changed, feedDeltas } = flagRows(articleIds, read);
    const virtualRows = typeof virtualFeedId === 'number'
      ? changed.filter(row => virtualFeedLists(virtualFeedId, row)).length
      : 0;

    feedsStore.beginCounterMutation();
    let settled = false;
    // What the badges said before the optimistic deltas: a clamped decrement has
    // no inverse, so a failed recovery puts these numbers back verbatim.
    const countersBefore = feedsStore.captureCounters();
    const specialIds = typeof virtualFeedId === 'number' && virtualRows > 0 ? [virtualFeedId] : [];
    // Every row this request names gets an owner, including the ones already in
    // the requested state: a second request for the same row takes a new owner,
    // and the older one must not clear that overlay or undo the row when it
    // fails. Only rows this request wrote are undone, and only while owned here.
    const flipped = new Set(changed);
    const owned = new Map<number, { owner: object }>();
    for (const id of articleIds) owned.set(id, { owner: markPendingRead(id, read) });
    feedDeltas.forEach((delta, feedId) => {
      feedsStore.updateFeedUnread(feedId, delta);
    });
    if (typeof virtualFeedId === 'number' && virtualRows > 0) {
      feedsStore.updateSpecialUnread(virtualFeedId, step * virtualRows);
    }
    try {
      const failure = await requestReadState(articleIds, read);

      if (failure) {
        await settleFailedRead({
          owned,
          read,
          flipped,
          countersBefore,
          feedIds: feedDeltas.keys(),
          specialIds,
        });
        // The failure path closed the mutation window itself.
        settled = true;

        throw new Error(failure);
      }

      forgetPendingReads(owned);
    } catch (err) {
      console.error(`Failed to ${read ? 'mark as read' : 'mark as unread'}:`, err);
      throw err;
    } finally {
      // The server now holds the rows this request named, so a paging offset
      // derived from the page it fetched before is no longer the right one.
      skipPast = null;
      skipEpoch += 1;

      if (!settled) {
        feedsStore.endCounterMutation();
      }
    }

    void feedsStore.refreshCounters();
  }

  const markAsRead = (articleIds: number[]) => applyReadState(articleIds, true);
  const markAsUnread = (articleIds: number[]) => applyReadState(articleIds, false);

  async function toggleStar(articleId: number) {
    const headline = headlines.value.find(h => h.id === articleId);
    if (!headline) return;

    const newValue = !headline.is_marked;

    try {
      await runMutation('toggle_star', [articleId], () => api.markArticles([articleId], newValue ? 2 : 0));
      // The row may have been replaced by a refresh while the request was in
      // flight, so apply the flag to whatever row is visible now.
      const visible = headlines.value.find(row => row.id === articleId) ?? headline;
      visible.is_marked = newValue;

      if (selectedArticle.value?.id === articleId) {
        selectedArticle.value.is_marked = newValue;
      }
      void useFeedsStore().refreshCounters();
    } catch (err) {
      console.error('Failed to toggle star:', err);
    }
  }

  async function togglePublish(articleId: number) {
    const headline = headlines.value.find(h => h.id === articleId);
    if (!headline) return;

    const newValue = !headline.is_published;

    try {
      await runMutation('toggle_publish', [articleId], () => api.publishArticles([articleId], newValue ? 2 : 0));
      headline.is_published = newValue;

      if (selectedArticle.value?.id === articleId) {
        selectedArticle.value.is_published = newValue;
      }
      void useFeedsStore().refreshCounters();
    } catch (err) {
      console.error('Failed to toggle publish:', err);
    }
  }

  /** Toggle af_readability full text for an article, caching the original. */
  async function toggleFullText(articleId: number): Promise<void> {
    if (fullTextPending.has(articleId)) return;

    const headline = headlines.value.find(h => h.id === articleId);
    // A refresh can drop the row while its article stays open in the pane.
    const article = headline ?? (selectedArticle.value?.id === articleId ? selectedArticle.value : null);
    if (!article) throw new Error('This article is no longer loaded; reload the feed and try again.');

    if (isVideoOnlyArticle(article)) {
      throw new Error('This article is a video, so there is no readable text to fetch.');
    }

    const original = fullTextOriginal.get(articleId);
    if (original !== undefined) {
      article.content = original;
      fullTextOriginal.delete(articleId);
    } else {
      fullTextPending.add(articleId);
      try {
        const response = await api.getFullText(articleId);
        if (response.status !== 0 || !response.content) {
          throw new Error(response.error ?? 'af_readability did not return any content.');
        }
        fullTextOriginal.set(articleId, article.content);
        article.content = response.content;
      } finally {
        fullTextPending.delete(articleId);
      }
    }

    if (headline) headline.content = article.content;
    if (selectedArticle.value?.id === articleId) {
      selectedArticle.value.content = article.content;
    }
  }

  async function deleteArticle(articleId: number) {
    try {
      await runMutation('delete', [articleId], () => api.deleteArticles([articleId]));

      const feedsStore = useFeedsStore();
      const headline = headlines.value.find(h => h.id === articleId);

      // Update feed unread count if deleting an unread article
      if (headline && !headline.is_read) {
        feedsStore.updateFeedUnread(headline.feed_id, -1);
      }

      // Remove from headlines
      const index = headlines.value.findIndex(h => h.id === articleId);
      if (index > -1) {
        headlines.value.splice(index, 1);
      }

      // Clear selected if same article
      if (selectedArticle.value?.id === articleId) {
        selectedArticle.value = null;
      }
      void feedsStore.refreshCounters();
    } catch (err) {
      console.error('Failed to delete article:', err);
      throw err;
    }
  }

  /**
   * Toggle the starred flag on each given article, based on its current state.
   *
   * `RPC/markSelected` applies one mode to the whole id list, so a mixed
   * selection is split into the ids to star and the ids to unstar.
   */
  /** Write the flags a bulk toggle managed to send to the rows that are visible. */
  function applyFlags(
    applied: Map<number, boolean>,
    write: (headline: Headline, value: boolean) => void
  ): void {
    if (applied.size === 0) return;

    for (const headline of headlines.value) {
      const value = applied.get(headline.id);
      if (value !== undefined) write(headline, value);
    }

    const selected = selectedArticle.value;
    if (selected) {
      const value = applied.get(selected.id);
      if (value !== undefined) write(selected, value);
    }

    void useFeedsStore().refreshCounters();
  }

  async function toggleStarred(articleIds: number[]): Promise<void> {
    const ids = new Set(articleIds);
    const toStar = headlines.value.filter(h => ids.has(h.id) && !h.is_marked).map(h => h.id);
    const toUnstar = headlines.value.filter(h => ids.has(h.id) && h.is_marked).map(h => h.id);
    // Assign the value the request asked for instead of flipping: a second press
    // can read the row before this write lands.
    const applied = new Map<number, boolean>();

    try {
      if (toStar.length > 0) {
        assertOk(await runMutation('toggle_star', toStar, () => api.markArticles(toStar, 2)), 'star');
        for (const id of toStar) applied.set(id, true);
      }
      if (toUnstar.length > 0) {
        assertOk(await runMutation('toggle_star', toUnstar, () => api.markArticles(toUnstar, 0)), 'unstar');
        for (const id of toUnstar) applied.set(id, false);
      }
    } catch (err) {
      console.error('Failed to toggle starred:', err);
      throw new PartialBatchError(
        err instanceof Error ? err.message : 'Failed to toggle starred',
        [...applied.keys()]
      );
    } finally {
      // The batch that succeeded must show even when the other one failed.
      applyFlags(applied, (headline, value) => {
        headline.is_marked = value;
      });
    }
  }

  /** Toggle the published flag on each given article, based on its state. */
  async function togglePublished(articleIds: number[]): Promise<void> {
    const ids = new Set(articleIds);
    const toPublish = headlines.value.filter(h => ids.has(h.id) && !h.is_published).map(h => h.id);
    const toUnpublish = headlines.value.filter(h => ids.has(h.id) && h.is_published).map(h => h.id);
    const applied = new Map<number, boolean>();

    try {
      if (toPublish.length > 0) {
        assertOk(await runMutation('toggle_publish', toPublish, () => api.publishArticles(toPublish, 2)), 'publish');
        for (const id of toPublish) applied.set(id, true);
      }
      if (toUnpublish.length > 0) {
        assertOk(await runMutation('toggle_publish', toUnpublish, () => api.publishArticles(toUnpublish, 0)), 'unpublish');
        for (const id of toUnpublish) applied.set(id, false);
      }
    } catch (err) {
      console.error('Failed to toggle published:', err);
      throw new PartialBatchError(
        err instanceof Error ? err.message : 'Failed to toggle published',
        [...applied.keys()]
      );
    } finally {
      applyFlags(applied, (headline, value) => {
        headline.is_published = value;
      });
    }
  }

  /**
   * Toggle the unread flag on each given article, based on its current state.
   * A mixed selection is split so each article flips individually.
   */
  async function toggleUnread(articleIds: number[]): Promise<void> {
    const ids = new Set(articleIds);
    const toRead = headlines.value.filter(h => ids.has(h.id) && !h.is_read).map(h => h.id);
    const toUnread = headlines.value.filter(h => ids.has(h.id) && h.is_read).map(h => h.id);
    const applied: number[] = [];

    try {
      if (toRead.length > 0) {
        await markAsRead(toRead);
        applied.push(...toRead);
      }
      if (toUnread.length > 0) {
        await markAsUnread(toUnread);
        applied.push(...toUnread);
      }
    } catch (err) {
      throw new PartialBatchError(
        err instanceof Error ? err.message : 'Failed to toggle unread',
        applied
      );
    }
  }

  /** Permanently delete several articles in one request. */
  async function deleteArticles(articleIds: number[]): Promise<void> {
    if (articleIds.length === 0) return;
    try {
      await runMutation('delete', articleIds, () => api.deleteArticles(articleIds));

      const feedsStore = useFeedsStore();
      const ids = new Set(articleIds);

      // Adjust feed unread counts for the unread articles being removed.
      const deltas = new Map<number, number>();
      for (const headline of headlines.value) {
        if (!ids.has(headline.id) || headline.is_read) continue;
        deltas.set(headline.feed_id, (deltas.get(headline.feed_id) ?? 0) - 1);
      }
      deltas.forEach((delta, feedId) => feedsStore.updateFeedUnread(feedId, delta));

      headlines.value = headlines.value.filter(h => !ids.has(h.id));

      if (selectedArticle.value && ids.has(selectedArticle.value.id)) {
        selectedArticle.value = null;
      }
      void feedsStore.refreshCounters();
    } catch (err) {
      console.error('Failed to delete articles:', err);
      throw err;
    }
  }

  async function updateNote(articleId: number, note: string) {
    try {
      await runMutation('note', [articleId], () => api.updateArticleNote(articleId, note));

      const headline = headlines.value.find(h => h.id === articleId);
      if (headline) {
        headline.note = note;
      }

      if (selectedArticle.value?.id === articleId) {
        selectedArticle.value.note = note;
      }
    } catch (err) {
      console.error('Failed to update note:', err);
      throw err;
    }
  }

  function setViewMode(mode: string) {
    viewMode.value = mode;
  }

  function setOrderBy(order: string) {
    orderBy.value = order;
  }

  function setSearchQuery(query: string) {
    searchQuery.value = query;
  }

  function clearSelection() {
    selectedArticle.value = null;
  }

  /**
   * Mark every loaded headline as read (Phase 3).
   */
  async function catchupAll(): Promise<void> {
    try {
      const response = await api.catchupAll();
      if (response.status !== 0) {
        throw new Error(response.error ?? 'Failed to mark all articles as read');
      }
      for (const h of headlines.value) h.is_read = true;
      if (selectedArticle.value) selectedArticle.value.is_read = true;
      void useFeedsStore().refreshCounters();
    } catch (err) {
      console.error('Failed to catch up all:', err);
      throw err;
    }
  }

  /**
   * Execute a search against the currently selected feed (Phase 3).
   */
  async function search(
    query: string,
    feedId: number | string,
    isCat: boolean = false,
    language?: string
  ): Promise<void> {
    searchQuery.value = query;
    if (language) searchLanguage.value = language;
    await loadHeadlines(feedId, isCat);
  }

  /** Load the available search languages from the backend. */
  async function loadSearchOptions(): Promise<{ defaultLanguage: string; allLanguages: string[]; showSyntaxHelp: boolean }> {
    const response = await api.getSearchOptions();
    if (response.status === 0) {
      searchLanguage.value = response.content.defaultLanguage;
      return {
        defaultLanguage: response.content.defaultLanguage,
        allLanguages: response.content.allLanguages,
        showSyntaxHelp: response.content.showSyntaxHelp,
      };
    }
    return { defaultLanguage: searchLanguage.value, allLanguages: [], showSyntaxHelp: true };
  }

  /**
   * Assign or unassign a label to an article (Phase 3).
   */
  /** Replace an article's tag list; the backend normalises and returns it. */
  async function updateTags(articleId: number, tags: string[]): Promise<void> {
    try {
      const response = await runMutation('tags', [articleId], () => api.setArticleTags(articleId, tags));
      if (response.status !== 0) throw new Error(response.error ?? 'Failed to update tags');

      const saved = response.content;
      const headline = headlines.value.find(h => h.id === articleId);
      if (headline) headline.tags = saved;
      if (selectedArticle.value?.id === articleId) selectedArticle.value.tags = saved;
    } catch (err) {
      console.error('Failed to update tags:', err);
      throw err;
    }
  }

  /** Set the score for an article. */
  /** Set the score on several articles at once (one RPC/setArticleScore). */
  async function setScoreFor(articleIds: number[], score: number): Promise<void> {
    if (articleIds.length === 0) return;
    const ids = new Set(articleIds);
    try {
      await runMutation('score', articleIds, () => api.setArticleScore(articleIds, score));
      for (const headline of headlines.value) {
        if (ids.has(headline.id)) headline.score = score;
      }
      if (selectedArticle.value && ids.has(selectedArticle.value.id)) {
        selectedArticle.value.score = score;
      }
    } catch (err) {
      console.error('Failed to set score:', err);
      throw err;
    }
  }

  async function setScore(articleId: number, score: number): Promise<void> {
    try {
      await runMutation('score', [articleId], () => api.setArticleScore([articleId], score));
      const headline = headlines.value.find(h => h.id === articleId);
      if (headline) headline.score = score;
      if (selectedArticle.value?.id === articleId) selectedArticle.value.score = score;
    } catch (err) {
      console.error('Failed to set score:', err);
      throw err;
    }
  }

  function reset() {
    // Discard any load still in flight; its finally blocks see the newer
    // sequence and leave the flags alone, so clear them here.
    loadSequence++;
    loading.value = false;
    loadingMore.value = false;
    headlines.value = [];
    selectedArticle.value = null;
    error.value = null;
    notice.value = null;
    feedsWithErrors.value = 0;
    pluginMenuItems.value = [];
    headlinesBefore.value = '';
    isVfeed.value = false;
    searchQuery.value = '';
    hasMore.value = false;
    skip.value = 0;
    skipPast = null;
    cursorId.value = null;
    selectedHeadlineIds.value = new Set();
    fullTextOriginal.clear();
  }

  return {
    // State
    headlines,
    selectedArticle,
    loading,
    refreshing,
    refreshToken,
    contentRevision,
    loadingMore,
    error,
    notice,
    feedsWithErrors,
    feedError,
    feedSiteUrl,
    pluginMenuItems,
    headlinesBefore,
    isVfeed,
    firstIdChanged,
    viewMode,
    searchQuery,
    searchLanguage,
    orderBy,
    hasMore,
    cursorId,
    selectedHeadlineIds,

    // Getters
    unreadCount,
    viewCount,
    selectionCount,
    selectedHeadline,
    cursorIndex,
    cursorHeadline,
    moveCursor,
    setCursor,
    unreadRelativeTo,
    
    // Actions
    loadHeadlines,
    loadMore,
    loadArticle,
    showArticle,
    markAsRead,
    markAsUnread,
    toggleStar,
    togglePublish,
    toggleFullText,
    deleteArticle,
    deleteArticles,
    toggleStarred,
    togglePublished,
    toggleUnread,
    updateNote,
    updateTags,
    suggestTags,
    setScore,
    setScoreFor,
    setViewMode,
    setOrderBy,
    setSearchQuery,
    clearSelection,
    toggleHeadlineSelected,
    selectHeadlinesBy,
    clearHeadlineSelection,
    deselectHeadlineIds,
    loadGeneration,
    catchupAll,
    search,
    loadSearchOptions,
    assignLabel,
    reset,
  };
});
