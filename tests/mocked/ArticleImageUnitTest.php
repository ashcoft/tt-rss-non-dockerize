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

        public function test_extract_from_wordpress_json_returns_empty_without_image(): void {
                $json = json_encode([['content' => ['rendered' => '<p>Text only</p>']]]);

                $this->assertSame('', ArticleImage::extractFromWordpressJson((string)$json,
                        'https://news.artnet.com/market/post'));
                $this->assertSame('', ArticleImage::extractFromWordpressJson('not json', 'https://example.com/'));
        }
}
