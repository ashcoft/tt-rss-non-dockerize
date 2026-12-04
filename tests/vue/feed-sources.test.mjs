/**
 * Regression test: the "Browse new feed" source builders.
 *
 * Each builder turns a short input into a feed URL the ordinary Feeds/add path
 * can subscribe to, so a wrong pattern silently subscribes to a 404 instead of
 * failing loudly. These cases pin the accepted forms.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

function loadModule(relativePath) {
  const source = readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function('require', 'exports', outputText)(() => {
    throw new Error('feedSources must not import anything');
  }, exports);
  return exports;
}

const {
  FEED_SOURCES,
  buildFeedUrl,
  youtubeFeedUrl,
  githubReleasesFeedUrl,
  googleNewsFeedUrl,
  mastodonFeedUrl,
  hackerNewsFeedUrl,
  rsshubFeedUrl,
} = loadModule('../../src/vue/utils/feedSources.ts');

const CHANNEL = 'UCBJycsmduvYEL83R_U4JriQ';

test('every source has a label and placeholder', () => {
  assert.equal(FEED_SOURCES.length, 8);
  for (const source of FEED_SOURCES) {
    assert.ok(source.title, `${source.id} needs a title`);
    assert.ok(source.label, `${source.id} needs a label`);
    assert.ok(source.placeholder, `${source.id} needs a placeholder`);
  }
});

test('YouTube accepts a bare channel id or a channel URL', () => {
  const expected = `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL}`;
  assert.equal(youtubeFeedUrl(CHANNEL), expected);
  assert.equal(youtubeFeedUrl(`https://www.youtube.com/channel/${CHANNEL}`), expected);
  assert.equal(youtubeFeedUrl(`https://www.youtube.com/channel/${CHANNEL}/videos`), expected);
});

test('YouTube rejects handles and other URLs', () => {
  // @handles need a lookup; inventing a URL here would subscribe to a 404.
  assert.equal(youtubeFeedUrl('@somechannel'), null);
  assert.equal(youtubeFeedUrl('https://example.com'), null);
  assert.equal(youtubeFeedUrl(''), null);
});

test('GitHub builds a releases feed from owner/repo or a repository URL', () => {
  assert.equal(githubReleasesFeedUrl('rust-lang/rust'), 'https://github.com/rust-lang/rust/releases.atom');
  assert.equal(
    githubReleasesFeedUrl('https://github.com/rust-lang/rust/'),
    'https://github.com/rust-lang/rust/releases.atom'
  );
  assert.equal(githubReleasesFeedUrl('rust-lang'), null);
  assert.equal(githubReleasesFeedUrl('a/b/c'), null);
});

test('Google News encodes the query', () => {
  assert.equal(
    googleNewsFeedUrl('self hosting'),
    'https://news.google.com/rss/search?q=self%20hosting&hl=en-US&gl=US&ceid=US:en'
  );
  assert.equal(googleNewsFeedUrl('   '), null);
});

test('Mastodon accepts the handle, instance/user and profile URL forms', () => {
  const expected = 'https://mastodon.social/@Mastodon.rss';
  assert.equal(mastodonFeedUrl('@Mastodon@mastodon.social'), expected);
  assert.equal(mastodonFeedUrl('Mastodon@mastodon.social'), expected);
  assert.equal(mastodonFeedUrl('mastodon.social/@Mastodon'), expected);
  assert.equal(mastodonFeedUrl('https://mastodon.social/@Mastodon'), expected);
  assert.equal(mastodonFeedUrl('nonsense'), null);
});

test('Hacker News defaults to the front page and rejects unknown feeds', () => {
  assert.equal(hackerNewsFeedUrl(''), 'https://hnrss.org/frontpage');
  assert.equal(hackerNewsFeedUrl('newest'), 'https://hnrss.org/newest');
  assert.equal(hackerNewsFeedUrl('123456'), 'https://hnrss.org/item?id=123456');
  assert.equal(hackerNewsFeedUrl('not-a-feed'), null);
});

test('RSSHub joins the route to the configured instance', () => {
  assert.equal(
    rsshubFeedUrl('/twitter/user/nasa', 'https://rsshub.example.com'),
    'https://rsshub.example.com/twitter/user/nasa'
  );
  assert.equal(
    rsshubFeedUrl('twitter/user/nasa', 'https://rsshub.example.com/'),
    'https://rsshub.example.com/twitter/user/nasa'
  );
  // A full URL is taken as-is, so a route copied from a browser still works.
  assert.equal(
    rsshubFeedUrl('https://other.example/rsshub/route', ''),
    'https://other.example/rsshub/route'
  );
  assert.equal(rsshubFeedUrl('/route', ''), null);
  assert.equal(rsshubFeedUrl('/route', 'rsshub.example.com'), null);
  assert.equal(rsshubFeedUrl('', 'https://rsshub.example.com'), null);
});

test('buildFeedUrl dispatches and passes plain URLs through', () => {
  assert.equal(buildFeedUrl('url', ' https://example.com/feed.xml '), 'https://example.com/feed.xml');
  assert.equal(buildFeedUrl('url', ''), null);
  assert.equal(buildFeedUrl('github', 'rust-lang/rust'), 'https://github.com/rust-lang/rust/releases.atom');
  assert.equal(
    buildFeedUrl('rsshub', '/route', 'https://rsshub.example.com'),
    'https://rsshub.example.com/route'
  );
});
