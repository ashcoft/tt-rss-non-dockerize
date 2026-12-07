/**
 * Live implementations of the legacy plugin globals.
 *
 * Plugin JS reads `App.escapeHtml()`, `Headlines.headlines[id]` and
 * `Notify`/`xhr.json`; the shell defines inert placeholders before those
 * scripts run, and this module points them at the running app. The Dojo and
 * Dijit globals (`require`, `dojo.*`, `dijit.Dialog`) are not provided.
 */
import legacyBackend from '../api/legacy';
import type { LegacyParams } from '../api/legacy';

/** The fields the legacy `Headlines.headlines[id]` rows exposed. */
export interface LegacyHeadlineRow {
  id: number;
  title: string;
  link: string;
  content_preview: string;
  image_preview: string;
}

interface Bridge {
  isCombined: () => boolean;
  selectArticle: (id: number) => void;
  notify: (text: string, type?: 'info' | 'error') => void;
  /** Open an article on its original site. */
  openArticle?: (id: number) => void;
  /** Collapse the expanded article in combined mode. */
  collapseArticle?: () => void;
  /** Id of the article currently expanded/selected. */
  getActive?: () => number | null;
  /** Ids checked for bulk actions. */
  getSelectedIds?: () => number[];
  /** Mark one article read (`read = true`) or unread. */
  toggleUnread?: (id: number, read: boolean) => void;
  /** Select a feed/category, used by App.Hash.set(). */
  selectFeed?: (feedId: number, isCat: boolean) => void;
  /** Current feed hash, used by App.Hash.get(). */
  getHash?: () => Record<string, string>;
  /** Open the article search dialog. */
  openSearch?: () => void;
}

type AnyRecord = Record<string, unknown>;

/**
 * The subset of `App.dialogOf(node)` plugin markup relied on. There is no
 * Dijit dialog any more; the handle talks to whichever Vue dialog hosts the
 * markup.
 */
export interface LegacyDialogHandle {
  /** Ask the hosting dialog to close. */
  hide: () => void;
  /** Enable or disable the field named by the checkbox's `data-control-for`. */
  toggleField: (checkbox: unknown) => void;
}

interface NodeLike {
  closest?: (selector: string) => NodeLike | null;
  querySelector?: (selector: string) => NodeLike | null;
  dispatchEvent?: (event: unknown) => boolean;
  getAttribute?: (name: string) => string | null;
  checked?: boolean;
  disabled?: boolean;
}

/** Event the Vue dialogs listen for to close themselves. */
export const PLUGIN_DIALOG_CLOSE_EVENT = 'plugin-dialog-close';

const DIALOG_SELECTOR = '[role="dialog"], .v-overlay__content, dialog';

let bridge: Bridge | null = null;
let initParams: AnyRecord = {};
const unreadByFeed = new Map<number, number>();

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function legacyApp(): AnyRecord {
  const scope = window as unknown as { App?: AnyRecord };
  scope.App = scope.App ?? {};
  return scope.App;
}

function legacyNamespace(name: 'Headlines' | 'Feeds' | 'Article' | 'Notify' | 'xhr'): AnyRecord {
  const scope = window as unknown as Record<string, AnyRecord | undefined>;
  scope[name] = scope[name] ?? {};
  return scope[name] as AnyRecord;
}

/**
 * Stand-in for the legacy `App.dialogOf(node)`.
 *
 * Plugin markup calls it from inline handlers (`App.dialogOf(this).hide()`) and
 * plugin JS calls it directly. The handle asks the enclosing Vue dialog to
 * close through a bubbling event, and toggles the field a batch checkbox
 * controls.
 */
export function dialogOf(node: unknown): LegacyDialogHandle {
  const element = (node ?? null) as NodeLike | null;
  const dialog = element?.closest?.(DIALOG_SELECTOR) ?? null;

  return {
    hide: () => {
      const source = element ?? dialog;
      source?.dispatchEvent?.(new CustomEvent(PLUGIN_DIALOG_CLOSE_EVENT, { bubbles: true }));
    },
    toggleField: (checkbox: unknown) => {
      const box = (checkbox ?? null) as NodeLike | null;
      const name = box?.getAttribute?.('data-control-for');
      if (!box || !name) return;

      const scope = dialog ?? null;
      const field = scope?.querySelector?.(`[name="${name}"]`) ?? null;
      if (field) field.disabled = !box.checked;
    },
  };
}

/** Point the placeholders at the running app. Safe to call more than once. */
export function installLegacyPluginBridge(next: Bridge): void {
  bridge = next;

  const app = legacyApp();
  app.hotkey_actions = app.hotkey_actions ?? {};
  app.global_unread = app.global_unread ?? 0;
  app.global_fresh = app.global_fresh ?? 0;
  app.escapeHtml = (text: unknown) =>
    String(text ?? '').replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
  app.isCombinedMode = () => bridge?.isCombined() ?? false;
  app.getInitParam = (name: string) => initParams[name];
  app.getPhArgs = (plugin: string, method: string, params: AnyRecord = {}) => ({
    op: 'PluginHandler',
    plugin,
    method,
    ...params,
  });
  app.updateTitle = (title?: string) => {
    if (typeof title === 'string' && title !== '') document.title = title;
  };
  app.dialogOf = dialogOf;
  app.Hash = {
    set: (hash: Record<string, string | number>) => {
      const feedId = Number(hash.f);
      if (Number.isFinite(feedId)) bridge?.selectFeed?.(feedId, String(hash.c) === '1');
    },
    get: () => bridge?.getHash?.() ?? {},
  };

  const headlines = legacyNamespace('Headlines');
  headlines.headlines = headlines.headlines ?? {};
  const defaultClick = (_event: Event, id: number) => {
    bridge?.selectArticle(Number(id));
    return false;
  };
  // HeadlinesList only delegates to a plugin override; this marker keeps the
  // built-in behaviour from being mistaken for one.
  (defaultClick as unknown as { __vueDefault: boolean }).__vueDefault = true;
  const currentClick = headlines.click as ({ __vueStub?: boolean } | undefined);
  if (typeof headlines.click !== 'function' || currentClick?.__vueStub === true) {
    headlines.click = defaultClick;
  }
  headlines.getSelected = () => bridge?.getSelectedIds?.() ?? [];
  headlines.toggleUnread = (id: number, mode: number) => {
    bridge?.toggleUnread?.(Number(id), mode === 0);
  };
  headlines.default_move_on_expand = headlines.default_move_on_expand ?? true;

  const feeds = legacyNamespace('Feeds');
  feeds.getUnread = (id: number) => unreadByFeed.get(Number(id)) ?? 0;
  feeds.search = () => bridge?.openSearch?.();
  feeds.open = (params: { feed?: number; is_cat?: boolean }) => {
    if (typeof params.feed === 'number') bridge?.selectFeed?.(params.feed, params.is_cat === true);
  };

  const article = legacyNamespace('Article');
  article.cdmMoveToId = () => {};
  article.getActive = () => bridge?.getActive?.() ?? null;
  article.setActive = (id: number) => bridge?.selectArticle(Number(id));
  article.cdmUnsetActive = () => bridge?.collapseArticle?.();
  article.openInNewWindow = (id: number) => bridge?.openArticle?.(Number(id));
  article.view = (id: number) => bridge?.selectArticle(Number(id));
  article.close = () => bridge?.collapseArticle?.();

  Object.assign(legacyNamespace('Notify'), {
    progress: (text: string) => bridge?.notify(text),
    close: () => {},
    error: (text: string) => bridge?.notify(text, 'error'),
    warning: (text: string) => bridge?.notify(text, 'error'),
    info: (text: string) => bridge?.notify(text),
  });

  Object.assign(legacyNamespace('xhr'), {
    json: (url: string, params: AnyRecord, callback: (data: unknown) => void) => {
      const op = typeof params.op === 'string' ? params.op : 'PluginHandler';
      const method =
        typeof params.plugin_method === 'string'
          ? params.plugin_method
          : typeof params.method === 'string'
            ? params.method
            : 'index';
      const rest: AnyRecord = { ...params };
      delete rest.op;
      delete rest.method;
      delete rest.plugin_method;

      void legacyBackend
        .call(op, method, rest as LegacyParams)
        .then((response) => callback(response.body ?? {}))
        .catch((err: unknown) => bridge?.notify(String(err), 'error'));
    },
  });
}

/** Keep `App.getInitParam()` in step with RPC/sanityCheck. */
export function syncLegacyInitParams(params: AnyRecord): void {
  initParams = params;
}

/** Keep `App.global_unread` and `Feeds.getUnread()` in step with the counters. */
export function syncLegacyCounters(
  unread: Record<number, number>,
  globalUnread: number,
  special: Record<number, number> = {}
): void {
  unreadByFeed.clear();
  for (const [id, value] of Object.entries({ ...unread, ...special })) {
    unreadByFeed.set(Number(id), Number(value));
  }
  legacyApp().global_unread = globalUnread;
}

/** Keep `Headlines.headlines` in step with the loaded rows (card-view plugins). */
export function syncLegacyHeadlines(rows: LegacyHeadlineRow[]): void {
  const headlines = legacyNamespace('Headlines');
  const map: Record<string, unknown> = {};
  const byId = new Map<string, unknown>();

  for (const row of rows) {
    const entry = {
      id: row.id,
      title: row.title,
      link: row.link,
      content_preview: row.content_preview,
      flavor: { image: row.image_preview },
    };
    map[String(row.id)] = entry;
    byId.set(String(row.id), entry);
  }
  headlines.headlines = map;
  headlines.byId = byId;
}
