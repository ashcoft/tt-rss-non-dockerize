/**
 * Feed URL builders for the "Browse new feed" dialog.
 *
 * Each builder is pure: it turns one short input into the URL the ordinary
 * Feeds/add path subscribes to, so adding a source needs no backend change and
 * no third-party API. Podcast search is the exception — it queries the Apple
 * Podcasts catalogue — and lives in the dialog.
 *
 * Every pattern here was checked against the live service: YouTube, GitHub,
 * Mastodon, Hacker News and Google News return feeds directly. Reddit and arXiv
 * reject non-browser clients, so they are deliberately absent.
 */

export type FeedSourceId =
  | 'url'
  | 'youtube'
  | 'podcast'
  | 'googlenews'
  | 'github'
  | 'mastodon'
  | 'hn'
  | 'rsshub';

export interface FeedSource {
  id: FeedSourceId;
  title: string;
  /** Field label for this source's input. */
  label: string;
  placeholder: string;
  hint?: string;
}

export const FEED_SOURCES: readonly FeedSource[] = [
  {
    id: 'url',
    title: 'Any site or feed URL',
    label: 'Feed or site URL',
    placeholder: 'https://example.com/',
    hint: 'The feed is discovered from the page when the URL is not one itself.',
  },
  {
    id: 'youtube',
    title: 'YouTube channel',
    label: 'Channel URL or ID',
    placeholder: 'https://www.youtube.com/channel/UC…',
    hint: 'Channel page → Share → Copy channel ID.',
  },
  {
    id: 'podcast',
    title: 'Podcast',
    label: 'Search podcasts',
    placeholder: 'search terms',
    hint: 'Searches the Apple Podcasts catalogue.',
  },
  {
    id: 'googlenews',
    title: 'Google News',
    label: 'Search query',
    placeholder: 'self-hosting',
    hint: 'Builds a news feed for the query.',
  },
  {
    id: 'github',
    title: 'GitHub releases',
    label: 'Repository',
    placeholder: 'owner/repo',
    hint: 'New releases of the repository.',
  },
  {
    id: 'mastodon',
    title: 'Mastodon account',
    label: 'Account',
    placeholder: '@user@instance.social',
    hint: 'The account’s public posts.',
  },
  {
    id: 'hn',
    title: 'Hacker News',
    label: 'Feed',
    placeholder: 'frontpage',
    hint: 'frontpage, newest, ask, show, best, jobs, or an item id.',
  },
  {
    id: 'rsshub',
    title: 'RSSHub route',
    label: 'Route',
    placeholder: '/twitter/user/…',
    hint: 'Needs your own RSSHub instance: the public one now rate-limits most routes.',
  },
];

/** A YouTube channel id is `UC` followed by at least 20 url-safe characters. */
const YOUTUBE_CHANNEL_ID = /^UC[0-9A-Za-z_-]{20,}$/;
/** The same id inside a channel URL, which may carry a trailing tab path. */
const YOUTUBE_CHANNEL_IN_URL = /youtube\.com\/channel\/(UC[0-9A-Za-z_-]{20,})/;

const trimSlashes = (value: string): string => value.replace(/\/+$/, '');

export function youtubeFeedUrl(input: string): string | null {
  const value = input.trim();
  const direct = value.match(YOUTUBE_CHANNEL_ID);

  if (direct) {
    return `https://www.youtube.com/feeds/videos.xml?channel_id=${direct[0]}`;
  }

  const inUrl = value.match(YOUTUBE_CHANNEL_IN_URL);

  return inUrl ? `https://www.youtube.com/feeds/videos.xml?channel_id=${inUrl[1]}` : null;
}

export function githubReleasesFeedUrl(input: string): string | null {
  const value = trimSlashes(input.trim().replace(/^https?:\/\/github\.com\//i, ''));
  const match = value.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);

  return match ? `https://github.com/${match[1]}/${match[2]}/releases.atom` : null;
}

export function googleNewsFeedUrl(input: string): string | null {
  const query = input.trim();

  return query
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`
    : null;
}

export function mastodonFeedUrl(input: string): string | null {
  const value = input.trim();

  // https://instance.social/@user
  const full = value.match(/^https?:\/\/([^/\s]+)\/@([^/\s]+)\/?$/);
  if (full) {
    return `https://${full[1]}/@${full[2]}.rss`;
  }

  // instance.social/@user
  const short = value.match(/^([^/\s]+\.[^/\s]+)\/@([^/\s]+)$/);
  if (short) {
    return `https://${short[1]}/@${short[2]}.rss`;
  }

  // @user@instance.social (the form Mastodon itself shows)
  const handle = value.replace(/^@/, '').match(/^([^@\s]+)@([^@\s]+\.[^@\s]+)$/);

  return handle ? `https://${handle[2]}/@${handle[1]}.rss` : null;
}

const HACKER_NEWS_FEEDS = new Set(['frontpage', 'newest', 'ask', 'show', 'best', 'jobs']);

export function hackerNewsFeedUrl(input: string): string | null {
  const value = input.trim().toLowerCase();

  if (value === '') {
    return 'https://hnrss.org/frontpage';
  }

  if (/^\d+$/.test(value)) {
    return `https://hnrss.org/item?id=${value}`;
  }

  return HACKER_NEWS_FEEDS.has(value) ? `https://hnrss.org/${value}` : null;
}

/**
 * RSSHub routes are paths, so they are only meaningful with an instance. A full
 * URL is taken as-is, which covers pasting a route from a browser.
 */
export function rsshubFeedUrl(route: string, instance: string): string | null {
  const value = route.trim();

  if (!value) {
    return null;
  }

  if (/^https?:\/\//i.test(value)) {
    return value;
  }

  const base = trimSlashes(instance.trim());

  if (!/^https?:\/\/[^/\s]+$/.test(base)) {
    return null;
  }

  return `${base}/${value.replace(/^\/+/, '')}`;
}

/** Build the URL for a source, or null when the input does not fit it. */
export function buildFeedUrl(
  source: FeedSourceId,
  input: string,
  rsshubInstance = ''
): string | null {
  switch (source) {
    case 'youtube':
      return youtubeFeedUrl(input);
    case 'github':
      return githubReleasesFeedUrl(input);
    case 'googlenews':
      return googleNewsFeedUrl(input);
    case 'mastodon':
      return mastodonFeedUrl(input);
    case 'hn':
      return hackerNewsFeedUrl(input);
    case 'rsshub':
      return rsshubFeedUrl(input, rsshubInstance);
    case 'url':
    case 'podcast':
    default:
      return input.trim() || null;
  }
}
