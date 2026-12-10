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

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    // Accessing localStorage throws in some privacy modes.
    return null;
  }
}

export function makeSavedSearchId(): string {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID();
  }
  return `search-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Drop malformed entries and duplicate ids from parsed storage. */
export function normalizeSavedSearches(raw: unknown): SavedSearch[] {
  if (!Array.isArray(raw)) return [];

  const seen = new Set<string>();
  const result: SavedSearch[] = [];

  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;

    const record = item as Record<string, unknown>;
    const query = typeof record.query === 'string' ? record.query.trim() : '';
    if (!query) continue;

    const id = typeof record.id === 'string' && record.id.trim() ? record.id.trim() : makeSavedSearchId();
    if (seen.has(id)) continue;
    seen.add(id);

    const name = typeof record.name === 'string' && record.name.trim() ? record.name.trim() : query;
    const language = typeof record.language === 'string' && record.language.trim()
      ? record.language.trim()
      : undefined;
    const rawFeedId = record.feedId;
    const feedId =
      typeof rawFeedId === 'number' || typeof rawFeedId === 'string' ? rawFeedId : null;

    result.push({
      id,
      name,
      query,
      ...(language ? { language } : {}),
      feedId,
      isCat: record.isCat === true,
    });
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
    const updated = [...list];
    updated[existing] = { ...updated[existing], name, language };
    return updated;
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
