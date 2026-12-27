<?php

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * The parts of the favicon fetcher that decide what gets tried and what gets stored.
 *
 * The fetches themselves need a network and a database, so they are checked by
 * running a backfill against a live instance instead.
 */
final class RSSUtilsFaviconTest extends TestCase {

        public static function allowedMimeProvider(): array {
                return [
                        'png' => ['image/png', true],
                        'gif' => ['image/gif', true],
                        'jpeg' => ['image/jpeg', true],
                        'bmp' => ['image/bmp', true],
                        'ico, legacy name' => ['image/x-icon', true],
                        'ico, registered name' => ['image/vnd.microsoft.icon', true],
                        'webp' => ['image/webp', true],
                        // DiskCache::send() refuses these on purpose, so caching one would
                        // only produce a broken image in the tree.
                        'svg' => ['image/svg+xml', false],
                        'html error page' => ['text/html', false],
                        'plain text' => ['text/plain', false],
                        'empty' => ['', false],
                ];
        }

        #[DataProvider('allowedMimeProvider')]
        public function test_is_allowed_favicon_mime(string $mime_type, bool $expected): void {
                $this->assertSame($expected, RSSUtils::is_allowed_favicon_mime($mime_type));
        }

        public function test_fallback_is_appended_after_the_advertised_icons(): void {
                $urls = ['https://example.org/apple-touch-icon.png', 'https://example.org/icon.svg'];
                $result = RSSUtils::with_favicon_fallback($urls, 'https://example.org/favicon.ico');

                $this->assertSame([...$urls, 'https://example.org/favicon.ico'], $result);
        }

        public function test_fallback_is_not_added_twice(): void {
                $urls = ['https://example.org/favicon.ico', 'https://example.org/icon.png'];
                $result = RSSUtils::with_favicon_fallback($urls, 'https://example.org/favicon.ico');

                $this->assertSame($urls, $result);
        }

        public function test_no_fallback_leaves_the_list_alone(): void {
                $urls = ['https://example.org/icon.png'];

                $this->assertSame($urls, RSSUtils::with_favicon_fallback($urls, false));
        }

        public function test_fallback_to_an_empty_list(): void {
                $this->assertSame(
                        ['https://example.org/favicon.ico'],
                        RSSUtils::with_favicon_fallback([], 'https://example.org/favicon.ico')
                );
        }

        public function test_publisher_backed_by_item_source_comes_before_the_item_link(): void {
                $feed = <<<XML
                        <rss version="2.0"><channel><item>
                                <link>https://news.google.com/rss/articles/abc</link>
                                <source url="https://www.janes.com">Janes</source>
                        </item></channel></rss>
                        XML;

                $this->assertSame(
                        ['https://www.janes.com', 'https://news.google.com'],
                        RSSUtils::publisher_origins($feed)
                );
        }

        public function test_publisher_origins_are_deduplicated_in_document_order(): void {
                $feed = <<<XML
                        <rss version="2.0"><channel>
                                <item><source url="https://www.janes.com">Janes</source></item>
                                <item><source url="https://www.janes.com/">Janes</source></item>
                                <item><source url="https://shop.janes.com">Janes shop</source></item>
                        </channel></rss>
                        XML;

                $this->assertSame(
                        ['https://www.janes.com', 'https://shop.janes.com'],
                        RSSUtils::publisher_origins($feed)
                );
        }

        public function test_aggregator_hosts_are_skipped(): void {
                $feed = <<<XML
                        <rss version="2.0"><channel><item>
                                <link>https://news.google.com/rss/articles/abc</link>
                                <source url="https://www.janes.com">Janes</source>
                        </item></channel></rss>
                        XML;

                $this->assertSame(
                        ['https://www.janes.com'],
                        RSSUtils::publisher_origins($feed, ['NEWS.google.com'])
                );
        }

        public function test_atom_source_link_is_read(): void {
                $feed = <<<XML
                        <feed xmlns="http://www.w3.org/2005/Atom">
                                <entry>
                                        <link href="https://aggregator.example/articles/1"/>
                                        <source><link href="https://www.janes.com/feed" rel="self"/></source>
                                </entry>
                        </feed>
                        XML;

                $this->assertSame(
                        ['https://www.janes.com', 'https://aggregator.example'],
                        RSSUtils::publisher_origins($feed)
                );
        }

        public function test_item_links_are_the_last_resort(): void {
                $rss = <<<XML
                        <rss version="2.0"><channel><item><link>http://example.org:8080/article</link></item></channel></rss>
                        XML;

                $this->assertSame(['http://example.org:8080'], RSSUtils::publisher_origins($rss));

                $atom = <<<XML
                        <feed xmlns="http://www.w3.org/2005/Atom">
                                <entry><link href="https://example.org/article"/></entry>
                        </feed>
                        XML;

                $this->assertSame(['https://example.org'], RSSUtils::publisher_origins($atom));
        }

        public function test_unusable_urls_are_dropped(): void {
                $feed = <<<XML
                        <rss version="2.0"><channel><item>
                                <source url="ftp://example.org/files">files</source>
                                <source url="/relative/only">relative</source>
                                <source url="https://example.org">Example</source>
                        </item></channel></rss>
                        XML;

                $this->assertSame(['https://example.org'], RSSUtils::publisher_origins($feed));
        }

        public function test_a_document_that_is_not_xml_yields_nothing(): void {
                $this->assertSame([], RSSUtils::publisher_origins('not xml at all'));
                $this->assertSame([], RSSUtils::publisher_origins(''));
        }
}
