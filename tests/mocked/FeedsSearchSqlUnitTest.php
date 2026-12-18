<?php

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\TestCase;

// Feeds extends Handler_Protected; the mocked bootstrap does not load the
// handler stack, and _search_to_sql() never touches $this, so a bare parent is
// enough to load the class without a database.
if (class_exists('Handler_Protected') === false) {
        abstract class Handler_Protected {
                protected $pdo;
        }
}

require_once __DIR__ . '/../../classes/Feeds.php';

/**
 * Feeds::_search_to_sql() builds a WHERE fragment plus the values that belong in
 * it. After the search parameterization it is free of PDO calls, so the keyword
 * handling can be checked without a database: every user value has to come back
 * as a bound parameter, and never inside the SQL string.
 */
#[Group('mocked')]
final class FeedsSearchSqlUnitTest extends TestCase {

        /** @return array{0: string, 1: array<int, string>, 2: array<int, mixed>} */
        private static function searchToSql(string $search, string $language = 'simple'): array {
                $method = new ReflectionMethod(Feeds::class, '_search_to_sql');
                $method->setAccessible(true);

                /** @var array{0: string, 1: array<int, string>, 2: array<int, mixed>} $result */
                $result = $method->invoke(null, $search, $language, 1, null);

                return $result;
        }

        /**
         * Every '?' in the fragment needs exactly one parameter, in the same order.
         *
         * @param array<int, mixed> $params
         */
        private function assertPlaceholdersMatch(string $sql, array $params): void {
                $this->assertSame(
                        substr_count($sql, '?'),
                        count($params),
                        "placeholder/parameter mismatch in: $sql"
                );
        }

        public function test_plain_term_becomes_a_tsquery_parameter(): void {
                [$sql, $words, $params] = self::searchToSql('postgresql');

                $this->assertStringContainsString('to_tsquery(CAST(? AS regconfig), ?)', $sql);
                $this->assertSame(['simple', 'postgresql'], $params);
                $this->assertSame(['postgresql'], $words);
                $this->assertPlaceholdersMatch($sql, $params);
        }

        public function test_title_keyword_binds_a_like_pattern(): void {
                // A value with spaces has to be quoted, otherwise it is split into
                // separate keywords (see _search_to_sql's parsing notes).
                [$sql, , $params] = self::searchToSql('title:"hello world"');

                $this->assertStringContainsString('LOWER(ttrss_entries.title) LIKE ?', $sql);
                $this->assertSame('%hello world%', $params[0]);
                $this->assertPlaceholdersMatch($sql, $params);
        }

        public function test_author_keyword_binds_a_like_pattern(): void {
                [$sql, , $params] = self::searchToSql('author:dony');

                $this->assertStringContainsString('LOWER(author) LIKE ?', $sql);
                $this->assertSame('%dony%', $params[0]);
                $this->assertPlaceholdersMatch($sql, $params);
        }

        public function test_note_keyword_binds_a_like_pattern(): void {
                [$sql, , $params] = self::searchToSql('note:todo');

                $this->assertStringContainsString('LOWER(COALESCE(note, \'\')) LIKE ?', $sql);
                $this->assertSame('%todo%', $params[0]);
                $this->assertPlaceholdersMatch($sql, $params);
        }

        public function test_note_keyword_keeps_the_literal_branches(): void {
                [$sql, , $params] = self::searchToSql('note:true');

                $this->assertStringContainsString('note IS NOT NULL', $sql);
                $this->assertSame([], $params);
                $this->assertPlaceholdersMatch($sql, $params);
        }

        public function test_feed_keyword_binds_a_like_pattern(): void {
                [$sql, , $params] = self::searchToSql('feed:"hacker news"');

                $this->assertStringContainsString('LOWER(title) LIKE ?', $sql);
                $this->assertSame('%hacker news%', $params[0]);
                $this->assertPlaceholdersMatch($sql, $params);
        }

        public function test_tag_keyword_binds_the_tag_name(): void {
                [$sql, , $params] = self::searchToSql('tag:rust');

                $this->assertStringContainsString('tag_name = ?', $sql);
                $this->assertSame(['rust'], $params);
                $this->assertPlaceholdersMatch($sql, $params);
        }

        public function test_quoted_phrase_becomes_consecutive_words(): void {
                [$sql, , $params] = self::searchToSql('"quantum computing"');

                $this->assertStringContainsString('to_tsquery(CAST(? AS regconfig), ?)', $sql);
                $this->assertSame('(quantum <-> computing)', $params[1]);
                $this->assertPlaceholdersMatch($sql, $params);
        }

        public function test_negated_term_is_marked_in_the_query(): void {
                [, , $params] = self::searchToSql('-postgresql');

                $this->assertSame('!postgresql', $params[1]);
        }

        public function test_date_keyword_binds_both_bounds(): void {
                // The mocked bootstrap stubs Prefs::get() to false, so the timezone
                // falls back to UTC and these bounds stay deterministic without a
                // database. Guard that assumption so the test cannot silently start
                // depending on a real preference store.
                $this->assertFalse(Prefs::get(Prefs::USER_TIMEZONE, 1));

                [$sql, , $params] = self::searchToSql('@2026-05-25');

                $this->assertStringContainsString('updated >= ? AND updated <= ?', $sql);
                $this->assertSame('2026-05-25 00:00:00', $params[0]);
                $this->assertSame('2026-05-25 23:59:59', $params[1]);
                $this->assertPlaceholdersMatch($sql, $params);
        }

        public function test_multiple_keywords_keep_parameter_order(): void {
                [$sql, , $params] = self::searchToSql('title:alpha tag:beta');

                $this->assertStringContainsString('LOWER(ttrss_entries.title) LIKE ?', $sql);
                $this->assertStringContainsString('tag_name = ?', $sql);
                $this->assertSame(['%alpha%', 'beta'], $params);
                $this->assertPlaceholdersMatch($sql, $params);
        }

        /**
         * @return array<string, array{0: string}>
         */
        public static function injectionProvider(): array {
                return [
                        'quote and comment' => ["'); DROP TABLE ttrss_entries; --"],
                        'or tautology' => ["' OR 1=1 --"],
                        'like wildcard abuse' => ['title:%'],
                        'stacked statement' => ["x'; DELETE FROM ttrss_user_entries; --"],
                ];
        }

        #[DataProvider('injectionProvider')]
        public function test_user_input_never_reaches_the_sql_string(string $payload): void {
                [$sql, , $params] = self::searchToSql($payload);

                $this->assertStringNotContainsString('ttrss_entries;', $sql);
                $this->assertStringNotContainsString('DELETE', $sql);
                $this->assertStringNotContainsString("'", $sql, 'the fragment should hold placeholders, not quoted literals');
                $this->assertPlaceholdersMatch($sql, $params);
        }
}
