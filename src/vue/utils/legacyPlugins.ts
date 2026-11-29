/**
 * Live implementations of the legacy plugin globals.
 *
 * Plugins written for the Dojo client call `App.escapeHtml()`, read
 * `Headlines.headlines[id]`, use `Notify`/`xhr.json`, and build `dijit`
 * dialogs. The shell defines inert placeholders before the plugin scripts run;
 * this module points them at the running app so those plugins work again.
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
}

type AnyRecord = Record<string, unknown>;

/**
 * The subset of `App.dialogOf(node)` plugin markup relied on. The Dojo client
 * returned the enclosing `dijit.Dialog`; here the handle talks to whichever Vue
 * dialog hosts the markup.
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
 * Stand-in for the Dojo `App.dialogOf(node)`.
 *
 * Plugin markup calls it from inline handlers (`App.dialogOf(this).hide()`) and
 * plugin JS calls it directly. There is no Dijit dialog any more, so the handle
 * asks the enclosing Vue dialog to close through a bubbling event, and toggles
 * the field a batch checkbox controls.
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
  app.updateTitle = () => {};
  app.dialogOf = dialogOf;

  const headlines = legacyNamespace('Headlines');
  headlines.headlines = headlines.headlines ?? {};
  headlines.click = (_event: Event, id: number) => {
    bridge?.selectArticle(Number(id));
    return false;
  };

  const feeds = legacyNamespace('Feeds');
  feeds.getUnread = (id: number) => unreadByFeed.get(Number(id)) ?? 0;

  const article = legacyNamespace('Article');
  article.cdmMoveToId = () => {};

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
      const method = typeof params.method === 'string' ? params.method : 'index';
      const rest: AnyRecord = { ...params };
      delete rest.op;
      delete rest.method;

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
export function syncLegacyCounters(unread: Record<number, number>, globalUnread: number): void {
  unreadByFeed.clear();
  for (const [id, value] of Object.entries(unread)) {
    unreadByFeed.set(Number(id), Number(value));
  }
  legacyApp().global_unread = globalUnread;
}

/** Keep `Headlines.headlines` in step with the loaded rows (card-view plugins). */
export function syncLegacyHeadlines(rows: LegacyHeadlineRow[]): void {
  const headlines = legacyNamespace('Headlines');
  const map: Record<string, unknown> = {};

  for (const row of rows) {
    map[String(row.id)] = {
      id: row.id,
      title: row.title,
      link: row.link,
      content_preview: row.content_preview,
      flavor: { image: row.image_preview },
    };
  }
  headlines.headlines = map;
}
