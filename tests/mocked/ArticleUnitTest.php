<?php

use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../classes/ArticleImage.php';
require_once __DIR__ . '/../../classes/Article.php';

#[Group('mocked')]
final class ArticleUnitTest extends TestCase {

        public function test_wordpress_bases_tries_root_then_longest_prefix(): void {
                $this->assertSame(
                        ['https://example.com', 'https://example.com/sites/news', 'https://example.com/sites'],
                        Article::wordpressBases('https', 'example.com', '/sites/news/post'));
        }

        public function test_wordpress_bases_root_only_for_flat_permalink(): void {
                $this->assertSame(
                        ['https://example.com'],
                        Article::wordpressBases('https', 'example.com', '/post'));
        }

        public function test_wordpress_bases_keeps_port_and_date_paths(): void {
                $this->assertSame(
                        ['https://example.com:8443', 'https://example.com:8443/2026/12', 'https://example.com:8443/2026'],
                        Article::wordpressBases('https', 'example.com:8443', '/2026/12/post'));
        }
}
