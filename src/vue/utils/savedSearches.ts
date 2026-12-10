/**
 * Saved searches, modelled on NewsBlur's saved searches: a recurring query is
 * given a name and a scope (a feed, a category or all articles) and appears in
 * the feed tree like a virtual feed. Persisted in localStorage because the
 * backend has no saved-search endpoint.
 */
export interface SavedSearch {
  id: string;
  name: string;
  query: string;
  /** Stemming language sent with the search, when one was chosen. */
  language?: string;
  /** Feed or category the search runs against; null means all articles. */
  feedId: number | string | null;
  isCat: boolean;
}

export interface SavedSearchInput {
  name?: string;
  query: string;
  language?: string;
  feedId?: number | string | null;
  isCat?: boolean;
  /** Injected by tests; production entries get a generated id. */
  id?: string;
}

export const SAVED_SEARCHES_STORAGE_KEY = 'ttrss.savedSearches';

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem'>;

let fallbackId = 0;

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    // Accessing localStorage throws in some privacy modes.
    return null;
  }
}

/** Trimmed string, or undefined for empty/non-string values. */
function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;

  const trimmed = value.trim();
  return trimmed || undefined;
}

function feedIdFrom(value: unknown): number | string | null {
  return typeof value === 'number' || typeof value === 'string' ? value : null;
}

export function makeSavedSearchId(): string {
  const cryptoObject = (globalThis as { crypto?: Crypto }).crypto;
  if (typeof cryptoObject?.randomUUID === 'function') {
    return cryptoObject.randomUUID();
  }

  // Old browsers without crypto.randomUUID only need a unique, non-secret id.
  fallbackId += 1;
  return `search-${Date.now()}-${fallbackId}`;
}

function normalizeSavedSearch(item: unknown): SavedSearch | null {
  if (typeof item !== 'object' || item === null) return null;

  const record = item as Record<string, unknown>;
  const query = text(record.query);
  if (!query) return null;

  const language = text(record.language);

  return {
    id: text(record.id) ?? makeSavedSearchId(),
    name: text(record.name) ?? query,
    query,
    ...(language ? { language } : {}),
    feedId: feedIdFrom(record.feedId),
    isCat: record.isCat === true,
  };
}

/** Drop malformed entries and duplicate ids from parsed storage. */
export function normalizeSavedSearches(raw: unknown): SavedSearch[] {
  if (!Array.isArray(raw)) return [];

  const seen = new Set<string>();
  const result: SavedSearch[] = [];

  for (const item of raw) {
    const search = normalizeSavedSearch(item);
    if (!search || seen.has(search.id)) continue;

    seen.add(search.id);
    result.push(search);
  }

  return result;
}

/**
 * Add a search, or update the name/language when the same query and scope are
 * already saved. New entries go first so the latest search is easy to find.
 */
export function addSavedSearch(list: SavedSearch[], input: SavedSearchInput): SavedSearch[] {
  const query = input.query.trim();
  if (!query) return list;

  const name = (input.name ?? '').trim() || query;
  const feedId = input.feedId ?? null;
  const isCat = input.isCat === true;
  const language = input.language?.trim() || undefined;

  const existing = list.findIndex(
    item => item.query === query && item.feedId === feedId && item.isCat === isCat
  );

  if (existing >= 0) {
    return list.map((item, index) =>
      index === existing ? { ...item, name, language } : item
    );
  }

  return [
    {
      id: input.id?.trim() || makeSavedSearchId(),
      name,
      query,
      ...(language ? { language } : {}),
      feedId,
      isCat,
    },
    ...list,
  ];
}

export function removeSavedSearch(list: SavedSearch[], id: string): SavedSearch[] {
  return list.filter(item => item.id !== id);
}

export function readSavedSearches(storage: ReadStorage | null = browserStorage()): SavedSearch[] {
  if (!storage) return [];

  try {
    return normalizeSavedSearches(JSON.parse(storage.getItem(SAVED_SEARCHES_STORAGE_KEY) ?? '[]'));
  } catch {
    return [];
  }
}

export function writeSavedSearches(list: SavedSearch[], storage: WriteStorage | null = browserStorage()): void {
  if (!storage) return;

  try {
    storage.setItem(SAVED_SEARCHES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // A full or read-only storage should not break the search itself.
  }
}
