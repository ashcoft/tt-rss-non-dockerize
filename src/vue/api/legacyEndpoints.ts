/**
 * Response adapters for the legacy `backend.php` handlers.
 *
 * Each function maps a verified legacy payload onto the shapes the Vue stores
 * expect. The mappings were derived from live responses captured against a
 * real tt-rss instance (PHP 8.4 + PostgreSQL); see VITE_MIGRATION.md.
 *
 * Nothing here invents data: when a handler does not return a field the client
 * needs, the adapter either derives it from another real field or reports a
 * `LegacyProtocolError` so the caller fails loudly instead of silently showing
 * an empty UI.
 */

import {
  expectArray,
  expectObject,
  LegacyApiError,
  LegacyProtocolError,
  LegacyUnsupportedOperation,
  type LegacyBackend,
  type LegacyParams,
  type LegacyResponse,
} from './legacy';

// Legacy handler constants (classes/Feeds.php).
export const FEED_ARCHIVED = 0;
export const FEED_STARRED = -1;
export const FEED_PUBLISHED = -2;
export const FEED_FRESH = -3;
export const FEED_ALL = -4;
export const FEED_RECENTLY_READ = -6;

export const CATEGORY_UNCATEGORIZED = 0;
export const CATEGORY_SPECIAL = -1;
export const CATEGORY_LABELS = -2;

const SPECIAL_FEED_IDS = new Set([-4, -3, -1, -2, 0, -6]);

/** Feeds::view hardcodes its page size; `limit` is not honoured. */
export const HEADLINES_PAGE_SIZE = 30;

export interface AdaptedFeed {
  id: number;
  title: string;
  unread: number;
  cat_id: number | null;
  feed_url: string;
  site_url: string;
  /** True when the backend has a cached favicon for this feed. */
  has_icon: boolean;
  /** Absolute icon URL from getfeedtree, or "". */
  icon: string;
  /** Tint used behind the feed name in the tree. */
  bg_color: string;
  /** The feed's last update error, or "". */
  error: string;
  /** The feed's last update time as the backend formatted it. */
  updated: string;
}

export interface AdaptedCategory {
  id: number;
  title: string;
  unread: number;
  parent_id: number | null;
  /** Tint used behind the category name in the tree. */
  bg_color: string;
}

export interface AdaptedSpecialFeedMeta {
  name: string;
  bg_color: string;
}

export interface AdaptedEnclosure {
  content_url: string;
  content_type: string;
  title: string;
  duration: string;
  width: number;
  height: number;
  /** YouTube id resolved by the backend, including cached enclosures. */
  youtube_id: string;
}

export interface AdaptedHeadline {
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
  /** Attachments the backend reports as `enclosures.entries`. */
  enclosures: AdaptedEnclosure[];
  /** Thumbnail URL for the article (from its first image enclosure), or ''. */
  image_preview: string;
  /** Whether enclosure media may be rendered inline. */
  enclosuresCanInline: boolean;
  /** True when "Do not embed media" turns off inline enclosure media, so enclosures render as links. */
  enclosuresInlineTextOnly: boolean;
  /** Whether the reader's settings disable media entirely. */
  enclosuresMediaDisabled: boolean;
  /** Whether image attachments are always shown inline. */
  enclosuresAlwaysDisplay: boolean;
  /** The feed's background colour, used to tint its label in combined mode. */
  feed_bg_color: string;
  /** Plugin-provided article buttons (parsed from the backend's HTML). */
  pluginButtons: AdaptedPluginButton[];
  /** Plugin-provided buttons rendered on the left of the headline row. */
  pluginLeftButtons: AdaptedPluginButton[];
  /** The headline's feed site URL, for the row's feed icon/pill. */
  feed_site_url: string;
  /** True when the headline's feed has a cached icon. */
  feed_has_icon: boolean;
  /** Content language from the backend. */
  lang: string;
  /** Localized import date shown as the row tooltip. */
  imported: string;
}

/** One plugin-provided entry in the headlines Select menu. */
export interface AdaptedPluginSelectItem {
  value: string;
  title: string;
  /** `<option></option>` separators from the plugin markup. */
  separator: boolean;
}

/**
 * A plugin article button. The backend emits raw HTML with an inline
 * `onclick="Plugins.<Class>.<method>(<id>)"`; the plugin name and method are
 * extracted so the Vue side can invoke the same handler through its own
 * registry instead of relying on a Dojo global.
 */
export interface AdaptedPluginButton {
  plugin: string;
  method: string;
  icon: string;
  title: string;
}

export interface AdaptedLabel {
  id: number;
  caption: string;
  fg_color: string;
  bg_color: string;
  unread: number;
}

interface LegacyCounters {
  feeds: Map<number, number>;
  /** Total counters for starred/published/archived, before unread filtering. */
  feedsAux: Map<number, number>;
  categories: Map<number, number>;
  /** Server-wide unread count, including archived articles. */
  global: number;
  runtime: AdaptedRuntimeInfo | null;
}

function asString(value: unknown, fallback = ''): string {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  // Objects/arrays have no meaningful string form; the backend sometimes sends
  // null-ish placeholders for absent fields, which fall back instead.
  return fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return fallback;
}

function asBoolean(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

function requireBody(response: LegacyResponse, context: string): Record<string, unknown> {
  if (response.body === null) {
    throw new LegacyProtocolError(`${context}: backend returned an empty or non-JSON body.`);
  }
  return response.body;
}

/**
 * `RPC/getAllCounters` returns the authoritative unread/marked/published
 * counters. `Pref_Feeds/getfeedtree` deliberately reports `unread: -1` for
 * every entry, so counters must be merged in separately.
 */
async function loadCounters(backend: LegacyBackend): Promise<LegacyCounters> {
  const response = await backend.call('RPC', 'getAllCounters');
  const body = requireBody(response, 'RPC/getAllCounters');
  const counters = expectArray(body.counters, 'RPC/getAllCounters.counters');

  const feeds = new Map<number, number>();
  const feedsAux = new Map<number, number>();
  const categories = new Map<number, number>();
  let global = 0;

  for (const entry of counters) {
    const record = expectObject(entry, 'RPC/getAllCounters.counter');
    if (record.id === 'global-unread') {
      global = asNumber(record.counter, 0);
      continue;
    }
    const id = asNumber(record.id, Number.NaN);
    if (!Number.isFinite(id)) continue;
    const unread = asNumber(record.counter, 0);
    if (record.kind === 'cat') {
      categories.set(id, unread);
    } else {
      feeds.set(id, unread);
      feedsAux.set(id, asNumber(record.auxcounter, 0));
    }
  }

  return { feeds, feedsAux, categories, global, runtime: adaptRuntimeInfo(body['runtime-info']) };
}

export interface AdaptedRuntimeInfo {
  /** Recent error-log entries; only present for admins using SQL logging. */
  recentLogEvents: number;
  /** False when the update daemon is known to be stopped. */
  daemonIsRunning: boolean | null;
  /** False when the daemon is running but its update stamp is stale. */
  daemonStampOk: boolean | null;
}

function adaptRuntimeInfo(raw: unknown): AdaptedRuntimeInfo | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const info = raw as Record<string, unknown>;

  return {
    recentLogEvents: asNumber(info.recent_log_events, 0),
    daemonIsRunning: 'daemon_is_running' in info ? asBoolean(info.daemon_is_running) : null,
    daemonStampOk: 'daemon_stamp_ok' in info ? asBoolean(info.daemon_stamp_ok) : null,
  };
}

/** The unread counters for the virtual ("special") feeds. */
function specialCounters(counters: LegacyCounters): Record<number, number> {
  const special: Record<number, number> = {};

  for (const id of [FEED_ALL, FEED_FRESH, FEED_STARRED, FEED_PUBLISHED, FEED_ARCHIVED]) {
    special[id] = counters.feeds.get(id) ?? 0;
  }

  return special;
}

/**
 * Total counters for the starred/published/archived virtual feeds. The legacy
 * tree shows these instead of the unread counter when nothing is unread, so
 * the three feeds still carry a count.
 */
function specialAuxCounters(counters: LegacyCounters): Record<number, number> {
  const special: Record<number, number> = {};

  for (const id of [FEED_STARRED, FEED_PUBLISHED, FEED_ARCHIVED]) {
    special[id] = counters.feedsAux.get(id) ?? 0;
  }

  return special;
}

export interface AdaptedCounters {
  /** Unread counters keyed by virtual feed id (negative ids and 0). */
  special: Record<number, number>;
  /** Total counters for starred/published/archived virtual feeds. */
  specialAux: Record<number, number>;
  feeds: Record<number, number>;
  categories: Record<number, number>;
  /** Server-wide unread count, including archived articles. */
  global: number;
  /** Daemon/log health piggybacked on the counters poll. */
  runtime: AdaptedRuntimeInfo | null;
}

/** Read the authoritative counters, e.g. after an article action. */
export async function getCounters(backend: LegacyBackend): Promise<AdaptedCounters> {
  const counters = await loadCounters(backend);

  return {
    special: specialCounters(counters),
    specialAux: specialAuxCounters(counters),
    feeds: Object.fromEntries(counters.feeds),
    categories: Object.fromEntries(counters.categories),
    global: counters.global,
    runtime: counters.runtime,
  };
}

/**
 * `Pref_Feeds/getfeedtree` with `mode=2` returns the root's `items` array: one
 * entry per category (Special `-1`, Labels `-2`, user categories, and
 * Uncategorized `0`), each with a nested `items` array of feeds.
 */
/**
 * Whether a tree node is a feed.
 *
 * Node shape is not consistent: feeds emitted by `feedlist_init_feed` (the
 * Special/Labels categories) carry `type: 'feed'`, while feeds nested inside a
 * user category are built inline by `get_category_items` and carry no `type`
 * at all. The `id` prefix is present in both, so classification uses that.
 */
function isFeedNode(node: Record<string, unknown>): boolean {
  if (node.type === 'feed') {
    return true;
  }

  return typeof node.id === 'string' && node.id.startsWith('FEED:');
}

/** Convert one `getfeedtree` feed node, or null when it is not a feed. */
function adaptTreeNode(
  raw: unknown,
  catId: number | null,
  counters: LegacyCounters
): AdaptedFeed | null {
  const node = expectObject(raw, 'Pref_Feeds/getfeedtree.feed');

  if (!isFeedNode(node)) {
    return null;
  }

  const feedId = asNumber(node.bare_id, Number.NaN);

  if (!Number.isFinite(feedId)) {
    return null;
  }

  return {
    id: feedId,
    title: asString(node.name),
    unread: counters.feeds.get(feedId) ?? 0,
    cat_id: catId,
    feed_url: asString(node.feed_url),
    site_url: asString(node.site_url),
    has_icon: asString(node.icon) !== '',
    icon: asString(node.icon),
    bg_color: asString(node.bg_color),
    error: asString(node.error),
    updated: asString(node.updated),
  };
}

/**
 * Walk the tree, collecting feeds at every level.
 *
 * With categories enabled the root holds one node per category, each with a
 * nested `items` array. With categories disabled the root holds the feeds
 * directly, so a root entry may itself be a feed.
 */
function collectTree(
  items: unknown[],
  catId: number | null,
  counters: LegacyCounters,
  feeds: AdaptedFeed[],
  categories: AdaptedCategory[]
): void {
  for (const raw of items) {
    const node = expectObject(raw, 'Pref_Feeds/getfeedtree.node');

    if (isFeedNode(node)) {
      const feed = adaptTreeNode(node, catId, counters);

      if (feed) {
        feeds.push(feed);
      }

      continue;
    }

    const categoryId = asNumber(node.bare_id, Number.NaN);

    if (!Number.isFinite(categoryId)) {
      continue;
    }

    // Special and Labels are rendered from dedicated sources (hardcoded
    // special feeds, labels store); skip them to avoid duplicates.
    if (categoryId === CATEGORY_SPECIAL || categoryId === CATEGORY_LABELS) {
      continue;
    }

    if (categoryId !== CATEGORY_UNCATEGORIZED) {
      categories.push({
        id: categoryId,
        title: asString(node.name),
        unread: counters.categories.get(categoryId) ?? 0,
        parent_id: node.parent_id === undefined ? null : asNumber(node.parent_id, 0),
        bg_color: asString(node.bg_color),
      });
    }

    const childItems = Array.isArray(node.items) ? node.items : [];
    const childCatId = categoryId === CATEGORY_UNCATEGORIZED ? null : categoryId;

    collectTree(childItems, childCatId, counters, feeds, categories);
  }
}

/**
 * Build the feed tree and category list from `Pref_Feeds/getfeedtree`.
 *
 * Counters are merged in from `RPC/getAllCounters`, because the tree itself
 * reports `unread: -1` for every entry.
 */
export async function getFeedTree(
  backend: LegacyBackend
): Promise<{
  feeds: AdaptedFeed[];
  categories: AdaptedCategory[];
  special: Record<number, number>;
  specialAux: Record<number, number>;
  /** Localized names and tints for the virtual feeds. */
  specialMeta: Record<number, AdaptedSpecialFeedMeta>;
  /** Daemon/log health piggybacked on the counters request. */
  runtime: AdaptedRuntimeInfo | null;
}> {
  const [treeResponse, counters] = await Promise.all([
    // Empty categories are hidden by default in mode 2. A category created in
    // Preferences has no feeds yet, so include them or it appears not to exist.
    backend.call('Pref_Feeds', 'getfeedtree', { mode: 2, force_show_empty: 1 }),
    loadCounters(backend),
  ]);

  const body = requireBody(treeResponse, 'Pref_Feeds/getfeedtree');
  const rootItems = expectArray(body.items, 'Pref_Feeds/getfeedtree.items');

  const feeds: AdaptedFeed[] = [];
  const categories: AdaptedCategory[] = [];
  const specialMeta = new Map<number, AdaptedSpecialFeedMeta>();

  const addSpecialMeta = (feedNode: Record<string, unknown>) => {
    const id = asNumber(feedNode.bare_id, Number.NaN);
    if (!Number.isFinite(id) || !SPECIAL_FEED_IDS.has(id)) return;
    specialMeta.set(id, {
      name: asString(feedNode.name),
      bg_color: asString(feedNode.bg_color),
    });
  };

  for (const raw of rootItems) {
    const node = expectObject(raw, 'Pref_Feeds/getfeedtree.node');

    // With categories disabled the virtual feeds sit directly in the root.
    if (isFeedNode(node)) {
      addSpecialMeta(node);
      continue;
    }

    if (asNumber(node.bare_id, Number.NaN) !== CATEGORY_SPECIAL) continue;

    const items = Array.isArray(node.items) ? node.items : [];
    for (const child of items) {
      const feedNode = expectObject(child, 'Pref_Feeds/getfeedtree.special');
      if (isFeedNode(feedNode)) addSpecialMeta(feedNode);
    }
  }

  collectTree(rootItems, null, counters, feeds, categories);

  return {
    feeds,
    categories,
    special: specialCounters(counters),
    specialAux: specialAuxCounters(counters),
    specialMeta: Object.fromEntries(specialMeta) as Record<number, AdaptedSpecialFeedMeta>,
    runtime: counters.runtime,
  };
}

export interface HeadlinesPage {
  headlines: AdaptedHeadline[];
  count: number;
  first_id: number;
  /** Set when the backend refused to render a list (e.g. "Feed not found."). */
  message: string | null;
  /** Feed update error reported by the toolbar payload, or null. */
  feedError: string | null;
  /** Feed site URL reported by the toolbar payload, or "". */
  feedSiteUrl: string;
  /** Set when the first article changed while paging through a feed. */
  firstIdChanged: boolean;
  /** Plugin entries for the headlines Select menu. */
  pluginMenuItems: AdaptedPluginSelectItem[];
  /** Plugin markup rendered above the list (HOOK_HEADLINES_BEFORE). */
  headlinesBefore: string;
  /** True when the list mixes several feeds (a virtual feed). */
  isVfeed: boolean;
  /** Feeds whose last update failed; the empty-state notice links to them. */
  feedsWithErrors: number;
}

/**
 * Parse the backend's plugin-button HTML fragment.
 *
 * Each button is `<i ... onclick="Plugins.<Class>.<method>(<id>)" title="...">icon</i>`.
 * Only the handler name and presentation are extracted; the id comes from the
 * headline, so a button is not tied to a single article. Buttons whose onclick
 * does not match the `Plugins.*` contract are skipped (a plugin may emit
 * arbitrary markup the Vue side cannot dispatch).
 */
function adaptPluginButtons(html: string): AdaptedPluginButton[] {
  if (!html) return [];

  const buttons: AdaptedPluginButton[] = [];
  for (const match of html.matchAll(/<i\b[^>]*>([^<]*)<\/i>/g)) {
    const tag = match[0];
    const handler = /onclick="Plugins\.(\w+)\.(\w+)\(/.exec(tag);
    if (!handler) continue;
    const title = /title="([^"]*)"/.exec(tag);
    buttons.push({
      plugin: handler[1],
      method: handler[2],
      icon: match[1] || 'extension',
      title: title ? title[1] : '',
    });
  }
  return buttons;
}

/**
 * Decode the handful of entities the backend emits inside `<option>`.
 *
 * The ampersand is unescaped last: doing it first turns `&amp;lt;` into `&lt;`
 * and then `<`, which unescapes the same input twice and lets markup through
 * (CodeQL js/double-escaping).
 */
function decodeOptionText(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&#x27;/gi, "'")
    .replaceAll('&amp;', '&');
}

/**
 * Parse the plugin `<option>` list for the headlines Select menu
 * (`HOOK_HEADLINE_TOOLBAR_SELECT_MENU_ITEM2`). Plugins may emit separators as
 * an empty `<option>`, which the Vue menu renders as a divider.
 */
function adaptPluginSelectMenu(html: string): AdaptedPluginSelectItem[] {
  if (!html) return [];

  const items: AdaptedPluginSelectItem[] = [];

  for (const match of html.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)) {
    const attrs = match[1];
    const valueMatch = /\bvalue\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrs);
    const value = valueMatch ? (valueMatch[2] ?? valueMatch[3] ?? '') : '';
    // The label is rendered through Vue text interpolation, which escapes it;
    // stripping tags with a regex here would only pretend to sanitize (CodeQL
    // js/incomplete-multi-character-sanitization).
    const title = decodeOptionText(match[2].trim());

    if (value === '') {
      items.push({ value: '', title, separator: true });
      continue;
    }

    items.push({ value, title: title || value, separator: false });
  }

  return items;
}

function adaptHeadline(raw: unknown): AdaptedHeadline {
  const line = expectObject(raw, 'Feeds/view.headline');
  const unread = asBoolean(line.unread);
  const comments = asString(line.comments);

  // `enclosures` is `{formatted, entries, preview_entries, can_inline,
  // inline_text_only}`; the entries are the attachment list the reading pane
  // offers, and the flags say whether media may be rendered inline.
  const enclosuresRaw = line.enclosures;
  const enclosuresObject =
    typeof enclosuresRaw === 'object' && enclosuresRaw !== null
      ? (enclosuresRaw as Record<string, unknown>)
      : {};
  const enclosureEntries = Array.isArray(enclosuresObject.entries)
    ? (enclosuresObject.entries as unknown[])
    : [];

  return {
    id: asNumber(line.id),
    // The legacy list does not return `guid`; it is dropped from the payload.
    guid: '',
    title: asString(line.title),
    link: asString(line.link),
    content: asString(line.content),
    excerpt: asString(line.content_preview),
    // Feeds/view replaces the raw `updated` epoch with a localized string.
    updated: asString(line.updated),
    updated_long: asString(line.updated_long),
    is_marked: asBoolean(line.marked),
    is_read: !unread,
    is_published: asBoolean(line.published),
    tags: Array.isArray(line.tags) ? line.tags.map((tag) => asString(tag)) : [],
    labels: Array.isArray(line.labels) ? line.labels : [],
    feed_id: asNumber(line.feed_id, FEED_ARCHIVED),
    feed_title: asString(line.feed_title),
    comments_count: asNumber(line.num_comments),
    comments_link: comments,
    author: asString(line.author),
    score: asNumber(line.score),
    note: asString(line.note),
    enclosures: enclosureEntries.map((raw) => {
      const enc = expectObject(raw, 'Feeds/view.headline.enclosure');
      return {
        content_url: asString(enc.content_url),
        content_type: asString(enc.content_type).toLowerCase(),
        title: asString(enc.title),
        duration: asString(enc.duration),
        width: asNumber(enc.width),
        height: asNumber(enc.height),
        youtube_id: asString(enc.youtube_id),
      };
    }),
    image_preview: asString(line.image_preview),
    enclosuresCanInline: asBoolean(enclosuresObject.can_inline),
    enclosuresInlineTextOnly: asBoolean(enclosuresObject.inline_text_only),
    enclosuresMediaDisabled: asBoolean(enclosuresObject.media_disabled),
    enclosuresAlwaysDisplay: asBoolean(enclosuresObject.always_display_enclosures),
    feed_bg_color: asString(line.feed_bg_color),
    pluginButtons: adaptPluginButtons(asString(line.buttons)),
    pluginLeftButtons: adaptPluginButtons(asString(line.buttons_left)),
    feed_site_url: asString(line.site_url),
    feed_has_icon: asBoolean(line.has_icon),
    lang: asString(line.lang),
    imported: asString(line.imported),
  };
}

/**
 * `Feeds/view` returns `{headlines: {...}, "headlines-info": {...}}` where
 * `headlines.content` is either an array of article rows or an HTML string
 * describing an empty/error state.
 */
export async function getHeadlines(
  backend: LegacyBackend,
  feedId: number | string,
  options: {
    isCat?: boolean;
    // Feeds/view accepts adaptive, all_articles, marked, published, unread,
    // has_note; see the <select name="view_mode"> options in index.php.
    viewMode?: string;
    skip?: number;
    search?: string;
    searchLanguage?: string;
    orderBy?: string;
    forceUpdate?: boolean;
    firstId?: number;
  } = {}
): Promise<HeadlinesPage> {
  // A search without a language makes PostgreSQL raise "invalid name syntax",
  // which the backend turns into a query matching nothing. Resolve the
  // configured default before searching so results are never silently empty.
  let searchLanguage = options.searchLanguage ?? '';
  if (options.search && !searchLanguage) {
    searchLanguage = (await getSearchOptions(backend)).defaultLanguage;
  }

  const response = await backend.call('Feeds', 'view', {
    feed: feedId,
    cat: options.isCat ? 1 : 0,
    view_mode: options.viewMode ?? 'adaptive',
    skip: options.skip ?? 0,
    // Feeds/view reads the search term from `query`, not `search`.
    query: options.search ?? '',
    search_language: searchLanguage,
    order_by: options.orderBy ?? '',
    // "ForceUpdate" makes the backend refresh the feed before listing.
    m: options.forceUpdate ? 'ForceUpdate' : '',
    fid: options.firstId ?? 0,
  });

  const body = requireBody(response, 'Feeds/view');
  const headlines = expectObject(body.headlines, 'Feeds/view.headlines');
  const info = expectObject(body['headlines-info'], 'Feeds/view.headlines-info');

  const content = headlines.content;
  const count = asNumber(info.count);
  const firstId = asNumber(headlines.first_id);

  // The toolbar payload carries the feed's last update error (shown as an
  // icon next to the title in the legacy UI); `error` is "" when there is none.
  const toolbar = typeof headlines.toolbar === 'object' && headlines.toolbar !== null
    ? (headlines.toolbar as Record<string, unknown>)
    : {};
  const feedError = asString(toolbar.error).trim() || null;
  const feedSiteUrl = asString(toolbar.site_url);
  const firstIdChanged = headlines.first_id_changed === true;
  const pluginMenuItems = adaptPluginSelectMenu(asString(toolbar.plugin_menu_items));
  const headlinesBefore = asString(headlines.headlines_before);
  const isVfeed = asBoolean(headlines.is_vfeed);
  const feedsWithErrors = asNumber(headlines.feeds_with_errors);

  if (typeof content === 'string') {
    // A string body is the legacy empty/error marker.
    return { headlines: [], count, first_id: firstId, message: stripTags(content), feedError, feedSiteUrl, firstIdChanged, pluginMenuItems, headlinesBefore, isVfeed, feedsWithErrors };
  }

  const rows = expectArray(content, 'Feeds/view.headlines.content');
  return {
    headlines: rows.map(adaptHeadline),
    count,
    first_id: firstId,
    message: null,
    feedError,
    feedSiteUrl,
    firstIdChanged,
    pluginMenuItems,
    headlinesBefore,
    isVfeed,
    feedsWithErrors,
  };
}

function stripTags(html: string): string {
  return html.replace(/<[^<>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * `Pref_Labels/getlabeltree` returns `{items: [{items: [{type:'label', ...}]}]}`.
 */
export async function getLabels(backend: LegacyBackend): Promise<AdaptedLabel[]> {
  const response = await backend.call('Pref_Labels', 'getlabeltree');
  const body = requireBody(response, 'Pref_Labels/getlabeltree');
  const roots = expectArray(body.items, 'Pref_Labels/getlabeltree.items');

  const labels: AdaptedLabel[] = [];
  for (const rawRoot of roots) {
    const root = expectObject(rawRoot, 'Pref_Labels/getlabeltree.root');
    if (!Array.isArray(root.items)) continue;
    for (const rawLabel of root.items) {
      const label = expectObject(rawLabel, 'Pref_Labels/getlabeltree.label');
      if (label.type !== 'label') continue;
      labels.push({
        id: asNumber(label.bare_id),
        caption: asString(label.name),
        fg_color: asString(label.fg_color),
        bg_color: asString(label.bg_color),
        unread: asNumber(label.unread),
      });
    }
  }
  return labels;
}

/**
 * `Pref_Filters/getfiltertree` returns `{items: [{items: [{bare_id, name, ...}]}]}`.
 */
export async function getFilters(backend: LegacyBackend): Promise<Array<Record<string, unknown>>> {
  const response = await backend.call('Pref_Filters', 'getfiltertree');
  const body = requireBody(response, 'Pref_Filters/getfiltertree');
  const roots = expectArray(body.items, 'Pref_Filters/getfiltertree.items');

  const filters: Array<Record<string, unknown>> = [];
  for (const rawRoot of roots) {
    const root = expectObject(rawRoot, 'Pref_Filters/getfiltertree.root');
    if (!Array.isArray(root.items)) continue;
    for (const rawFilter of root.items) {
      const filter = expectObject(rawFilter, 'Pref_Filters/getfiltertree.filter');
      filters.push({
        id: asNumber(filter.bare_id),
        title: asString(filter.bare_name, asString(filter.name)),
        enabled: filter.enabled !== false,
      });
    }
  }
  return filters;
}

/** `Pref_Prefs/getProfiles` returns a top-level JSON array. */
export async function getProfiles(
  backend: LegacyBackend
): Promise<Array<{ id: number; title: string; active: boolean }>> {
  const response = await backend.call('Pref_Prefs', 'getProfiles');
  const body = requireBody(response, 'Pref_Prefs/getProfiles');
  const rows = expectArray(body.data, 'Pref_Prefs/getProfiles');

  return rows.map((raw) => {
    const profile = expectObject(raw, 'Pref_Prefs/getProfiles.profile');
    return {
      id: asNumber(profile.id),
      title: asString(profile.title),
      active: asBoolean(profile.active),
    };
  });
}

/**
 * Browsers that support the iframe sandbox attribute may render plugin embeds.
 * `Feeds/view` resets this session flag on every call, so it must be sent with
 * each headline request, not only during bootstrap.
 */
const supportsSandbox = (): boolean =>
  typeof document !== 'undefined' && 'sandbox' in document.createElement('iframe');

/**
 * `RPC/sanityCheck` is the legacy equivalent of a bootstrap call: it returns
 * `init-params` (the values the Dojo client caches at startup), `runtime-info`
 * and the translation table. There is no per-preference read endpoint.
 */
export async function getInitParams(
  backend: LegacyBackend
): Promise<Record<string, unknown>> {
  const response = await backend.call('RPC', 'sanityCheck', {
    clientTzOffset: new Date().getTimezoneOffset() * 60,
    hasSandbox: supportsSandbox(),
    clientLocation: window.location.href,
  });
  const body = requireBody(response, 'RPC/sanityCheck');
  return expectObject(body['init-params'], 'RPC/sanityCheck.init-params');
}

/**
 * `Feeds/search` returns the options the search dialog needs: whether to show
 * the language selector, the language list, and the default to preselect.
 *
 * The language matters for correctness, not just presentation: `Feeds/view`
 * passes it to PostgreSQL `to_tsquery()`, and an empty value raises
 * "invalid name syntax", which the backend converts into a match-nothing
 * query. The legacy client therefore always submits a language.
 */
export async function getSearchOptions(
  backend: LegacyBackend
): Promise<{ showLanguage: boolean; showSyntaxHelp: boolean; defaultLanguage: string; allLanguages: string[] }> {
  const response = await backend.call('Feeds', 'search');
  const body = requireBody(response, 'Feeds/search');
  const allLanguages = Array.isArray(body.all_languages)
    ? body.all_languages.map((lang) => asString(lang)).filter((lang) => lang !== '')
    : [];
  const defaultLanguage = asString(body.default_language);

  return {
    showLanguage: body.show_language === true,
    showSyntaxHelp: body.show_syntax_help === true,
    // Never hand back an empty language; fall back to the first available one
    // so a search cannot silently return nothing.
    defaultLanguage: defaultLanguage || allLanguages[0] || 'english',
    allLanguages,
  };
}

/** A feed advertised by an HTML page (link rel=alternate). */
export interface DiscoveredFeed {
  url: string;
  title: string;
}

export interface AddFeedResult {
  code: number;
  message?: string;
  /** Present for code 4: the URL is a page offering more than one feed. */
  feeds?: DiscoveredFeed[];
}

/** Options `Feeds/add` accepts, mirroring the legacy subscribe dialog. */
export interface AddFeedOptions {
  categoryId?: number;
  updateInterval?: number;
  needsAuth?: boolean;
  authLogin?: string;
  authPass?: string;
}

/**
 * Feeds::add reports success through a nested result code rather than an HTTP
 * status. Codes 0 (already subscribed) and 1 (added) are successes; a single
 * feed advertised by an HTML page is subscribed automatically by the backend.
 * Code 4 means the page advertises several feeds, so the caller has to choose.
 *
 * The URL may be a feed or an HTML page: the backend discovers the feed(s) the
 * page advertises, exactly like the legacy subscribe dialog.
 */
export async function addFeed(
  backend: LegacyBackend,
  feedUrl: string,
  options: AddFeedOptions = {}
): Promise<AddFeedResult> {
  const params: LegacyParams = {
    feed: feedUrl,
    cat: options.categoryId ?? 0,
  };

  if (options.updateInterval !== undefined) {
    params.update_interval = options.updateInterval;
  }

  if (options.needsAuth) {
    // Feeds/add reads need_auth as a flag and only then reads login/pass.
    params.need_auth = '1';
    params.login = options.authLogin ?? '';
    params.pass = options.authPass ?? '';
  }

  const response = await backend.call('Feeds', 'add', params);
  const body = requireBody(response, 'Feeds/add');
  const result = expectObject(body.result, 'Feeds/add.result');
  const code = asNumber(result.code, Number.NaN);

  if (code === 4) {
    const discovered = expectObject(result.feeds ?? {}, 'Feeds/add.result.feeds');

    return {
      code,
      feeds: Object.entries(discovered).map(([url, title]) => ({
        url,
        title: asString(title, url) || url,
      })),
    };
  }

  if (code !== 0 && code !== 1) {
    throw new LegacyApiError('E_FEED_SUBSCRIBE_FAILED', {
      code,
      message: asString(result.message, 'Feed subscription failed.'),
    });
  }
  return { code, message: asString(result.message, undefined as unknown as string) };
}

/**
 * Remove a feed: `Pref_Feeds/remove` takes a comma-delimited `ids` list.
 *
 * Without `purgeArticles` this is an unsubscribe: the backend moves starred
 * articles to Archived before deleting the feed. With it, the articles are
 * deleted as well, including the starred ones.
 */
export async function removeFeed(
  backend: LegacyBackend,
  feedId: number,
  purgeArticles = false
): Promise<void> {
  await backend.call('Pref_Feeds', 'remove', { ids: feedId, purge: purgeArticles ? 1 : 0 });
}

export async function removeCategory(backend: LegacyBackend, categoryId: number): Promise<void> {
  await backend.call('Pref_Feeds', 'removeCat', { ids: categoryId });
}

export async function addCategory(backend: LegacyBackend, title: string): Promise<void> {
  await backend.call('Pref_Feeds', 'addCat', { cat: title });
}

export async function renameCategory(
  backend: LegacyBackend,
  categoryId: number,
  title: string
): Promise<void> {
  await backend.call('Pref_Feeds', 'renameCat', { id: categoryId, title });
}

export async function createLabel(backend: LegacyBackend, caption: string): Promise<void> {
  await backend.call('Pref_Labels', 'add', { caption, output: 1 });
}

export async function removeLabel(backend: LegacyBackend, labelId: number): Promise<void> {
  await backend.call('Pref_Labels', 'remove', { ids: labelId });
}

/**
 * Rename a label. `Pref_Labels/save` echoes the caption it actually stored:
 * the new one on success, or the unchanged old one when the new caption is
 * empty or already taken. It prints nothing when the id does not belong to the
 * user, so the caller cannot distinguish that from a silent success.
 */
export async function renameLabel(
  backend: LegacyBackend,
  labelId: number,
  caption: string
): Promise<string> {
  const response = await backend.call('Pref_Labels', 'save', { id: labelId, caption });
  return response.raw.trim();
}

/**
 * Set a label's foreground and background colours. `Pref_Labels/colorset`
 * takes `kind: 'fg'` or `'bg'` with a single `color`, or any other kind with
 * `fg` and `bg` together; the latter is used here so both update in one call.
 */
export async function setLabelColors(
  backend: LegacyBackend,
  labelId: number,
  fgColor: string,
  bgColor: string
): Promise<void> {
  await backend.call('Pref_Labels', 'colorset', {
    ids: labelId,
    fg: fgColor,
    bg: bgColor,
  });
}

/** Clear a label's custom colours, restoring the theme defaults. */
export async function resetLabelColors(backend: LegacyBackend, labelId: number): Promise<void> {
  await backend.call('Pref_Labels', 'colorreset', { ids: labelId });
}

export async function setArticleLabel(
  backend: LegacyBackend,
  labelId: number,
  articleIds: number[],
  assign: 0 | 1
): Promise<void> {
  await backend.call('Article', assign ? 'assignToLabel' : 'removeFromLabel', {
    ids: articleIds.join(','),
    lid: labelId,
  });
}

export async function removeFilter(backend: LegacyBackend, filterId: number): Promise<void> {
  await backend.call('Pref_Filters', 'remove', { ids: filterId });
}

/** One match rule. `feed_id` holds feed ids, `CAT:<id>` category ids or `0`. */
export interface FilterRule {
  reg_exp: string;
  filter_type: number;
  feed_id: string[];
  inverse: boolean;
}

/**
 * One action. `action_param_label` is what the label action (7) stores, and
 * `action_param` is what every other parameterised action stores.
 */
export interface FilterAction {
  action_id: number;
  action_param: string;
  action_param_label: string;
}

export interface FilterDetails {
  id: number;
  enabled: boolean;
  match_any_rule: boolean;
  inverse: boolean;
  title: string;
  rules: FilterRule[];
  actions: FilterAction[];
  /** Filter type id -> localized description (Title, Content, ...). */
  filterTypes: Record<string, string>;
  /** Action id -> localized description (Delete article, ...). */
  actionTypes: Record<string, string>;
  /** Plugin action key ("Class:action") -> description. */
  pluginActions: Record<string, string>;
  labels: Array<{ id: number; caption: string }>;
}

/**
 * `Pref_Filters/edit` returns the filter's editable record. With `id: 0` it
 * returns an empty template (rule/action vocabularies and labels) used to
 * create a new filter.
 */
export async function getFilterDetails(
  backend: LegacyBackend,
  filterId: number
): Promise<FilterDetails> {
  const response = await backend.call('Pref_Filters', 'edit', { id: filterId });
  const body = requireBody(response, 'Pref_Filters/edit');

  const stringMap = (value: unknown): Record<string, string> => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
    const result: Record<string, string> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      result[key] = asString(entry);
    }
    return result;
  };

  const rules = (Array.isArray(body.rules) ? body.rules : []).map((raw) => {
    const rule = expectObject(raw, 'Pref_Filters/edit.rule');
    const feedIds = Array.isArray(rule.feed_id) ? rule.feed_id : [rule.feed_id];
    return {
      reg_exp: asString(rule.reg_exp),
      filter_type: asNumber(rule.filter_type, 1),
      feed_id: feedIds.map((id) => asString(id)),
      inverse: rule.inverse === true || rule.inverse === 1 || rule.inverse === '1',
    } satisfies FilterRule;
  });

  const actions = (Array.isArray(body.actions) ? body.actions : []).map((raw) => {
    const action = expectObject(raw, 'Pref_Filters/edit.action');
    return {
      action_id: asNumber(action.action_id),
      action_param: asString(action.action_param),
      action_param_label: asString(action.action_param_label, asString(action.action_param)),
    } satisfies FilterAction;
  });

  const labels = (Array.isArray(body.labels) ? body.labels : []).map((raw) => {
    const label = expectObject(raw, 'Pref_Filters/edit.label');
    return { id: asNumber(label.id), caption: asString(label.caption) };
  });

  return {
    id: asNumber(body.id),
    enabled: body.enabled !== false,
    match_any_rule: body.match_any_rule === true,
    inverse: body.inverse === true,
    title: asString(body.title),
    rules,
    actions,
    filterTypes: stringMap(body.filter_types),
    actionTypes: stringMap(body.action_types),
    pluginActions: stringMap(body.plugin_actions),
    labels,
  };
}

/**
 * Create (`id: 0`) or update a filter. Rules and actions are sent as repeated
 * `rule[]`/`action[]` JSON strings, which is what `_save_rules_and_actions()`
 * parses. Checkboxes go through `checkbox_to_sql_bool()`, so the checked value
 * is the literal string "on".
 */
export async function saveFilter(
  backend: LegacyBackend,
  details: FilterDetails
): Promise<void> {
  const params: LegacyParams = {
    enabled: checkboxValue(details.enabled),
    match_any_rule: checkboxValue(details.match_any_rule),
    inverse: checkboxValue(details.inverse),
    title: details.title,
    rule: details.rules.map((rule) =>
      JSON.stringify({
        reg_exp: rule.reg_exp,
        filter_type: rule.filter_type,
        feed_id: rule.feed_id,
        inverse: rule.inverse,
      })
    ),
    action: details.actions.map((action) =>
      JSON.stringify({
        action_id: action.action_id,
        action_param: action.action_param,
        action_param_label: action.action_param_label,
      })
    ),
  };

  if (details.id > 0) {
    await backend.call('Pref_Filters', 'editSave', { ...params, id: details.id });
  } else {
    await backend.call('Pref_Filters', 'add', params);
  }
}

/** RPC article mutations share the `{ids, cmode}` contract. */
async function articleSelection(
  backend: LegacyBackend,
  method: 'markSelected' | 'publishSelected' | 'catchupSelected',
  articleIds: number[],
  cmode: number
): Promise<void> {
  if (articleIds.length === 0) return;
  await backend.call('RPC', method, { ids: articleIds.join(','), cmode });
}

export function markArticles(backend: LegacyBackend, ids: number[], mode: 0 | 2): Promise<void> {
  return articleSelection(backend, 'markSelected', ids, mode);
}

export function publishArticles(backend: LegacyBackend, ids: number[], mode: 0 | 2): Promise<void> {
  return articleSelection(backend, 'publishSelected', ids, mode);
}

export function catchupArticles(backend: LegacyBackend, ids: number[], mode: 0 | 1): Promise<void> {
  return articleSelection(backend, 'catchupSelected', ids, mode);
}

export async function deleteArticles(backend: LegacyBackend, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await backend.call('RPC', 'delete', { ids: ids.join(',') });
}

export async function catchupFeed(
  backend: LegacyBackend,
  feedId: number | string,
  isCat: boolean,
  mode = 'all',
  searchQuery = '',
  searchLanguage = ''
): Promise<void> {
  await backend.call('RPC', 'catchupFeed', {
    feed_id: feedId,
    is_cat: isCat ? 1 : 0,
    mode,
    search_query: searchQuery,
    search_lang: searchLanguage,
  });
}

export async function catchupAll(backend: LegacyBackend): Promise<void> {
  await backend.call('Feeds', 'catchupAll');
}

/** `RPC/setpref` writes a single user preference. */
export async function setPref(backend: LegacyBackend, key: string, value: string): Promise<void> {
  await backend.call('RPC', 'setpref', { key, value });
}

/**
 * Article notes are provided by the `note` plugin, not core. The call is made
 * through `PluginHandler`; when the plugin is not enabled the backend answers
 * `E_UNKNOWN_PLUGIN`, which surfaces as a `LegacyApiError`.
 */
export async function setArticleNote(
  backend: LegacyBackend,
  articleId: number,
  note: string
): Promise<void> {
  await backend.call('PluginHandler', 'setnote', { plugin: 'note', id: articleId, note });
}

/** Feed purge/update interval choices, mirroring the maps in backend.php. */
export const FEED_UPDATE_INTERVALS: Array<{ title: string; value: number }> = [
  { title: 'Default interval', value: 0 },
  { title: 'Disable updates', value: -1 },
  { title: '15 minutes', value: 15 },
  { title: '30 minutes', value: 30 },
  { title: 'Hourly', value: 60 },
  { title: '4 hours', value: 240 },
  { title: '12 hours', value: 720 },
  { title: 'Daily', value: 1440 },
  { title: 'Weekly', value: 10080 },
];

export const FEED_PURGE_INTERVALS: Array<{ title: string; value: number }> = [
  { title: 'Use default', value: 0 },
  { title: 'Never purge', value: -1 },
  { title: '1 week old', value: 7 },
  { title: '2 weeks old', value: 14 },
  { title: '1 month old', value: 31 },
  { title: '2 months old', value: 60 },
  { title: '3 months old', value: 90 },
];

/**
 * Every field `Pref_Feeds/editSave` writes. They are all round-tripped through
 * a save because the handler assigns each one unconditionally; omitting any of
 * them would silently reset that setting.
 */
export interface FeedDetails {
  id: number;
  title: string;
  feed_url: string;
  site_url: string;
  cat_id: number | null;
  update_interval: number;
  purge_interval: number;
  auth_login: string;
  auth_pass: string;
  private: boolean;
  cache_images: boolean;
  hide_images: boolean;
  feed_language: string;
  include_in_digest: boolean;
  always_display_enclosures: boolean;
  mark_unread_on_update: boolean;
  /** Value of HOOK_PREFS_EDIT_FEED: extra fields a plugin adds to this dialog. */
  pluginMarkup: string;
}

/** `Pref_Feeds/editfeed` returns `{feed: {...}, cats: {...}, intervals: {...}}`. */
export async function getFeedDetails(backend: LegacyBackend, feedId: number): Promise<FeedDetails> {
  const response = await backend.call('Pref_Feeds', 'editfeed', { id: feedId });
  const body = requireBody(response, 'Pref_Feeds/editfeed');
  const feed = expectObject(body.feed, 'Pref_Feeds/editfeed.feed');

  return {
    id: asNumber(feed.id),
    title: asString(feed.title),
    feed_url: asString(feed.feed_url),
    site_url: asString(feed.site_url),
    cat_id: feed.cat_id === null || feed.cat_id === undefined ? null : asNumber(feed.cat_id, 0),
    update_interval: asNumber(feed.update_interval),
    purge_interval: asNumber(feed.purge_interval),
    auth_login: asString(feed.auth_login),
    // editfeed returns the decrypted password; editSave re-encrypts it.
    auth_pass: asString(feed.auth_pass),
    private: asBoolean(feed.private),
    cache_images: asBoolean(feed.cache_images),
    hide_images: asBoolean(feed.hide_images),
    feed_language: asString(feed.feed_language),
    include_in_digest: asBoolean(feed.include_in_digest),
    always_display_enclosures: asBoolean(feed.always_display_enclosures),
    mark_unread_on_update: asBoolean(feed.mark_unread_on_update),
    pluginMarkup: asString(body.plugin_data),
  };
}

/**
 * `Pref_Feeds/editSave` unconditionally writes every field it manages, so a
 * partial request clears the fields it omits (including `feed_url`, `site_url`
 * and the per-feed HTTP auth). It must therefore always be given a complete
 * record: the current settings are re-read and the requested changes merged
 * over them before saving.
 */
export async function saveFeed(
  backend: LegacyBackend,
  feedId: number,
  changes: Partial<Omit<FeedDetails, 'id'>>,
  pluginFields: Record<string, string> = {}
): Promise<void> {
  const current = await getFeedDetails(backend, feedId);
  const merged: FeedDetails = { ...current, ...changes, id: feedId };

  // The checkbox fields go through checkbox_to_sql_bool(), which returns 1 only
  // for the literal string "on" and 0 for everything else. Sending 1/0 (or
  // true/false) would silently disable every flag, so the checked value is "on".
  await backend.call('Pref_Feeds', 'editSave', {
    // HOOK_PREFS_EDIT_FEED fields first, so a plugin cannot shadow a core one.
    ...pluginFields,
    id: merged.id,
    title: merged.title,
    feed_url: merged.feed_url,
    site_url: merged.site_url,
    update_interval: merged.update_interval,
    purge_interval: merged.purge_interval,
    cat_id: merged.cat_id ?? 0,
    auth_login: merged.auth_login,
    auth_pass: merged.auth_pass,
    private: checkboxValue(merged.private),
    cache_images: checkboxValue(merged.cache_images),
    hide_images: checkboxValue(merged.hide_images),
    feed_language: merged.feed_language,
    include_in_digest: checkboxValue(merged.include_in_digest),
    always_display_enclosures: checkboxValue(merged.always_display_enclosures),
    mark_unread_on_update: checkboxValue(merged.mark_unread_on_update),
  });
}

/** The value `checkbox_to_sql_bool()` recognises as checked. */
function checkboxValue(checked: boolean): string {
  return checked ? 'on' : '';
}

/**
 * Invoke a plugin's article-button handler through `PluginHandler`.
 *
 * The backend dispatches `op=PluginHandler&plugin=<Class>&pmethod=<method>`;
 * the handler answers with an HTML fragment (a dialog body) that the caller
 * renders. Returns the raw body.
 */
export async function invokePluginHandler(
  backend: LegacyBackend,
  plugin: string,
  method: string,
  params: LegacyParams = {}
): Promise<string> {
  // PluginHandler::catchall($method) dispatches on the standard `method`
  // field and reads `plugin`; it validates the CSRF token itself (the transport
  // supplies it), so no `pmethod` is involved here.
  const response = await backend.call('PluginHandler', method, {
    plugin: plugin.toLowerCase(),
    ...params,
  });
  return response.raw;
}

/**
 * Fetch the full article text through the `af_readability` plugin.
 *
 * The plugin's `embed` method prints `{content: "..."}`; when the plugin is
 * disabled the backend answers E_UNKNOWN_PLUGIN and the transport throws.
 */
export async function getFullText(backend: LegacyBackend, articleId: number): Promise<string> {
  let response;

  try {
    response = await backend.call('PluginHandler', 'embed', {
      plugin: 'af_readability',
      id: articleId,
    });
  } catch (error) {
    // The backend explains why the plugin is missing (not installed, not
    // enabled, outdated API version, safe mode); keep that instead of a generic
    // "enable the plugin" hint.
    if (error instanceof LegacyApiError && error.code === 'E_UNKNOWN_PLUGIN') {
      const info = asString((error.params as Record<string, unknown>).info);
      throw new LegacyProtocolError(
        info !== ''
          ? `af_readability is not available: it ${info}.`
          : 'af_readability is not enabled. Install it in plugins/ or plugins.local/ and enable it in Preferences → Plugins.'
      );
    }
    throw error;
  }

  let body = response.body;
  if (!body) {
    try {
      body = JSON.parse(response.raw) as Record<string, unknown>;
    } catch {
      throw new LegacyProtocolError('af_readability returned a non-JSON response.');
    }
  }

  const content = asString(body.content);

  if (content === '') {
    throw new LegacyProtocolError(
      'This article has no readable text to fetch. It may be a video or an image-only post.'
    );
  }

  return content;
}

/** Article tags are stored comma-separated; `tags_str` is what the handler reads. */
export async function setArticleTags(
  backend: LegacyBackend,
  articleId: number,
  tags: string[]
): Promise<string[]> {
  const response = await backend.call('Article', 'setArticleTags', {
    id: articleId,
    tags_str: tags.join(','),
  });
  const body = requireBody(response, 'Article/setArticleTags');
  return Array.isArray(body.tags) ? body.tags.map((tag) => asString(tag)) : [];
}

/** Tag autocomplete; the handler expects `search` and returns a plain array. */
export async function completeTags(backend: LegacyBackend, search: string): Promise<string[]> {
  const response = await backend.call('Article', 'completeTags', { search });
  const body = requireBody(response, 'Article/completeTags');
  return Array.isArray(body.data) ? body.data.map((tag) => asString(tag)) : [];
}

/** Set an article's score; `ids` is a comma-delimited list. */
export async function setArticleScore(
  backend: LegacyBackend,
  articleIds: number[],
  score: number
): Promise<void> {
  if (articleIds.length === 0) return;
  await backend.call('Article', 'setScore', { ids: articleIds.join(','), score });
}

/**
 * There is no legacy endpoint that returns a preference value; the Dojo client
 * receives the ones it needs through `RPC/sanityCheck` init-params.
 */
export function getPref(): never {
  throw new LegacyUnsupportedOperation(
    'reading a preference (use RPC/sanityCheck init-params instead)'
  );
}

/** No legacy handler fetches a single article; content arrives with the list. */
export function getArticle(): never {
  throw new LegacyUnsupportedOperation(
    'fetching a single article (use the content already returned by Feeds/view)'
  );
}

/** Feed purging is a scheduled/CLI operation, not a backend.php method. */
export function purgeFeed(): never {
  throw new LegacyUnsupportedOperation('purging a feed (run update.php --purge-feed)');
}

/**
 * Import an OPML file. `Pref_Feeds/importOpml` prints a plain-text (HTML
 * fragment) log of what it did, so the raw body is returned for display.
 */
export async function importOpml(backend: LegacyBackend, file: Blob): Promise<string> {
  const response = await backend.upload(
    'Pref_Feeds',
    'importOpml',
    {},
    'opml_file',
    file,
    'import.opml'
  );
  return response.raw;
}

/**
 * Build the URL that streams an OPML export.
 *
 * `OPML/export` is a GET that sets `Content-Disposition: attachment`, so it
 * must be navigated to rather than fetched (fetch would return the bytes as a
 * string). It is in `csrf_ignore()`, so no token is needed.
 */
export function opmlExportUrl(includeSettings: boolean): string {
  const params = new URLSearchParams({ op: 'OPML', method: 'export' });
  if (includeSettings) {
    params.set('include_settings', '1');
  }
  return `/backend.php?${params.toString()}`;
}

/** Result codes `Pref_Feeds/uploadIcon` returns. */
export const ICON_UPLOAD_SUCCESS = 'E_ICON_UPLOAD_SUCCESS';
export const ICON_UPLOAD_FAILED = 'E_ICON_UPLOAD_FAILED';
export const ICON_FILE_TOO_LARGE = 'E_ICON_FILE_TOO_LARGE';
export const ICON_RENAME_FAILED = 'E_ICON_RENAME_FAILED';

export interface IconUploadResult {
  rc: string;
  /** Cache-busted URL for the stored icon; empty when the upload failed. */
  iconUrl: string;
}

/**
 * Upload a custom feed icon. `Pref_Feeds/uploadIcon` returns
 * `{rc, icon_url}`; the URL carries a `?ts=` cache-buster so the browser
 * re-fetches the new image.
 */
export async function uploadFeedIcon(
  backend: LegacyBackend,
  feedId: number,
  file: Blob
): Promise<IconUploadResult> {
  const response = await backend.upload(
    'Pref_Feeds',
    'uploadIcon',
    { feed_id: feedId },
    'icon_file',
    file,
    'icon'
  );
  const body = requireBody(response, 'Pref_Feeds/uploadIcon');
  return { rc: asString(body.rc), iconUrl: asString(body.icon_url) };
}

/** Remove a feed's custom icon, restoring the auto-detected favicon. */
export async function removeFeedIcon(backend: LegacyBackend, feedId: number): Promise<void> {
  await backend.call('Pref_Feeds', 'removeIcon', { feed_id: feedId });
}

/**
 * The keyboard-shortcuts help. `RPC/hotkeyHelp` prints an HTML fragment
 * (the hotkey map formatted as a list), so the raw body is returned for the
 * caller to sanitize and display.
 */
export async function getHotkeyHelp(backend: LegacyBackend): Promise<string> {
  const response = await backend.call('RPC', 'hotkeyHelp');
  return response.raw;
}

export interface PluginInfo {
  name: string;
  is_local: boolean;
  system_enabled: boolean;
  user_enabled: boolean;
  has_data: boolean;
  is_system: boolean;
  version: string;
  author: string;
  description: string;
  more_info: string;
}

export interface PluginsList {
  plugins: PluginInfo[];
  /** Whether the current user may install/update/uninstall plugins. */
  isAdmin: boolean;
}

/**
 * `Pref_Prefs/getPluginsList` returns every plugin with its enabled state.
 * System plugins are enabled by config and cannot be toggled per user.
 */
export async function getPluginsList(backend: LegacyBackend): Promise<PluginsList> {
  const response = await backend.call('Pref_Prefs', 'getPluginsList');
  const body = requireBody(response, 'Pref_Prefs/getPluginsList');
  const rows = expectArray(body.plugins, 'Pref_Prefs/getPluginsList.plugins');

  const plugins = rows.map((raw) => {
    const plugin = expectObject(raw, 'Pref_Prefs/getPluginsList.plugin');
    return {
      name: asString(plugin.name),
      is_local: asBoolean(plugin.is_local),
      system_enabled: asBoolean(plugin.system_enabled),
      user_enabled: asBoolean(plugin.user_enabled),
      has_data: asBoolean(plugin.has_data),
      is_system: asBoolean(plugin.is_system),
      version: asString(plugin.version),
      author: asString(plugin.author),
      description: asString(plugin.description),
      more_info: asString(plugin.more_info),
    } satisfies PluginInfo;
  });

  return { plugins, isAdmin: asBoolean(body.is_admin) };
}

/**
 * Persist the user's enabled-plugin list. `Pref_Prefs/setplugins` replaces the
 * stored list with the names given; system plugins are managed by config and
 * must not be included.
 */
export async function setEnabledPlugins(
  backend: LegacyBackend,
  names: string[]
): Promise<void> {
  await backend.call('Pref_Prefs', 'setplugins', { plugins: names });
}

/**
 * Build the tree payload `Pref_Feeds/savefeedorder` expects.
 *
 * The handler walks `items` keyed by node id: the root node lists the
 * uncategorized feeds and the categories in display order, and each category
 * node lists its feeds. Every leaf is a `{_reference}` pointing at a
 * `FEED:<id>` or `CAT:<id>`.
 */
export function buildFeedOrderPayload(
  categories: Array<{ id: number }>,
  feeds: Array<{ id: number; cat_id?: number | null }>
): { items: Array<Record<string, unknown>> } {
  const rootItems: Array<Record<string, unknown>> = [];
  const catItems = new Map<number, Array<Record<string, unknown>>>();

  for (const category of categories) {
    catItems.set(category.id, []);
  }

  for (const feed of feeds) {
    const reference = { _reference: `FEED:${feed.id}` };
    const bucket = feed.cat_id != null ? catItems.get(feed.cat_id) : undefined;
    if (bucket) {
      bucket.push(reference);
    } else {
      rootItems.push(reference);
    }
  }

  // The backend indexes `items` by node id at the top level, so categories
  // must be siblings of root (root references them) rather than nested.
  const categoryNodes = categories.map(category => ({
    id: `CAT:${category.id}`,
    _reference: `CAT:${category.id}`,
    items: catItems.get(category.id) ?? [],
  }));

  for (const category of categories) {
    rootItems.push({ _reference: `CAT:${category.id}` });
  }

  return { items: [{ id: 'root', items: rootItems }, ...categoryNodes] };
}

/** Persist the feed/category tree order and category membership. */
export async function saveFeedOrder(
  backend: LegacyBackend,
  categories: Array<{ id: number }>,
  feeds: Array<{ id: number; cat_id?: number | null }>
): Promise<void> {
  const payload = JSON.stringify(buildFeedOrderPayload(categories, feeds));
  await backend.call('Pref_Feeds', 'savefeedorder', { payload });
}

export interface PrefsActionResult {
  /** False when the handler returned a `format_error()` block. */
  ok: boolean;
  /** The handler's message with its HTML wrapper stripped. */
  message: string;
}

/**
 * Interpret a preferences handler that answers with an HTML fragment.
 *
 * Handlers such as `Pref_Prefs/changepassword` print `format_notice()` on
 * success and `format_error()` on failure, both as `<div class="alert ...">`
 * blocks. The class is the only machine-readable signal, so success is "no
 * `alert-danger`" and the message is the tag-stripped body.
 */
function parsePrefsResult(raw: string): PrefsActionResult {
  const message = stripTags(raw);
  return { ok: raw.trim() !== '' && !raw.includes('alert-danger'), message };
}

/**
 * Change the current user's password.
 *
 * `Pref_Prefs/changepassword` validates the inputs server-side (blank, equal,
 * mismatched, disallowed characters) and delegates to the authentication
 * module. It answers with an HTML fragment, parsed by `parsePrefsResult`.
 */
export async function changePassword(
  backend: LegacyBackend,
  oldPassword: string,
  newPassword: string,
  confirmPassword: string
): Promise<PrefsActionResult> {
  const response = await backend.call('Pref_Prefs', 'changepassword', {
    old_password: oldPassword,
    new_password: newPassword,
    confirm_password: confirmPassword,
  });
  return parsePrefsResult(response.raw);
}

export interface PluginSurfaces {
  /** HTML for HOOK_MAIN_TOOLBAR_BUTTON (left side of the main toolbar). */
  mainToolbar: string;
  /** HTML for HOOK_TOOLBAR_BUTTON (the toolbar action menu). */
  toolbar: string;
  /** HTML for HOOK_FEED_TREE (above the feed tree). */
  feedTree: string;
  /** HTML for HOOK_ACTION_ITEM (inside the actions menu). */
  actionItems: string;
  /** HTML for HOOK_HEADLINE_TOOLBAR_BUTTON (per-feed headline toolbar). */
  headlineToolbar: string;
  /** Extra sort options from HOOK_HEADLINES_CUSTOM_SORT_MAP. */
  customSortMap: Record<string, string>;
}

/**
 * Fetch the HTML fragments plugins provide for the main toolbar.
 *
 * The legacy shell rendered this markup directly and let the plugin's own JS
 * run. The Vue app cannot execute that JS, so the fragments are only useful
 * for handlers that follow the `Plugins.<Class>.<method>()` convention; see
 * `preparePluginSurfaceHtml`.
 */
export async function getPluginButtons(
  backend: LegacyBackend,
  feedId?: number,
  isCat?: boolean
): Promise<PluginSurfaces> {
  const response = await backend.call('RPC', 'getPluginButtons', {
    feed: feedId ?? 0,
    is_cat: isCat ? 1 : 0,
  });
  const body = requireBody(response, 'RPC/getPluginButtons');

  const customSortMap: Record<string, string> = {};
  if (body.custom_sort_map && typeof body.custom_sort_map === 'object') {
    for (const [key, value] of Object.entries(body.custom_sort_map as Record<string, unknown>)) {
      customSortMap[key] = asString(value);
    }
  }

  return {
    mainToolbar: asString(body.main_toolbar),
    toolbar: asString(body.toolbar),
    feedTree: asString(body.feed_tree),
    actionItems: asString(body.action_items),
    headlineToolbar: asString(body.headline_toolbar),
    customSortMap,
  };
}

/**
 * Fetch HOOK_LOGINFORM_ADDITIONAL_BUTTONS for the Vue login screen.
 *
 * `public.php` is the unauthenticated entry point (the same one the legacy
 * login form used), so this bypasses the backend.php transport.
 */
export async function getLoginFormButtons(): Promise<string> {
  const response = await fetch('public.php?op=loginformbuttons', {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new LegacyProtocolError(`public.php answered ${response.status}`);
  }

  const body = (await response.json()) as Record<string, unknown>;
  return asString(body.html);
}

/** Registration policy for the login screen (`public.php?op=registration`). */
export interface RegistrationPolicy {
  enabled: boolean;
  needs_approval: boolean;
  min_password_length: number;
}

export async function getRegistrationPolicy(): Promise<RegistrationPolicy> {
  const response = await fetch('public.php?op=registration', {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new LegacyProtocolError(`public.php answered ${response.status}`);
  }

  const body = (await response.json()) as Record<string, unknown>;
  const minLength = body.min_password_length;

  return {
    enabled: body.enabled === true,
    needs_approval: body.needs_approval === true,
    min_password_length: typeof minLength === 'number' && minLength > 0 ? minLength : 8,
  };
}

export interface RegisterAccountInput {
  login: string;
  password: string;
  email?: string;
  honeypot?: string;
  altcha?: string;
}

export interface RegisterAccountResult {
  ok: boolean;
  needs_approval: boolean;
}

/**
 * Create an account through `public.php?op=register`.
 *
 * The endpoint is unauthenticated, so the proof-of-work payload and the
 * honeypot travel with the request; the server rejects the call when either is
 * missing. A rejected registration throws so the caller can show the reason.
 */
export async function registerAccount(input: RegisterAccountInput): Promise<RegisterAccountResult> {
  const form = new URLSearchParams();
  form.set('login', input.login);
  form.set('password', input.password);
  if (input.email) form.set('email', input.email);
  if (input.honeypot) form.set('website', input.honeypot);
  if (input.altcha) form.set('altcha', input.altcha);

  const response = await fetch('public.php?op=register', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
  });

  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;

  if (!response.ok || body.ok !== true) {
    throw new LegacyProtocolError(
      asString(body.error) || `Registration failed (${response.status})`
    );
  }

  return { ok: true, needs_approval: body.needs_approval === true };
}

/** Fetch one plugin-provided preferences section (`HOOK_PREFS_TAB_SECTION`). */
export async function getPluginPrefsSection(
  backend: LegacyBackend,
  section: string
): Promise<string> {
  const response = await backend.call('RPC', 'getPluginPrefsSection', { section });
  const body = requireBody(response, 'RPC/getPluginPrefsSection');
  return asString(body.html);
}

const PLUGIN_HANDLER_ATTR =
  /onclick=(["'])\s*(?:return\s+)?Plugins\.(\w+)\.(\w+)\(\s*\)\s*;?\s*\1/gi;

/**
 * Rewrite a plugin's no-argument inline handler into data attributes the Vue
 * host can dispatch.
 *
 * Only `Plugins.<Class>.<method>()` calls can be forwarded to `PluginHandler`;
 * calls that need arguments relied on the plugin's deleted JS to build the
 * request, so they are left alone and do nothing.
 *
 * @remarks SECURITY: this function rewrites, it does not sanitize. Every caller
 * must pass the result through DOMPurify before rendering, which is what removes
 * the remaining inline handlers. The only caller is `PluginSurface`, which
 * sanitizes immediately; a regex strip here would be an incomplete sanitizer
 * (CodeQL js/incomplete-multi-character-sanitization).
 */
export function preparePluginSurfaceHtml(html: string): string {
  if (!html) return '';

  return html.replace(PLUGIN_HANDLER_ATTR, 'data-plugin="$2" data-method="$3"');
}

// ============================================
// Administration: users
// ============================================

export interface UserRow {
  id: number;
  login: string;
  access_level: number;
  access_level_name: string;
  email: string;
  full_name: string;
  otp_enabled: boolean;
  num_feeds: number;
  created: string;
  last_login: string;
}

export interface UsersList {
  users: UserRow[];
  accessLevelNames: Record<string, string>;
}

export async function getUsers(
  backend: LegacyBackend,
  search = '',
  sort = 'login'
): Promise<UsersList> {
  const response = await backend.call('Pref_Users', 'getUsers', { search, sort });
  const body = requireBody(response, 'Pref_Users/getUsers');
  const rows = expectArray(body.users, 'Pref_Users/getUsers.users');

  const users = rows.map((raw) => {
    const user = expectObject(raw, 'Pref_Users/getUsers.user');
    return {
      id: asNumber(user.id),
      login: asString(user.login),
      access_level: asNumber(user.access_level),
      access_level_name: asString(user.access_level_name),
      email: asString(user.email),
      full_name: asString(user.full_name),
      otp_enabled: asBoolean(user.otp_enabled),
      num_feeds: asNumber(user.num_feeds),
      created: asString(user.created),
      last_login: asString(user.last_login),
    };
  });

  const names: Record<string, string> = {};
  const rawNames = expectObject(body.access_level_names, 'Pref_Users/getUsers.access_level_names');
  for (const [key, value] of Object.entries(rawNames)) {
    names[key] = asString(value);
  }

  return { users, accessLevelNames: names };
}

export interface UserDetails {
  login: string;
  access_level: number;
  created: string;
  last_login: string;
  stored_articles: number;
  feeds: Array<{ id: number; title: string; site_url: string; icon_url: string }>;
}

export async function getUserDetails(backend: LegacyBackend, id: number): Promise<UserDetails> {
  const response = await backend.call('Pref_Users', 'getUserDetails', { id });
  const body = requireBody(response, 'Pref_Users/getUserDetails');

  const feeds = expectArray(body.feeds, 'Pref_Users/getUserDetails.feeds').map((raw) => {
    const feed = expectObject(raw, 'Pref_Users/getUserDetails.feed');
    return {
      id: asNumber(feed.id),
      title: asString(feed.title),
      site_url: asString(feed.site_url),
      icon_url: asString(feed.icon_url),
    };
  });

  return {
    login: asString(body.login),
    access_level: asNumber(body.access_level),
    created: asString(body.created),
    last_login: asString(body.last_login),
    stored_articles: asNumber(body.stored_articles),
    feeds,
  };
}

export interface AddUserResult {
  status: number;
  login: string;
  password: string;
  message: string;
  error: string;
}

/**
 * `Pref_Users/add` returns the generated password separately from the message
 * so the UI can offer it for copying without parsing localised prose.
 */
export async function addUser(backend: LegacyBackend, login: string): Promise<AddUserResult> {
  const response = await backend.call('Pref_Users', 'add', { login });
  const body = response.body;

  if (body !== null) {
    return {
      status: asNumber(body.status, 1),
      login: asString(body.login),
      password: asString(body.password),
      message: asString(body.message),
      error: asString(body.error),
    };
  }

  // Older plain-text response: keep it visible but there is no separate password.
  return { status: 0, login, password: '', message: response.raw, error: '' };
}

export async function removeUsers(backend: LegacyBackend, ids: number[]): Promise<void> {
  await backend.call('Pref_Users', 'remove', { ids: ids.join(',') });
}

export interface UserEdit {
  id: number;
  login: string;
  access_level: number;
  email: string;
  full_name: string;
  otp_enabled: boolean;
  password?: string;
}

export async function saveUser(backend: LegacyBackend, user: UserEdit): Promise<void> {
  await backend.call('Pref_Users', 'editSave', {
    id: user.id,
    login: user.login,
    access_level: user.access_level,
    email: user.email,
    full_name: user.full_name,
    otp_enabled: checkboxValue(user.otp_enabled),
    password: user.password ?? '',
  });
}

export async function resetUserPassword(backend: LegacyBackend, id: number): Promise<void> {
  await backend.call('Pref_Users', 'resetPass', { id });
}

// ============================================
// Administration: system
// ============================================

export interface SystemLogEntry {
  errno: number;
  errno_name: string;
  filename: string;
  message: string;
  context: string;
  login: string;
  date: string;
}

export interface SystemLog {
  entries: SystemLogEntry[];
  page: number;
  pages: number;
  total: number;
  severity: number;
  enabled: boolean;
}

export async function getSystemLog(
  backend: LegacyBackend,
  page = 0,
  severity = 512
): Promise<SystemLog> {
  const response = await backend.call('Pref_System', 'getLog', { page, severity });
  const body = requireBody(response, 'Pref_System/getLog');

  const entries = expectArray(body.entries, 'Pref_System/getLog.entries').map((raw) => {
    const entry = expectObject(raw, 'Pref_System/getLog.entry');
    return {
      errno: asNumber(entry.errno),
      errno_name: asString(entry.errno_name),
      filename: asString(entry.filename),
      message: asString(entry.message),
      context: asString(entry.context),
      login: asString(entry.login),
      date: asString(entry.date),
    };
  });

  return {
    entries,
    page: asNumber(body.page),
    pages: asNumber(body.pages, 1),
    total: asNumber(body.total),
    severity: asNumber(body.severity, severity),
    enabled: body.enabled === undefined ? true : asBoolean(body.enabled),
  };
}

export async function clearSystemLog(backend: LegacyBackend): Promise<void> {
  await backend.call('Pref_System', 'clearLog');
}

export interface TestEmailResult {
  ok: boolean;
  error: string;
}

export async function sendTestEmail(
  backend: LegacyBackend,
  address: string
): Promise<TestEmailResult> {
  const response = await backend.call('Pref_System', 'sendTestEmail', { mail_address: address });
  const body = requireBody(response, 'Pref_System/sendTestEmail');
  return { ok: asBoolean(body.rc), error: asString(body.error) };
}

export interface ScheduledTask {
  task_name: string;
  schedule: string;
  last_run: string;
  duration: number;
  rc: number;
}

export async function getScheduledTasks(backend: LegacyBackend): Promise<ScheduledTask[]> {
  const response = await backend.call('Pref_System', 'getScheduledTasksList');
  const body = requireBody(response, 'Pref_System/getScheduledTasksList');
  return expectArray(body.tasks, 'Pref_System/getScheduledTasksList.tasks').map((raw) => {
    const task = expectObject(raw, 'Pref_System/getScheduledTasksList.task');
    return {
      task_name: asString(task.task_name),
      schedule: asString(task.schedule),
      last_run: asString(task.last_run),
      duration: asNumber(task.duration),
      rc: asNumber(task.rc),
    };
  });
}

export async function getPhpInfo(backend: LegacyBackend): Promise<string> {
  const response = await backend.call('Pref_System', 'getphpinfo');
  return response.raw;
}

// ============================================
// Account: personal data, OTP, app passwords
// ============================================

export interface PersonalData {
  email: string;
  full_name: string;
  otp_enabled: boolean;
  otp_qrcode: string | null;
}

export async function getPersonalData(backend: LegacyBackend): Promise<PersonalData> {
  const response = await backend.call('Pref_Prefs', 'getPersonalData');
  const body = requireBody(response, 'Pref_Prefs/getPersonalData');
  return {
    email: asString(body.email),
    full_name: asString(body.full_name),
    otp_enabled: asBoolean(body.otp_enabled),
    otp_qrcode: typeof body.otp_qrcode === 'string' && body.otp_qrcode ? body.otp_qrcode : null,
  };
}

export async function changePersonalData(
  backend: LegacyBackend,
  email: string,
  fullName: string
): Promise<string> {
  const response = await backend.call('Pref_Prefs', 'changePersonalData', {
    email,
    full_name: fullName,
  });
  return response.raw;
}

export async function enableOtp(
  backend: LegacyBackend,
  password: string,
  otp: string
): Promise<string> {
  const response = await backend.call('Pref_Prefs', 'otpenable', { password, otp });
  return response.raw;
}

export async function disableOtp(backend: LegacyBackend, password: string): Promise<string> {
  const response = await backend.call('Pref_Prefs', 'otpdisable', { password });
  return response.raw;
}

export interface AppPassword {
  id: number;
  title: string;
  created: string;
  last_used: string;
}

export async function getAppPasswords(backend: LegacyBackend): Promise<AppPassword[]> {
  const response = await backend.call('Pref_Prefs', 'getAppPasswords');
  const body = requireBody(response, 'Pref_Prefs/getAppPasswords');
  return expectArray(body.passwords, 'Pref_Prefs/getAppPasswords.passwords').map((raw) => {
    const pass = expectObject(raw, 'Pref_Prefs/getAppPasswords.password');
    return {
      id: asNumber(pass.id),
      title: asString(pass.title),
      created: asString(pass.created),
      last_used: asString(pass.last_used),
    };
  });
}

export interface AppPasswordResult {
  password: string;
  error: string | null;
}

export async function createAppPassword(
  backend: LegacyBackend,
  title: string
): Promise<AppPasswordResult> {
  const response = await backend.call('Pref_Prefs', 'createAppPassword', { title });
  const body = requireBody(response, 'Pref_Prefs/createAppPassword');
  return {
    password: asString(body.password),
    error: body.error ? asString(body.error) : null,
  };
}

export async function deleteAppPasswords(backend: LegacyBackend, ids: number[]): Promise<void> {
  await backend.call('Pref_Prefs', 'deleteAppPasswords', { ids });
}

// ============================================
// Account: profiles, custom CSS, digest
// ============================================

export async function activateProfile(backend: LegacyBackend, id: number): Promise<void> {
  await backend.call('Pref_Prefs', 'activateprofile', { id });
}

export async function cloneProfile(
  backend: LegacyBackend,
  oldProfile: number,
  newTitle: string
): Promise<void> {
  await backend.call('Pref_Prefs', 'cloneprofile', {
    old_profile: oldProfile,
    new_title: newTitle,
  });
}

export async function addProfile(backend: LegacyBackend, title: string): Promise<void> {
  await backend.call('Pref_Prefs', 'addprofile', { title });
}

export async function saveProfile(
  backend: LegacyBackend,
  id: number,
  title: string
): Promise<void> {
  await backend.call('Pref_Prefs', 'saveprofile', { id, value: title });
}

export async function removeProfiles(backend: LegacyBackend, ids: number[]): Promise<void> {
  await backend.call('Pref_Prefs', 'remprofiles', { ids });
}

export async function customizeCss(backend: LegacyBackend): Promise<string> {
  const response = await backend.call('Pref_Prefs', 'customizeCSS');
  const body = requireBody(response, 'Pref_Prefs/customizeCSS');
  return asString(body.value);
}

/** The digest preview is `[html, count, affected_ids, text]`. */
export async function previewDigest(backend: LegacyBackend): Promise<string> {
  const response = await backend.call('Pref_Prefs', 'previewDigest');
  const body = requireBody(response, 'Pref_Prefs/previewDigest');
  const data = expectArray(body.data, 'Pref_Prefs/previewDigest');
  return asString(data[0]);
}

export async function resetConfig(backend: LegacyBackend): Promise<void> {
  await backend.call('Pref_Prefs', 'resetconfig');
}

// ============================================
// Feeds: sharing, maintenance, batch operations
// ============================================

export interface FeedSharingUrl {
  title: string;
  link: string;
}

export async function getSharedUrl(
  backend: LegacyBackend,
  id: number,
  isCat: boolean,
  search = ''
): Promise<FeedSharingUrl> {
  const response = await backend.call('Pref_Feeds', 'getSharedURL', {
    id,
    is_cat: isCat ? 1 : 0,
    search,
  });
  const body = requireBody(response, 'Pref_Feeds/getSharedURL');
  return { title: asString(body.title), link: asString(body.link) };
}

export async function regenFeedKey(
  backend: LegacyBackend,
  id: number,
  isCat: boolean
): Promise<string> {
  const response = await backend.call('Pref_Feeds', 'regenFeedKey', {
    id,
    is_cat: isCat ? 1 : 0,
  });
  const body = requireBody(response, 'Pref_Feeds/regenFeedKey');
  return asString(body.link);
}

export async function clearFeedKeys(backend: LegacyBackend): Promise<void> {
  await backend.call('Pref_Feeds', 'clearKeys');
}

export interface InactiveFeed {
  id: number;
  title: string;
  site_url: string;
  feed_url: string;
  last_article: string;
}

export async function getInactiveFeeds(backend: LegacyBackend): Promise<InactiveFeed[]> {
  const response = await backend.call('Pref_Feeds', 'inactiveFeeds');
  const body = requireBody(response, 'Pref_Feeds/inactiveFeeds');
  // The legacy handler prints a bare JSON array; accept the wrapped shape too.
  const rows = Array.isArray(body)
    ? body
    : expectArray(body.data, 'Pref_Feeds/inactiveFeeds');
  return rows.map((raw) => {
    const feed = expectObject(raw, 'Pref_Feeds/inactiveFeeds.feed');
    return {
      id: asNumber(feed.id),
      title: asString(feed.title),
      site_url: asString(feed.site_url),
      feed_url: asString(feed.feed_url),
      last_article: asString(feed.last_article),
    };
  });
}

export interface FeedWithError {
  id: number;
  title: string;
  feed_url: string;
  last_error: string;
  site_url: string;
}

export async function getFeedsWithErrors(backend: LegacyBackend): Promise<FeedWithError[]> {
  const response = await backend.call('Pref_Feeds', 'feedsWithErrors');
  const body = requireBody(response, 'Pref_Feeds/feedsWithErrors');
  // The legacy handler prints a bare JSON array; accept the wrapped shape too.
  const rows = Array.isArray(body)
    ? body
    : expectArray(body.data, 'Pref_Feeds/feedsWithErrors');
  return rows.map((raw) => {
    const feed = expectObject(raw, 'Pref_Feeds/feedsWithErrors.feed');
    return {
      id: asNumber(feed.id),
      title: asString(feed.title),
      feed_url: asString(feed.feed_url),
      last_error: asString(feed.last_error),
      site_url: asString(feed.site_url),
    };
  });
}

export async function batchAddFeeds(
  backend: LegacyBackend,
  feeds: string,
  catId: number,
  login = '',
  pass = ''
): Promise<void> {
  await backend.call('Pref_Feeds', 'batchAddFeeds', {
    cat: catId || '',
    feeds,
    login,
    pass,
  });
}

export async function batchEditFeeds(
  backend: LegacyBackend,
  ids: number[],
  fields: Record<string, string>
): Promise<void> {
  await backend.call('Pref_Feeds', 'batchEditSave', {
    ids: ids.join(','),
    ...fields,
  });
}

export async function resetFeedOrder(backend: LegacyBackend): Promise<void> {
  await backend.call('Pref_Feeds', 'feedsortreset');
}

export async function resetCategoryOrder(backend: LegacyBackend): Promise<void> {
  await backend.call('Pref_Feeds', 'catsortreset');
}

// ============================================
// Plugins: installer and updates
// ============================================

export interface AvailablePlugin {
  name: string;
  description: string;
  topics: string[];
  html_url: string;
  clone_url: string;
  last_update: string;
}

export async function getAvailablePlugins(backend: LegacyBackend): Promise<AvailablePlugin[]> {
  const response = await backend.call('Pref_Prefs', 'getAvailablePlugins');
  const body = requireBody(response, 'Pref_Prefs/getAvailablePlugins');
  return expectArray(body.data, 'Pref_Prefs/getAvailablePlugins').map((raw) => {
    const plugin = expectObject(raw, 'Pref_Prefs/getAvailablePlugins.plugin');
    return {
      name: asString(plugin.name),
      description: asString(plugin.description),
      topics: Array.isArray(plugin.topics) ? plugin.topics.map((topic) => asString(topic)) : [],
      html_url: asString(plugin.html_url),
      clone_url: asString(plugin.clone_url),
      last_update: asString(plugin.last_update),
    };
  });
}

export async function installPlugin(
  backend: LegacyBackend,
  name: string
): Promise<Record<string, unknown>> {
  const response = await backend.call('Pref_Prefs', 'installPlugin', { plugin: name });
  return requireBody(response, 'Pref_Prefs/installPlugin');
}

export async function uninstallPlugin(backend: LegacyBackend, name: string): Promise<void> {
  await backend.call('Pref_Prefs', 'uninstallPlugin', { plugin: name });
}

/**
 * One row of `Pref_Prefs/checkForPluginUpdates` or `updateLocalPlugins`.
 * `rv` carries the raw `git` result: an object when the backend ran a command,
 * `null` when it had nothing to do (the PHP side answers with an empty array).
 */
export interface PluginUpdateEntry {
  /** Local plugin directory, i.e. the lower-cased plugin class name. */
  plugin: string;
  rv: Record<string, unknown> | null;
}

/**
 * `_update_plugin()` and `_plugin_needs_update()` answer `[]` when they ran
 * nothing (no `.git`, or a branch outside the allowed list) and a `git` result
 * object otherwise. Anything else is a malformed payload and must not be
 * mistaken for a skipped plugin.
 */
function parsePluginUpdateResult(rv: unknown, context: string): Record<string, unknown> | null {
  if (rv === null) return null;

  if (Array.isArray(rv)) {
    if (rv.length === 0) return null;
    throw new LegacyProtocolError(
      `${context}: expected an empty array or a result object, received ${rv.length} entries.`
    );
  }

  return expectObject(rv, context);
}

function parsePluginUpdateEntries(raw: unknown, context: string): PluginUpdateEntry[] {
  return expectArray(raw, context).map((item) => {
    const entry = expectObject(item, `${context}.entry`);
    return {
      plugin: asString(entry.plugin),
      rv: parsePluginUpdateResult(entry.rv, `${context}.entry.rv`),
    } satisfies PluginUpdateEntry;
  });
}

/** Plugins with commits behind their upstream; only those are returned. */
export async function checkForPluginUpdates(
  backend: LegacyBackend
): Promise<PluginUpdateEntry[]> {
  const response = await backend.call('Pref_Prefs', 'checkForPluginUpdates');
  const body = requireBody(response, 'Pref_Prefs/checkForPluginUpdates');
  return parsePluginUpdateEntries(body.data, 'Pref_Prefs/checkForPluginUpdates');
}

export async function updateLocalPlugins(
  backend: LegacyBackend,
  plugins: string[]
): Promise<PluginUpdateEntry[]> {
  const response = await backend.call('Pref_Prefs', 'updateLocalPlugins', {
    plugins: plugins.join(','),
  });
  const body = requireBody(response, 'Pref_Prefs/updateLocalPlugins');
  return parsePluginUpdateEntries(body.data, 'Pref_Prefs/updateLocalPlugins');
}

export async function clearPluginData(backend: LegacyBackend, name: string): Promise<void> {
  await backend.call('Pref_Prefs', 'clearplugindata', { name });
}

export interface PluginPrefsTab {
  id: string;
  section: string;
  plugin: string;
  title: string;
  html: string;
}

/** Fetch the plugin-provided preference tabs (`HOOK_PREFS_TAB`). */
export async function getPluginPrefsTabs(backend: LegacyBackend): Promise<PluginPrefsTab[]> {
  const response = await backend.call('RPC', 'getPluginPrefsTabs');
  const body = requireBody(response, 'RPC/getPluginPrefsTabs');
  return expectArray(body.tabs, 'RPC/getPluginPrefsTabs.tabs').map((raw) => {
    const tab = expectObject(raw, 'RPC/getPluginPrefsTabs.tab');
    return {
      id: asString(tab.id),
      section: asString(tab.section),
      plugin: asString(tab.plugin),
      title: asString(tab.title),
      html: asString(tab.html),
    };
  });
}

/** Clone one or more filters. */
export async function cloneFilter(
  backend: LegacyBackend,
  ids: number[],
  newTitle: string
): Promise<void> {
  await backend.call('Pref_Filters', 'clone', {
    ids: ids.join(','),
    new_filter_title: newTitle,
  });
}

/** Persist the filter order; the handler expects the legacy tree payload. */
export async function saveFilterOrder(backend: LegacyBackend, ids: number[]): Promise<void> {
  const payload = JSON.stringify({
    items: [{ items: ids.map((id) => ({ _reference: `FILTER:${id}` })) }],
  });
  await backend.call('Pref_Filters', 'savefilterorder', { payload });
}

export async function resetFilterOrder(backend: LegacyBackend): Promise<void> {
  await backend.call('Pref_Filters', 'filtersortreset');
}

export interface FilterTestItem {
  title: string;
  feed_title: string;
  date: string;
  content_preview: string;
  rules: string[];
}

export interface FilterTestResult {
  pre_filtering_count: number;
  items: FilterTestItem[];
}

/** Run a filter against recent articles without saving it. */
export async function testFilter(
  backend: LegacyBackend,
  rules: Array<Record<string, unknown>>,
  matchAny: boolean,
  inverse: boolean,
  offset = 0,
  limit = 100
): Promise<FilterTestResult> {
  const response = await backend.call('Pref_Filters', 'testFilterDo', {
    offset,
    limit,
    match_any_rule: checkboxValue(matchAny),
    inverse: checkboxValue(inverse),
    rule: rules.map((rule) => JSON.stringify(rule)),
  });
  const body = requireBody(response, 'Pref_Filters/testFilterDo');
  const items = expectArray(body.items, 'Pref_Filters/testFilterDo.items').map((raw) => {
    const item = expectObject(raw, 'Pref_Filters/testFilterDo.item');
    return {
      title: asString(item.title),
      feed_title: asString(item.feed_title),
      date: asString(item.date),
      content_preview: asString(item.content_preview),
      rules: Array.isArray(item.rules) ? item.rules.map((rule) => asString(rule)) : [],
    };
  });

  return { pre_filtering_count: asNumber(body.pre_filtering_count), items };
}

export type CoreUpdateState = 'idle' | 'running' | 'success' | 'failed';

export interface CoreUpdateStatus {
  state: CoreUpdateState;
  tag: string;
  backup: boolean;
  backup_file: string;
  progress: number;
  message: string;
  log: string;
  started_at: number;
  finished_at: number;
}

export interface UpdateInfo {
  /** Version currently running. */
  current_version: string;
  /** Latest published release, when the check is enabled and succeeded. */
  latest_release: { tag_name: string; html_url: string; published_at: string; body: string } | null;
  /** Every newer stable release, newest first, for the cumulative changelog. */
  releases: Array<{ tag_name: string; html_url: string; published_at: string; body: string }>;
  /** Set only when the latest release is newer than the running version. */
  changeset: { id: string; timestamp: number; compare_url: string } | null;
  /** Local plugin names that have updates. */
  plugins: string[];
  /** Unix time of this check. */
  checked_at: number;
  /** True when GitHub could not be reached, so the result is unknown. */
  check_failed: boolean;
}

/** Check for a newer core release and updated local plugins (admins only). */
export async function checkForUpdates(backend: LegacyBackend, force = false): Promise<UpdateInfo> {
  const response = await backend.call(
    'RPC',
    'checkforupdates',
    force ? { force: 1 } : {}
  );
  const body = requireBody(response, 'RPC/checkforupdates');

  const raw = body.changeset;
  const changeset =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? {
          id: asString((raw as Record<string, unknown>).id),
          timestamp: asNumber((raw as Record<string, unknown>).timestamp),
          compare_url: asString((raw as Record<string, unknown>).compare_url),
        }
      : null;

  const parseRelease = (value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const release = value as Record<string, unknown>;
    if (typeof release.tag_name !== 'string' || release.tag_name === '') return null;
    return {
      tag_name: release.tag_name,
      html_url: typeof release.html_url === 'string' ? release.html_url : '',
      published_at: typeof release.published_at === 'string' ? release.published_at : '',
      body: typeof release.body === 'string' ? release.body : '',
    };
  };

  const latestRelease = parseRelease(body.latest_release);
  const parsedReleases = Array.isArray(body.releases)
    ? body.releases
        .map(parseRelease)
        .filter((release): release is NonNullable<typeof release> => release !== null)
    : [];
  const releases = parsedReleases.length > 0
    ? parsedReleases
    : latestRelease
      ? [latestRelease]
      : [];

  const plugins = Array.isArray(body.plugins)
    ? body.plugins
        .map((item) =>
          typeof item === 'string'
            ? item
            : asString((item as Record<string, unknown>)?.plugin)
        )
        .filter((name) => name !== '')
    : [];

  return {
    current_version: asString(body.current_version),
    latest_release: latestRelease,
    releases,
    changeset,
    plugins,
    checked_at: asNumber(body.checked_at),
    check_failed: asBoolean(body.check_failed),
  };
}

function parseCoreUpdateStatus(body: Record<string, unknown>): CoreUpdateStatus {
  const state = asString(body.state);
  const states: CoreUpdateState[] = ['idle', 'running', 'success', 'failed'];

  return {
    state: states.includes(state as CoreUpdateState) ? (state as CoreUpdateState) : 'idle',
    tag: asString(body.tag),
    backup: asBoolean(body.backup),
    backup_file: asString(body.backup_file),
    progress: Math.max(0, Math.min(100, asNumber(body.progress))),
    message: asString(body.message),
    log: asString(body.log),
    started_at: asNumber(body.started_at),
    finished_at: asNumber(body.finished_at),
  };
}

/** Start a detached core update (admins only; published releases only). */
export async function updateCore(
  backend: LegacyBackend,
  backup: boolean
): Promise<CoreUpdateStatus> {
  const response = await backend.call('RPC', 'updatecore', { backup: backup ? 1 : 0 });
  return parseCoreUpdateStatus(requireBody(response, 'RPC/updatecore'));
}

/** Read the progress of the running or last core update. */
export async function getCoreUpdateStatus(backend: LegacyBackend): Promise<CoreUpdateStatus> {
  const response = await backend.call('RPC', 'updatecorestatus');
  return parseCoreUpdateStatus(requireBody(response, 'RPC/updatecorestatus'));
}

/**
 * Acknowledge a finished update from a page that already runs the installed
 * tag, so the success notice is not shown again on the next visit.
 */
export async function clearCoreUpdateStatus(backend: LegacyBackend): Promise<CoreUpdateStatus> {
  const response = await backend.call('RPC', 'updatecorestatus', { clear: 1 });
  return parseCoreUpdateStatus(requireBody(response, 'RPC/updatecorestatus'));
}
