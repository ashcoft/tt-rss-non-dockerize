<?php

use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../classes/ArticleImage.php';

#[Group('mocked')]
final class ArticleImageUnitTest extends TestCase {

        public function test_wordpress_slug_candidates_strips_post_id_suffix(): void {
                $this->assertSame(
                        ['collectibles-old-masters-prices', 'collectibles-old-masters-prices-2848030'],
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
                $this->assertSame(['report', 'report-123'],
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
