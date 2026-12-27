/**
 * Feeds Store - Pinia store for feed and category management
 */

import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import api from '../api/client';
import { LegacyApiError } from '../api/legacy';
import { subscribeFailure } from '../utils/subscribeFailure';
import { HOOKS, runPluginHook } from '../utils/pluginHost';
import { syncLegacyCounters, syncLegacyInitParams } from '../utils/legacyPlugins';

export interface Feed {
  id: number;
  title: string;
  unread: number;
  cat_id: number | null;
  feed_url: string;
  site_url: string;
  /** The feed's last update error, or "". */
  error: string;
}

export interface SpecialFeedMeta {
  name: string;
  bg_color: string;
}

export interface Category {
  id: number;
  title: string;
  unread: number;
  parent_id: number | null;
}

export type FeedsByCategoryMap = Map<string, Feed[]>;

const FEED_NOT_FOUND_MESSAGE = 'Feed not found. It may have been removed.';

/** Titles of the virtual feeds, matching the legacy sidebar. */
const SPECIAL_FEED_TITLES: Record<number, string> = {
  [-4]: 'All articles',
  [-3]: 'Fresh articles',
  [-1]: 'Starred articles',
  [-2]: 'Published articles',
  [0]: 'Archived articles',
  [-6]: 'Recently read',
};

export const useFeedsStore = defineStore('feeds', () => {
  // State
  const feeds = ref<Feed[]>([]);
  const categories = ref<Category[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);
  /** null means nothing is selected; 0 is the valid Archived feed. */
  const currentFeedId = ref<number | string | null>(null);
  const currentIsCat = ref(false);
  /** HIDE_READ_FEEDS: hide feeds with no unread articles in the tree. */
  const hideReadFeeds = ref(false);
  /** HIDE_READ_SHOWS_SPECIAL: keep special feeds visible while hiding read. */
  const hideReadShowsSpecial = ref(true);
  /** COMBINED_DISPLAY_MODE: show article content inline instead of a panel. */
  const combinedMode = ref(false);
  /** CDM_ENABLE_GRID: tile the inline articles in a grid on wide screens. */
  const gridEnabled = ref(false);
  /** CDM_EXPANDED: expand every combined-mode row instead of only the active one. */
  const cdmExpanded = ref(true);
  /** WIDESCREEN_MODE: hide the feed tree and let the content use the full width. */
  const wideScreen = ref(false);
  /** SHOW_CONTENT_PREVIEW: show the content preview in headline rows. */
  const showContentPreview = ref(true);
  /** VFEED_GROUP_BY_FEED: insert feed headings in virtual-feed lists. */
  const vfeedGroupByFeed = ref(false);
  /** DEBUG_HEADLINE_IDS: show article/feed ids in the headline row. */
  const debugHeadlineIds = ref(false);
  /** FEEDS_SORT_BY_UNREAD: sort feeds by unread count. */
  const feedsSortByUnread = ref(false);
  /** CONFIRM_FEED_CATCHUP: ask before marking a feed/category read. */
  const confirmFeedCatchup = ref(true);
  /** CDM_AUTO_CATCHUP: mark combined-mode articles read as they scroll past. */
  const cdmAutoCatchup = ref(false);
  /** USER_CSS_THEME currently selected for this user. */
  const currentTheme = ref('');
  /** Theme paths the backend can serve (relative to themes/). */
  const availableThemes = ref<string[]>([]);
  /** Base URL of public.php, from init-params; used for feed icons. */
  const iconsUrl = ref('/public.php');
  /** Signed-in account id, used to namespace per-user local data. */
  const userId = ref(0);
  /** True after a successful feed-tree load, so callers can trust empty lists. */
  const feedsLoaded = ref(false);
  /** Server's global unread count, including archived articles. */
  const globalUnread = ref(0);
  /** Unread counters for the virtual ("special") feeds, keyed by feed id. */
  const specialCounters = ref<Record<number, number>>({});
  /** Total counts for starred/published/archived when nothing is unread. */
  const specialAuxCounters = ref<Record<number, number>>({});
  /** Localized names and tints for the virtual feeds. */
  const specialMeta = ref<Record<number, SpecialFeedMeta>>({});
  /** Legacy _DEFAULT_VIEW_MODE from init-params. */
  const defaultViewMode = ref('adaptive');
  /** Legacy _DEFAULT_VIEW_ORDER_BY from init-params. */
  const defaultViewOrderBy = ref('default');
  /** Hotkey prefixes from the backend map (a, c, f, g, plus plugin ones). */
  const hotkeyPrefixes = ref<string[]>([]);
  /** Backend hotkey map, plugin remaps included; sequences without `|`. */
  const hotkeyMap = ref<Record<string, string>>({});
  /** Recent error-log entries, piggybacked on the counters poll. */
  const recentLogEvents = ref(0);
  /** Daemon health, piggybacked on the counters poll. */
  const daemonIsRunning = ref<boolean | null>(null);
  const daemonStampOk = ref<boolean | null>(null);

  // Getters
  const feedsByCategory = computed((): FeedsByCategoryMap => {
    const result = new Map<string, Feed[]>();
    result.set('uncategorized', []);

    for (const feed of feeds.value) {
      if (feed.cat_id != null) {
        const catKey = String(feed.cat_id);
        const existing = result.get(catKey);
        if (existing) {
          existing.push(feed);
        } else {
          result.set(catKey, [feed]);
        }
      } else {
        const uncategorized = result.get('uncategorized');
        if (uncategorized) {
          uncategorized.push(feed);
        }
      }
    }

    return result;
  });

  const totalUnread = computed(() => {
    return feeds.value.reduce((sum, feed) => sum + feed.unread, 0);
  });

  /** Virtual-feed totals as a Map so the lookup does not index a dynamic key. */
  const specialAuxCountersById = computed(() => {
    const byId = new Map<number, number>();
    for (const [key, value] of Object.entries(specialAuxCounters.value)) {
      const numeric = Number(key);
      if (Number.isFinite(numeric)) byId.set(numeric, value);
    }
    return byId;
  });

  const currentFeed = computed(() => {
    const id = currentFeedId.value;

    if (typeof id !== 'number') return null;

    // A category may legitimately be id 0; check it before the virtual feeds.
    if (currentIsCat.value) {
      return categories.value.find(c => c.id === id);
    }

    if (id <= 0) {
      const title = SPECIAL_FEED_TITLES[id];
      if (!title) return null;

      return {
        id,
        title,
        unread: specialCounters.value[id] ?? 0,
        // Starred/published/archived show their total when nothing is unread,
        // matching the counter the feed tree displays.
        aux: specialAuxCountersById.value.get(id) ?? 0,
        cat_id: null,
        feed_url: '',
        site_url: '',
      };
    }

    return feeds.value.find(f => f.id === id);
  });

  // Actions
  /** Counters as they stand now, for a caller that may have to put them back. */
  function captureCounters() {
    return {
      session,
      feeds: new Map(feeds.value.map(feed => [feed.id, feed.unread] as const)),
      categories: new Map(categories.value.map(cat => [cat.id, cat.unread] as const)),
      special: new Map(
        Object.entries(specialCounters.value).map(([key, unread]) => [Number(key), unread] as const)
      ),
      global: globalUnread.value,
    };
  }

  /**
   * Take back what one request moved, and only that: each counter it touched
   * goes back by the amount that request moved it, so a change another request
   * made meanwhile survives. A request that moved nothing changes nothing.
   *
   * A delta is the wrong way to undo a counter: a decrement at zero is clamped,
   * so adding it back would invent an article. A snapshot from a session that
   * has since been reset is ignored.
   */
  function revertCounters(
    before: ReturnType<typeof captureCounters>,
    after: ReturnType<typeof captureCounters>,
    feedIds: Iterable<number>,
    specialIds: number[] = []
  ): boolean {
    if (before.session !== session) return false;

    const moved = (was: number | undefined, now: number | undefined) => (now ?? 0) - (was ?? 0);
    const takeBack = (current: number, was: number | undefined, now: number | undefined) => {
      const delta = moved(was, now);

      return delta === 0 ? current : Math.max(0, current - delta);
    };

    for (const feedId of feedIds) {
      const feed = feeds.value.find(f => f.id === feedId);
      if (!feed) continue;

      feed.unread = takeBack(feed.unread, before.feeds.get(feedId), after.feeds.get(feedId));

      // Category counters include their subcategories, so the chain above the
      // feed carries the delta this request applied.
      let categoryId = feed.cat_id;
      const seen = new Set<number>();
      while (categoryId !== null && !seen.has(categoryId)) {
        seen.add(categoryId);
        const category = categories.value.find(c => c.id === categoryId);
        if (!category) break;

        category.unread = takeBack(
          category.unread,
          before.categories.get(categoryId),
          after.categories.get(categoryId)
        );
        categoryId = category.parent_id;
      }
    }

    const specialNow = new Map(
      Object.entries(specialCounters.value).map(([key, unread]) => [Number(key), unread] as const)
    );
    for (const specialId of specialIds) {
      const current = specialNow.get(specialId) ?? 0;
      const next = takeBack(current, before.special.get(specialId), after.special.get(specialId));
      if (next === current) continue;

      // Built the way updateSpecialUnread() builds it, so the key never lands in
      // an object literal from a variable.
      specialCounters.value = Object.fromEntries([
        ...Object.entries(specialCounters.value).filter(([key]) => Number(key) !== specialId),
        [String(specialId), next],
      ]);
    }

    globalUnread.value = takeBack(globalUnread.value, before.global, after.global);
    countersChanged();

    return true;
  }

  /**
   * Take over a feed tree. The tree carries its own counter snapshot, taken
   * when its request started; reading articles moves the counters locally while
   * it is in flight, so a snapshot that predates those changes must not put the
   * old numbers back on the badges: the numbers on screen win.
   */
  function applyFeedTree(
    content: Awaited<ReturnType<typeof api.getFeedTree>>['content'],
    stale: boolean
  ) {
    const local = stale ? captureCounters() : null;

    feeds.value = content.feeds;
    categories.value = content.categories;
    feedsLoaded.value = true;
    specialCounters.value = content.special;
    specialAuxCounters.value = content.specialAux;
    specialMeta.value = content.specialMeta;

    const runtime = content.runtime;
    if (runtime) {
      recentLogEvents.value = runtime.recentLogEvents;
      daemonIsRunning.value = runtime.daemonIsRunning;
      daemonStampOk.value = runtime.daemonStampOk;
    }

    if (!local) return;

    for (const feed of feeds.value) {
      const unread = local.feeds.get(feed.id);
      if (typeof unread === 'number') feed.unread = unread;
    }
    for (const category of categories.value) {
      const unread = local.categories.get(category.id);
      if (typeof unread === 'number') category.unread = unread;
    }
    specialCounters.value = Object.fromEntries(local.special);
  }

  /**
   * Apply an answer to the tree request: the tree itself, or the message a
   * foreground load shows. A poll that restores the sidebar also retires the
   * banner an earlier failed load left behind.
   */
  function applyTreeAnswer(
    response: Awaited<ReturnType<typeof api.getFeedTree>>,
    options: { background: boolean; generation: number; pending: number }
  ) {
    if (response.status === 0) {
      applyFeedTree(response.content, countersStale(options.generation, options.pending));
      if (treeError !== null && error.value === treeError) error.value = null;
      treeError = null;

      return;
    }

    if (options.background) {
      // The poll runs while someone is reading: a failed sidebar refresh must
      // not push an error banner into the headline list.
      console.warn('Background feed tree refresh failed:', response.error ?? response.status);

      return;
    }

    error.value = treeError = response.error ?? 'Failed to load feeds';
  }

  function reportTreeFailure(err: unknown, background: boolean) {
    if (!background) {
      error.value = treeError = err instanceof Error ? err.message : 'Unknown error';
    }
    console.error('Failed to load feeds:', err);
  }

  async function loadFeeds(options: { background?: boolean } = {}) {
    // A poll must not invalidate a load someone is waiting for: the reload after
    // a subscription would be dropped by a poll that started later, and a failed
    // poll would leave the new feed out of the sidebar.
    if (options.background && foregroundLoads.size > 0) return;

    // A slower answer must not put an older tree back on top of a newer one, and
    // reset() bumps this so an answer that outlives a logout is dropped.
    const sequence = (treeSequence += 1);
    const token = (loadToken += 1);
    if (!options.background) {
      foregroundLoads.add(token);
      loading.value = true;
      error.value = null;
      treeError = null;
    }
    // A tree answer is only as new as the moment its request started.
    const generation = countersGeneration;
    const pending = pendingMutations;

    try {
      const response = await api.getFeedTree();

      if (sequence !== treeSequence) return;

      applyTreeAnswer(response, {
        background: options.background === true,
        generation,
        pending,
      });
    } catch (err) {
      reportTreeFailure(err, options.background === true);
    } finally {
      if (!options.background) {
        // The spinner belongs to the loads, not to the newest sequence: a poll
        // that bumps the sequence would otherwise leave it on forever.
        foregroundLoads.delete(token);
        if (foregroundLoads.size === 0) loading.value = false;
      }
    }
  }

  function selectFeed(feedId: number | string, isCat: boolean = false) {
    currentFeedId.value = feedId;
    currentIsCat.value = isCat;
  }

  /** Ids of a category and every category below it. */
  function categorySubtreeIds(rootId: number): Set<number> {
    const ids = new Set<number>([rootId]);
    let changed = true;

    while (changed) {
      changed = false;
      for (const category of categories.value) {
        if (
          category.parent_id !== null &&
          ids.has(category.parent_id) &&
          !ids.has(category.id)
        ) {
          ids.add(category.id);
          changed = true;
        }
      }
    }

    return ids;
  }

  /** Apply a delta to every category above the given one. */
  function adjustCategoryAncestors(categoryId: number, delta: number) {
    let parentId = categories.value.find(c => c.id === categoryId)?.parent_id ?? null;
    const seen = new Set<number>();

    while (parentId !== null && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = categories.value.find(c => c.id === parentId);
      if (!parent) break;

      parent.unread = Math.max(0, parent.unread + delta);
      parentId = parent.parent_id;
    }
  }

  /**
   * Counter snapshots the server sends are older than any read-state change
   * made while they were in flight, so applying one blindly pulls the badges
   * back up. Every local counter change bumps a generation, every mutation in
   * flight is counted, and a snapshot is dropped when either moved on; the
   * reader sees the numbers only ever follow their own actions, and a re-read
   * catches up with the server.
   */
  let countersGeneration = 0;
  /** Bumped by every tree request and by reset(), so a stale answer is dropped. */
  let treeSequence = 0;
  /**
   * Loads whose caller is waiting for the answer; the spinner belongs to them.
   * Keyed per load, so a load reset() dropped cannot clear the spinner of the
   * one that replaced it.
   */
  const foregroundLoads = new Set<number>();
  let loadToken = 0;
  /** The message the last failed foreground load put in `error`, if any. */
  let treeError: string | null = null;
  let pendingMutations = 0;
  let countersRequest: Promise<boolean> | null = null;
  let countersRerun = false;
  /** Bumped by reset(), so a rollback from the session that ended is ignored. */
  let session = 0;

  const countersChanged = () => {
    countersGeneration += 1;
  };

  /** True when a snapshot started under these values predates a local change. */
  const countersStale = (generation: number, pending: number) =>
    pending > 0 || pending !== pendingMutations || generation !== countersGeneration;

  /**
   * A read/unread mutation is going out. The server state moves while it is in
   * flight, so any snapshot that overlaps it has to be dropped.
   */
  function beginCounterMutation() {
    pendingMutations += 1;
  }

  function endCounterMutation() {
    pendingMutations = Math.max(0, pendingMutations - 1);
    countersChanged();
    // A snapshot dropped while the mutation was in flight waits for the last
    // mutation to finish; re-reading before that only fetches the same numbers.
    if (countersRerun && pendingMutations === 0) {
      countersRerun = false;
      void refreshCounters();
    }
  }

  function updateFeedUnread(feedId: number, delta: number) {
    // The global counter covers every feed, including rows whose feed is not in
    // the tree (archived articles), so it moves even when the feed lookup fails.
    globalUnread.value = Math.max(0, globalUnread.value + delta);
    countersChanged();

    const feed = feeds.value.find(f => f.id === feedId);
    if (!feed) return;

    // Propagate the actual clamped change, not the requested delta. A second
    // decrement at zero must not reduce the category counter again.
    const previous = feed.unread;
    feed.unread = Math.max(0, previous + delta);
    const actualDelta = feed.unread - previous;
    if (actualDelta === 0) return;

    // Category counters include their subcategories, so propagate the change
    // up the whole ancestor chain.
    let categoryId: number | null = feed.cat_id;
    const seen = new Set<number>();

    while (categoryId !== null && !seen.has(categoryId)) {
      seen.add(categoryId);
      const category = categories.value.find(c => c.id === categoryId);
      if (!category) break;

      category.unread = Math.max(0, category.unread + actualDelta);
      categoryId = category.parent_id;
    }
  }

  /**
   * Re-read every counter, e.g. after an article action changed unread state.
   * Concurrent calls share one request; a snapshot that a local change made
   * obsolete is dropped and the request is repeated once. Resolves false when
   * the server's numbers never landed, so a caller that rolled something back
   * knows the badges still need its own correction.
   */
  async function refreshCounters(): Promise<boolean> {
    if (countersRequest) {
      countersRerun = true;
      return countersRequest;
    }

    let applied = false;

    countersRequest = (async () => {
      const generation = countersGeneration;
      const pending = pendingMutations;

      try {
        const response = await api.getCounters();

        if (response.status !== 0) return false;

        if (countersStale(generation, pending)) {
          countersRerun = true;
          return false;
        }

        // The Dojo client fed plugin JS a flat list of counters before and after
        // applying them; plugins (favicon badges, for one) still expect that.
        globalUnread.value = response.content.global;
        const legacyCounters = [
          { id: 'global-unread', kind: '', counter: globalUnread.value },
          ...feeds.value.map((feed) => ({
            id: feed.id,
            kind: 'feed',
            counter: feed.unread ?? 0,
            auxcounter: 0,
            markedcounter: 0,
            publishedcounter: 0,
            error: '',
            ts: 0,
            updated: '',
          })),
          ...categories.value.map((category) => ({
            id: category.id,
            kind: 'cat',
            counter: category.unread ?? 0,
          })),
        ];
        // The Dojo bridge and the plugin hooks only paint what is already
        // decided here; a page without them must not turn a landed snapshot
        // into a failed one.
        try {
          runPluginHook(HOOKS.COUNTERS_RECEIVED, legacyCounters);
        } catch (err) {
          console.warn('Counter hook failed:', err);
        }

        specialCounters.value = response.content.special;
        specialAuxCounters.value = response.content.specialAux;

        for (const feed of feeds.value) {
          const unread = response.content.feeds[feed.id];
          if (typeof unread === 'number') feed.unread = unread;
        }

        for (const category of categories.value) {
          const unread = response.content.categories[category.id];
          if (typeof unread === 'number') category.unread = unread;
        }

        const runtime = response.content.runtime;
        if (runtime) {
          recentLogEvents.value = runtime.recentLogEvents;
          daemonIsRunning.value = runtime.daemonIsRunning;
          daemonStampOk.value = runtime.daemonStampOk;
        }

        try {
          syncLegacyCounters(
            Object.fromEntries(feeds.value.map((feed) => [feed.id, feed.unread ?? 0])),
            globalUnread.value,
            specialCounters.value
          );
          runPluginHook(HOOKS.COUNTERS_PROCESSED, legacyCounters);
        } catch (err) {
          console.warn('Legacy counters bridge failed:', err);
        }
        applied = true;

        return true;
      } catch (err) {
        console.error('Failed to refresh counters:', err);

        return false;
      }
    })();

    try {
      await countersRequest;
    } finally {
      countersRequest = null;
    }

    if (countersRerun && pendingMutations === 0) {
      countersRerun = false;

      // The repeat exists for a mutation that landed mid-request; its failure
      // does not take back numbers this request already applied.
      return (await refreshCounters()) || applied;
    }

    return applied;
  }

  /**
   * Adjust a virtual feed's counter (All articles, Fresh, Starred...). Their
   * counters only arrive from `getAllCounters()`, so without this the badge
   * would sit still while catch-up marks rows read in that view.
   */
  function updateSpecialUnread(feedId: number, delta: number) {
    const entries = Object.entries(specialCounters.value);
    const current = entries.find(([key]) => Number(key) === feedId)?.[1] ?? 0;
    const next = Math.max(0, current + delta);
    if (next === current) return;

    specialCounters.value = Object.fromEntries([
      ...entries.filter(([key]) => Number(key) !== feedId),
      [String(feedId), next],
    ]);
    countersChanged();
  }

  function updateCategoryUnread(catId: number, delta: number) {
    const cat = categories.value.find(c => c.id === catId);
    if (cat) {
      cat.unread = Math.max(0, cat.unread + delta);
      countersChanged();
    }
  }

  function reset() {
    // Any answer still in flight belongs to the session that just ended.
    session += 1;
    treeSequence += 1;
    foregroundLoads.clear();
    loading.value = false;
    treeError = null;
    feeds.value = [];
    categories.value = [];
    currentFeedId.value = null;
    currentIsCat.value = false;
    specialCounters.value = {};
    specialAuxCounters.value = {};
    userId.value = 0;
    feedsLoaded.value = false;
    globalUnread.value = 0;
    error.value = null;
  }

  // ============================================
  // Feed & category management (Phase 3)
  // ============================================

  /**
   * Subscribe to a URL. The backend follows a page's `link rel=alternate` and
   * subscribes by itself when exactly one feed is advertised; when several are,
   * nothing is added and `feeds` lists them for the caller to choose from.
   *
   * `code` is the legacy Feeds/add status (0/1 success, 3 HTML page without
   * feeds, 5 download failed, 6 invalid content, 2 invalid URL), so callers can
   * tell "no feed found here" from a real failure and offer RSS Finder.
   */
  /**
   * A failed `Feeds/add` response: the backend's sentence (empty when it sent
   * none, so the caller can use the code's wording) and the legacy code.
   * The serialised `E_… {json}` stays in `ApiResponse.error`.
   */
  /**
   * `"E_UNAUTHORIZED {\"info\":\"session expired\"}"` → `"E_UNAUTHORIZED"`.
   *
   * `LegacyApiError` formats its message for logs; a dialog should show the
   * identifier without the JSON payload.
   */
  function errorIdentifier(value: string): string {
    return value.split(' ', 1)[0] || '';
  }

  function feedFailureFromResponse(response: { error?: string; code?: number; message?: string }) {
    const code = response.code ?? -1;

    // Without a legacy code there is nothing to map: the identifier `wrap()`
    // left in `error` (E_SCHEMA_MISMATCH during an upgrade, E_UNAUTHORIZED when
    // the session expired) is the only explanation there is, so show it instead
    // of a generic line.
    return {
      code,
      message: (response.message ?? '') || (code === -1 ? errorIdentifier(response.error ?? '') : ''),
    };
  }

  /**
   * A thrown subscribe error. A `LegacyApiError`'s own message is
   * "E_… {json}", so only its `params.message` is shown; anything else (a
   * network failure, a bug) keeps its message.
   */
  function feedFailureFromException(err: unknown) {
    const params = (err instanceof LegacyApiError ? err.params : {}) as Record<string, unknown>;
    const code = Number(params.code ?? -1);
    const backendMessage = typeof params.message === 'string' ? params.message : '';
    let message = backendMessage;

    if (!message && code === -1 && err instanceof Error) {
      // A LegacyApiError's message is "E_… {json}": keep the identifier and
      // drop the payload. Any other error keeps its whole message.
      message = err instanceof LegacyApiError ? errorIdentifier(err.message) : err.message;
    }

    return { code, message };
  }

  async function addFeed(
    feedUrl: string,
    options: import('../api/legacyEndpoints').AddFeedOptions = {}
  ): Promise<{ ok: boolean; feeds: Array<{ url: string; title: string }>; code: number; message: string }> {
    try {
      // Feeds/add does not accept a custom title; the feed keeps its own title.
      const response = await api.addFeed(feedUrl, options);
      if (response.status === 0) {
        if (response.content.feeds.length > 0) {
          return { ok: false, feeds: response.content.feeds, code: response.content.code, message: '' };
        }
        await loadFeeds();
        // The feed was added, but the tree refresh may have failed. Surface it
        // instead of closing the dialog as if everything succeeded.
        return { ok: true, feeds: [], code: response.content.code, message: error.value ?? '' };
      }
      const failure = feedFailureFromResponse(response);
      // The reader alert shows this, so it goes through the same mapping as the
      // dialogs: the backend sentence when there is one, the code's own line
      // otherwise (an invalid URL reads differently from a read-only account).
      error.value = subscribeFailure(failure.code, failure.message);
      return { ok: false, feeds: [], code: failure.code, message: failure.message };
    } catch (err) {
      const failure = feedFailureFromException(err);
      error.value = subscribeFailure(failure.code, failure.message);
      return { ok: false, feeds: [], code: failure.code, message: failure.message };
    }
  }

  /**
   * Remove a feed. Without `purgeArticles` this is an unsubscribe: the backend
   * keeps starred articles in Archived. With it, the feed's articles go too.
   */
  async function removeFeed(feedId: number, purgeArticles = false): Promise<boolean> {
    try {
      const response = await api.removeFeed(feedId, purgeArticles);
      if (response.status === 0) {
        feeds.value = feeds.value.filter(f => f.id !== feedId);
        if (currentFeedId.value === feedId && !currentIsCat.value) {
          currentFeedId.value = null;
        }
        return true;
      }
      error.value = response.error ?? 'Failed to delete feed';
      return false;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to delete feed';
      return false;
    }
  }

  /** Delete a feed together with its articles, including the starred ones. */
  async function deleteFeed(feedId: number): Promise<boolean> {
    return removeFeed(feedId, true);
  }

  /** Load a single feed's editable settings. */
  async function loadFeedDetails(feedId: number) {
    try {
      const response = await api.getFeedDetails(feedId);
      if (response.status === 0) {
        // A previous details failure must not linger after a successful load.
        if (error.value === FEED_NOT_FOUND_MESSAGE) error.value = null;
        return response.content;
      }

      const message = response.error ?? '';
      error.value = message.startsWith('E_FEED_NOT_FOUND')
        ? FEED_NOT_FOUND_MESSAGE
        : (message || 'Failed to load feed');
      return null;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to load feed';
      return null;
    }
  }

  /** Persist changes to a feed's settings, then refresh the tree. */
  async function saveFeed(
    feedId: number,
    changes: Partial<Omit<import('../api/legacyEndpoints').FeedDetails, 'id'>>,
    pluginFields: Record<string, string> = {}
  ): Promise<boolean> {
    try {
      const response = await api.saveFeed(feedId, changes, pluginFields);
      if (response.status === 0) {
        await loadFeeds();
        return true;
      }

      const message = response.error ?? '';
      error.value = message.startsWith('E_DUPLICATE_FEED')
        ? 'A feed with this URL already exists.'
        : (message || 'Failed to save feed');
      return false;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to save feed';
      return false;
    }
  }

  async function purgeFeed(): Promise<boolean> {
    try {
      // Purging is a scheduled/CLI operation; there is no backend.php method.
      const response = await api.purgeFeed();
      return response.status === 0;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to purge feed';
      return false;
    }
  }

  async function createCategory(title: string): Promise<boolean> {
    try {
      const response = await api.createCategory(title);
      if (response.status === 0) {
        await loadFeeds();
        return true;
      }
      error.value = response.error ?? 'Failed to create category';
      return false;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to create category';
      return false;
    }
  }

  async function deleteCategory(categoryId: number): Promise<boolean> {
    try {
      const response = await api.deleteCategory(categoryId);
      if (response.status === 0) {
        categories.value = categories.value.filter(c => c.id !== categoryId);
        if (currentFeedId.value === categoryId && currentIsCat.value) {
          currentFeedId.value = null;
          currentIsCat.value = false;
        }
        return true;
      }
      error.value = response.error ?? 'Failed to delete category';
      return false;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to delete category';
      return false;
    }
  }

  async function renameCategory(categoryId: number, title: string): Promise<boolean> {
    try {
      const response = await api.renameCategory(categoryId, title);
      if (response.status === 0) {
        const cat = categories.value.find(c => c.id === categoryId);
        if (cat) cat.title = title;
        return true;
      }
      return false;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to rename category';
      return false;
    }
  }

  /**
   * Clear the counters a full catch-up makes the server report as zero. A time
   * window leaves newer articles unread, so it is left to the server counters.
   */
  function clearCatchupCounters(feedId: number | string, isCat: boolean) {
    const numericId = Number(feedId);

    if (!isCat) {
      const feed = feeds.value.find(f => f.id === numericId);
      if (feed) updateFeedUnread(feed.id, -feed.unread);
      return;
    }

    if (!Number.isFinite(numericId)) return;

    const ids = categorySubtreeIds(numericId);
    const unread = feeds.value
      .filter(feed => feed.cat_id !== null && ids.has(feed.cat_id))
      .reduce((sum, feed) => sum + feed.unread, 0);

    for (const feed of feeds.value) {
      if (feed.cat_id !== null && ids.has(feed.cat_id)) feed.unread = 0;
    }
    for (const category of categories.value) {
      if (ids.has(category.id)) category.unread = 0;
    }
    if (unread > 0) adjustCategoryAncestors(numericId, -unread);
  }

  /**
   * Mark everything in a feed/category as read.
   *
   * `mode` mirrors the legacy "Mark as read" dropdown: 'all' (default) or a
   * time window ('1day'/'1week'/'2week') that only marks older articles.
   */
  async function catchupFeed(
    feedId: number | string,
    isCat: boolean = false,
    mode: string = 'all'
  ): Promise<boolean> {
    let cleared = false;

    beginCounterMutation();
    try {
      const response = await api.catchupFeed(feedId, isCat, mode);
      if (response.status === 0) {
        if (mode === 'all') clearCatchupCounters(feedId, isCat);
        cleared = true;
      }
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to mark feed as read';
    } finally {
      endCounterMutation();
    }

    // The server counters are authoritative for both full and windowed catchups.
    if (cleared) void refreshCounters();
    return cleared;
  }

  /**
   * Persist the current feed/category order and category membership.
   *
   * The tree is sent to `Pref_Feeds/savefeedorder`; on success the server order
   * is authoritative, so the feed list is reloaded.
   */
  async function saveOrder(): Promise<boolean> {
    try {
      const response = await api.saveFeedOrder(categories.value, feeds.value);
      if (response.status === 0) {
        await loadFeeds();
        return true;
      }
      error.value = response.error ?? 'Failed to save feed order';
      return false;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to save feed order';
      return false;
    }
  }

  /** Toggle the HIDE_READ_FEEDS preference and persist it. */
  async function toggleHideRead(): Promise<boolean> {
    const next = !hideReadFeeds.value;
    try {
      const response = await api.setPref('HIDE_READ_FEEDS', next ? '1' : '0');
      if (response.status === 0) {
        hideReadFeeds.value = next;
        return true;
      }
      error.value = response.error ?? 'Failed to save preference';
      return false;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to save preference';
      return false;
    }
  }

  /** Read the display preferences the tree needs from RPC/sanityCheck. */
  async function loadDisplayPrefs(): Promise<void> {
    try {
      const response = await api.getInitParams();
      if (response.status !== 0) return;
      const params = response.content;

      userId.value = Number(params.user_id) || 0;
      // Plugins read the same init-params through App.getInitParam() and the
      // HOOK_PARAMS_LOADED hook.
      syncLegacyInitParams(params as Record<string, unknown>);
      runPluginHook(HOOKS.PARAMS_LOADED, params);

      hideReadFeeds.value = Number(params.hide_read_feeds) === 1;
      hideReadShowsSpecial.value = Number(params.hide_read_shows_special) === 1;
      combinedMode.value = Number(params.combined_display_mode) === 1;
      gridEnabled.value = Number(params.cdm_enable_grid) === 1;
      cdmExpanded.value =
        params.cdm_expanded === undefined ||
        params.cdm_expanded === '' ||
        Number(params.cdm_expanded) !== 0;
      wideScreen.value = Number(params.widescreen) === 1;
      showContentPreview.value = Number(params.show_content_preview) !== 0;
      vfeedGroupByFeed.value = Number(params.vfeed_group_by_feed) === 1;
      debugHeadlineIds.value = Number(params.debug_headline_ids) === 1;
      feedsSortByUnread.value = Number(params.feeds_sort_by_unread) === 1;
      if (typeof params.default_view_mode === 'string' && params.default_view_mode !== '') {
        defaultViewMode.value = params.default_view_mode;
      }
      if (typeof params.default_view_order_by === 'string' && params.default_view_order_by !== '') {
        defaultViewOrderBy.value = params.default_view_order_by;
      }
      confirmFeedCatchup.value = Number(params.confirm_feed_catchup) !== 0;
      cdmAutoCatchup.value = Number(params.cdm_auto_catchup) === 1;
      currentTheme.value = typeof params.theme === 'string' ? params.theme : '';
      availableThemes.value = Array.isArray(params.available_themes)
        ? params.available_themes.filter((theme): theme is string => typeof theme === 'string')
        : [];
      // public.php streams a feed's icon; the backend tells us the base URL so
      // the app works behind a sub-path install.
      if (typeof params.icons_url === 'string' && params.icons_url !== '') {
        iconsUrl.value = params.icons_url;
      }

      // `hotkeys` is [prefixes, map]; the map is plugin-merged. Drop the
      // "|mnemonic" suffix the help panel uses so lookup can compare sequences.
      const hotkeys = params.hotkeys;
      if (Array.isArray(hotkeys) && hotkeys.length === 2 && Array.isArray(hotkeys[0])) {
        hotkeyPrefixes.value = hotkeys[0].map((prefix) => String(prefix));
        const rawMap = hotkeys[1];
        if (typeof rawMap === 'object' && rawMap !== null) {
          const normalized: Record<string, string> = {};
          for (const [sequence, action] of Object.entries(rawMap as Record<string, unknown>)) {
            normalized[sequence.replace(/\|.*$/, '')] = String(action);
          }
          hotkeyMap.value = normalized;
        }
      }
    } catch (err) {
      console.error('Failed to load display preferences:', err);
    }
  }

  /** Toggle COMBINED_DISPLAY_MODE (inline article content) and persist it. */
  async function toggleCombinedMode(): Promise<boolean> {
    const next = !combinedMode.value;
    try {
      const response = await api.setPref('COMBINED_DISPLAY_MODE', next ? '1' : '0');
      if (response.status === 0) {
        combinedMode.value = next;
        return true;
      }
      error.value = response.error ?? 'Failed to save preference';
      return false;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to save preference';
      return false;
    }
  }

  /** Toggle CDM_EXPANDED (expand all combined rows vs. only the active one). */
  async function toggleCdmExpanded(): Promise<boolean> {
    const next = !cdmExpanded.value;
    try {
      const response = await api.setPref('CDM_EXPANDED', next ? '1' : '0');
      if (response.status === 0) {
        cdmExpanded.value = next;
        return true;
      }
      error.value = response.error ?? 'Failed to save preference';
      return false;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to save preference';
      return false;
    }
  }

  /** Toggle WIDESCREEN_MODE and persist it. */
  async function toggleWideScreen(): Promise<boolean> {
    const next = !wideScreen.value;
    try {
      const response = await api.setPref('WIDESCREEN_MODE', next ? '1' : '0');
      if (response.status === 0) {
        wideScreen.value = next;
        return true;
      }
      error.value = response.error ?? 'Failed to save preference';
      return false;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to save preference';
      return false;
    }
  }

  /**
   * Move a feed one position up/down within its category group, then persist.
   *
   * `delta` is -1 or 1. The move is bounded to the feed's own category so it
   * cannot be dragged across categories by accident.
   */
  async function moveFeed(feedId: number, delta: -1 | 1): Promise<boolean> {
    const feed = feeds.value.find(f => f.id === feedId);
    if (!feed) return false;

    const group = feeds.value.filter(f => (f.cat_id ?? null) === (feed.cat_id ?? null));
    const groupIndex = group.findIndex(f => f.id === feedId);
    const target = groupIndex + delta;
    if (target < 0 || target >= group.length) return false;

    // Indices into the full feeds array, so the swap works in place.
    const from = feeds.value.indexOf(feed);
    const to = feeds.value.indexOf(group[target]);
    const [moved] = feeds.value.splice(from, 1);
    feeds.value.splice(to, 0, moved);

    return saveOrder();
  }

  /** Sidebar order: special feeds, categories, then feeds. */
  function navigationEntries(): Array<{ id: number; isCat: boolean; unread: number }> {
    const entries: Array<{ id: number; isCat: boolean; unread: number }> = [];
    for (const id of [-4, -3, -1, -2, 0, -6]) {
      entries.push({ id, isCat: false, unread: specialCounters.value[id] ?? 0 });
    }
    for (const category of categories.value) {
      entries.push({ id: category.id, isCat: true, unread: category.unread ?? 0 });
    }
    for (const feed of feeds.value) {
      entries.push({ id: feed.id, isCat: false, unread: feed.unread ?? 0 });
    }
    return entries;
  }

  /** Next/previous feed or category in sidebar order, wrapping around. */
  function nextFeed(direction: 1 | -1 = 1): { id: number; isCat: boolean } | null {
    const entries = navigationEntries();
    if (entries.length === 0) return null;
    const currentIndex = entries.findIndex(
      entry => entry.id === currentFeedId.value && entry.isCat === currentIsCat.value
    );
    const start = currentIndex >= 0 ? currentIndex : direction > 0 ? -1 : 0;
    for (let step = 1; step <= entries.length; step++) {
      const entry = entries[(start + direction * step + entries.length * 2) % entries.length];
      if (!(entry.id === currentFeedId.value && entry.isCat === currentIsCat.value)) {
        return { id: entry.id, isCat: entry.isCat };
      }
    }
    return null;
  }

  /** Next feed/category with unread articles in the requested direction. */
  function nextUnreadFeed(direction: 1 | -1 = 1): { id: number; isCat: boolean } | null {
    const entries = navigationEntries();
    if (entries.length === 0) return null;
    const currentIndex = entries.findIndex(
      entry => entry.id === currentFeedId.value && entry.isCat === currentIsCat.value
    );
    const start = currentIndex >= 0 ? currentIndex : direction > 0 ? -1 : 0;
    for (let step = 1; step <= entries.length; step++) {
      const entry = entries[(start + direction * step + entries.length * 2) % entries.length];
      if (
        entry.unread > 0 &&
        !(entry.id === currentFeedId.value && entry.isCat === currentIsCat.value)
      ) {
        return { id: entry.id, isCat: entry.isCat };
      }
    }
    return null;
  }

  /** Toggle VFEED_GROUP_BY_FEED and persist it. */
  async function toggleVfeedGroup(): Promise<boolean> {
    const next = !vfeedGroupByFeed.value;
    try {
      const response = await api.setPref('VFEED_GROUP_BY_FEED', next ? '1' : '0');
      if (response.status === 0) {
        vfeedGroupByFeed.value = next;
        return true;
      }
      error.value = response.error ?? 'Failed to save preference';
      return false;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to save preference';
      return false;
    }
  }

  /** Toggle CDM_ENABLE_GRID and persist it. */
  async function toggleGrid(): Promise<boolean> {
    const next = !gridEnabled.value;
    try {
      const response = await api.setPref('CDM_ENABLE_GRID', next ? '1' : '0');
      if (response.status === 0) {
        gridEnabled.value = next;
        return true;
      }
      error.value = response.error ?? 'Failed to save preference';
      return false;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to save preference';
      return false;
    }
  }

  /** Move a feed next to another feed in the same category, then persist. */
  async function moveFeedTo(feedId: number, targetFeedId: number): Promise<boolean> {
    if (feedId === targetFeedId) return false;

    const feed = feeds.value.find(f => f.id === feedId);
    const target = feeds.value.find(f => f.id === targetFeedId);
    if (!feed || !target) return false;
    if ((feed.cat_id ?? null) !== (target.cat_id ?? null)) return false;

    const from = feeds.value.indexOf(feed);
    const to = feeds.value.indexOf(target);
    feeds.value.splice(from, 1);
    feeds.value.splice(to, 0, feed);
    return saveOrder();
  }

  /** Move a category one position up/down, then persist. */
  async function moveCategory(categoryId: number, delta: -1 | 1): Promise<boolean> {
    const index = categories.value.findIndex(c => c.id === categoryId);
    if (index === -1) return false;
    const target = index + delta;
    if (target < 0 || target >= categories.value.length) return false;

    const [moved] = categories.value.splice(index, 1);
    categories.value.splice(target, 0, moved);

    return saveOrder();
  }

  return {
    // State
    feeds,
    categories,
    loading,
    error,
    currentFeedId,
    currentIsCat,
    hideReadFeeds,
    hideReadShowsSpecial,
    combinedMode,
    gridEnabled,
    cdmExpanded,
    wideScreen,
    showContentPreview,
    vfeedGroupByFeed,
    debugHeadlineIds,
    feedsSortByUnread,
    confirmFeedCatchup,
    cdmAutoCatchup,
    currentTheme,
    availableThemes,
    iconsUrl,
    userId,
    feedsLoaded,
    globalUnread,
    specialCounters,
    specialAuxCounters,
    specialMeta,
    defaultViewMode,
    defaultViewOrderBy,
    hotkeyPrefixes,
    hotkeyMap,
    recentLogEvents,
    daemonIsRunning,
    daemonStampOk,

    // Getters
    feedsByCategory,
    totalUnread,
    currentFeed,

    // Actions
    loadFeeds,
    selectFeed,
    categorySubtreeIds,
    updateFeedUnread,
    updateCategoryUnread,
    updateSpecialUnread,
    captureCounters,
    revertCounters,
    refreshCounters,
    beginCounterMutation,
    endCounterMutation,
    addFeed,
    loadFeedDetails,
    saveFeed,
    removeFeed,
    deleteFeed,
    purgeFeed,
    createCategory,
    deleteCategory,
    renameCategory,
    catchupFeed,
    saveOrder,
    moveFeed,
    moveFeedTo,
    nextFeed,
    nextUnreadFeed,
    toggleVfeedGroup,
    toggleGrid,
    moveCategory,
    toggleCdmExpanded,
    toggleWideScreen,
    toggleHideRead,
    toggleCombinedMode,
    loadDisplayPrefs,
    reset,
  };
});
