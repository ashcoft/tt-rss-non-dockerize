<?php

use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../classes/ArticleImage.php';

#[Group('mocked')]
final class ArticleImageUnitTest extends TestCase {

        public function test_wordpress_slug_candidates_strips_post_id_suffix(): void {
                $this->assertSame(
                        ['collectibles-old-masters-prices-2848030', 'collectibles-old-masters-prices'],
                        ArticleImage::wordpressSlugCandidates(
                                'https://news.artnet.com/market/collectibles-old-masters-prices-2848030'));
        }

        public function test_wordpress_slug_candidates_keeps_plain_slug(): void {
                $this->assertSame(
                        ['hello-world'],
                        ArticleImage::wordpressSlugCandidates('https://example.com/2026/12/hello-world/'));
        }

        public function test_wordpress_slug_candidates_strips_html_suffix(): void {
                $this->assertSame(['hello-world'],
                        ArticleImage::wordpressSlugCandidates('https://example.com/2026/12/hello-world.html'));
                $this->assertSame(['report-123', 'report'],
                        ArticleImage::wordpressSlugCandidates('https://example.com/report-123.html'));
        }

        public function test_wordpress_slug_candidates_ignores_root_url(): void {
                $this->assertSame([], ArticleImage::wordpressSlugCandidates('https://example.com/'));
        }

        public function test_extract_from_wordpress_json_uses_content_image(): void {
                $json = json_encode([[
                        'content' => ['rendered' => '<p>Text</p><img src="/a.jpg">'],
                        'jetpack_featured_media_url' => '',
                ]]);

                $this->assertSame(
                        'https://news.artnet.com/a.jpg',
                        ArticleImage::extractFromWordpressJson((string)$json,
                                'https://news.artnet.com/market/post'));
        }

        public function test_extract_from_wordpress_json_falls_back_to_featured_media(): void {
                $json = json_encode([[
                        'content' => ['rendered' => '<p>Text only</p>'],
                        'jetpack_featured_media_url' => 'https://example.com/f.jpg',
                ]]);

                $this->assertSame(
                        'https://example.com/f.jpg',
                        ArticleImage::extractFromWordpressJson((string)$json,
                                'https://news.artnet.com/market/post'));
        }

        public function test_og_image_is_found_past_the_old_parse_limit(): void {
                // Google News ships ~590 KB of inline script before its metadata.
                $html = '<html><head><script>' . str_repeat('var a=1;', 80000) . '</script>'
                        . '<meta property="og:image" content="https://example.com/photo.jpg">'
                        . '</head><body>Text</body></html>';

                $this->assertGreaterThan(512 * 1024, strlen($html));
                $this->assertSame('https://example.com/photo.jpg',
                        ArticleImage::extract($html, 'https://news.example.com/a'));
        }

        public function test_content_image_is_used_when_there_is_no_metadata(): void {
                $html = '<html><head><title>t</title></head><body><img src="/pic.jpg"></body></html>';

                $this->assertSame('https://example.com/pic.jpg',
                        ArticleImage::extract($html, 'https://example.com/post/1'));
        }

        public function test_content_image_past_the_scan_window_is_ignored(): void {
                $html = '<html><head></head><body>' . str_repeat('<p>filler</p>', 60000)
                        . '<img src="https://example.com/late.jpg"></body></html>';

                $this->assertGreaterThan(512 * 1024, strlen($html));
                $this->assertSame('', ArticleImage::extract($html, 'https://example.com/post/1'));
        }

        public function test_google_news_item_links_are_recognised(): void {
                $this->assertTrue(ArticleImage::isGoogleNewsArticleUrl(
                        'https://news.google.com/rss/articles/CBMiogFBVV95cUxNZw?oc=5'));
                $this->assertFalse(ArticleImage::isGoogleNewsArticleUrl('https://www.defense.gov/story/1'));
                $this->assertFalse(ArticleImage::isGoogleNewsArticleUrl('https://news.google.com/rss/search?q=x'));
        }

        public function test_google_news_article_id_is_extracted(): void {
                $this->assertSame('CBMiogFBVV95cUxNZw',
                        ArticleImage::googleNewsArticleId('https://news.google.com/rss/articles/CBMiogFBVV95cUxNZw?oc=5&hl=en-US'));
                $this->assertSame('', ArticleImage::googleNewsArticleId('https://www.defense.gov/story/1'));
        }

        public function test_same_url_ignores_trailing_slash_and_host_case(): void {
                $this->assertTrue(ArticleImage::sameUrl('https://Example.com/a/', 'http://example.com/a'));
                $this->assertFalse(ArticleImage::sameUrl('https://example.com/a', 'https://example.com/b'));
                $this->assertFalse(ArticleImage::sameUrl('not a url', 'https://example.com/a'));
        }

        public function test_extract_from_wordpress_json_rejects_another_post(): void {
                $json = json_encode([[
                        'link' => 'https://example.com/some-other-post',
                        'content' => ['rendered' => '<img src="/wrong.jpg">'],
                ]]);

                $this->assertSame('', ArticleImage::extractFromWordpressJson((string)$json,
                        'https://example.com/post', 'https://example.com/post'));
        }

        public function test_extract_from_wordpress_json_accepts_the_matching_post(): void {
                $json = json_encode([[
                        'link' => 'https://example.com/post/',
                        'content' => ['rendered' => '<img src="/right.jpg">'],
                ]]);

                $this->assertSame('https://example.com/right.jpg',
                        ArticleImage::extractFromWordpressJson((string)$json,
                                'https://example.com/post', 'https://example.com/post'));
        }

        public function test_extract_from_wordpress_json_returns_empty_without_image(): void {
                $json = json_encode([['content' => ['rendered' => '<p>Text only</p>']]]);

                $this->assertSame('', ArticleImage::extractFromWordpressJson((string)$json,
                        'https://news.artnet.com/market/post'));
                $this->assertSame('', ArticleImage::extractFromWordpressJson('not json', 'https://example.com/'));
        }
}
