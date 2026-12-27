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
}
