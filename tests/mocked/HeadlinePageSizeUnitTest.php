<?php

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\TestCase;

// Feeds extends Handler_Protected; the mocked bootstrap does not load the handler
// stack, and clamp_headline_page_size() never touches $this or the database.
if (class_exists('Handler_Protected') === false) {
        abstract class Handler_Protected {
                protected $pdo;
        }
}

require_once __DIR__ . '/../../classes/Feeds.php';

/**
 * Feeds::clamp_headline_page_size() bounds the _DEFAULT_VIEW_LIMIT preference.
 *
 * The client mirrors these numbers in utils/headlinePageSize.ts, so the bounds and
 * the fallback have to stay put: the two sides compare the same page size to decide
 * whether another page exists.
 */
#[Group('mocked')]
final class HeadlinePageSizeUnitTest extends TestCase {

        public static function clampProvider(): array {
                return [
                        'unset falls back to the default' => [0, 30],
                        'negative falls back to the default' => [-5, 30],
                        'below the floor is raised' => [5, 10],
                        'the floor itself is kept' => [10, 10],
                        'a normal value passes through' => [50, 50],
                        'the ceiling itself is kept' => [200, 200],
                        'above the ceiling is lowered' => [5000, 200],
                ];
        }

        #[DataProvider('clampProvider')]
        public function test_clamp_headline_page_size(int $requested, int $expected): void {
                $this->assertSame($expected, Feeds::clamp_headline_page_size($requested));
        }

        public function test_default_is_inside_the_bounds(): void {
                $this->assertGreaterThanOrEqual(Feeds::HEADLINE_PAGE_SIZE_MIN, Feeds::HEADLINE_PAGE_SIZE_DEFAULT);
                $this->assertLessThanOrEqual(Feeds::HEADLINE_PAGE_SIZE_MAX, Feeds::HEADLINE_PAGE_SIZE_DEFAULT);
        }
}
