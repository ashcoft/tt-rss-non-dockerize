<?php
use PHPUnit\Framework\TestCase;

/**
 * The search builder returns a SQL *fragment* that callers splice into their
 * query, so a SAST tool cannot see that it is safe: it flags every `$var` inside
 * the string. These tests pin the invariant the scanner cannot infer - the
 * fragment is assembled from fixed SQL text and `?` placeholders only, and every
 * user-supplied value travels in the params array.
 */
final class FeedsSearchSqlTest extends TestCase {
    /**
     * @return array{0: string, 1: array<int, string>, 2: array<int, mixed>}
     */
    private function build(string $search, string $language = 'english'): array {
        $method = new ReflectionMethod('Feeds', '_search_to_sql');
        $method->setAccessible(true);

        [$sql, $words, $params] = $method->invoke(null, $search, $language, 1, null);

        return [$sql, $words, $params];
    }

    /**
     * The structural invariant: one placeholder per bound value. Any future
     * change that interpolates a value instead of binding it breaks this.
     */
    private function assertPlaceholdersMatchParams(string $sql, array $params): void {
        $this->assertSame(
            substr_count($sql, '?'),
            count($params),
            "placeholder count must match the bound values\nSQL: $sql\nparams: " . json_encode($params)
        );
    }

    public function test_plain_search_binds_the_term(): void {
        [$sql, , $params] = $this->build('quarterly report');

        $this->assertStringNotContainsString('quarterly', $sql);
        $this->assertStringContainsString('to_tsquery', $sql);
        $this->assertPlaceholdersMatchParams($sql, $params);
        $this->assertContains('english', $params);
    }

    public function test_sql_metacharacters_stay_out_of_the_query(): void {
        $payload = "'; DROP TABLE ttrss_entries; --";
        [$sql, , $params] = $this->build($payload);

        $this->assertStringNotContainsString('DROP TABLE', strtoupper($sql));
        $this->assertStringNotContainsString('ttrss_entries', $sql);
        $this->assertPlaceholdersMatchParams($sql, $params);

        // The term reaches the database only as a bound value.
        $bound = implode("\n", array_map('strval', $params));
        $this->assertStringContainsString('drop table ttrss_entries', strtolower($bound));
    }

    public function test_negation_is_encoded_inside_the_bound_term(): void {
        [$sql, , $params] = $this->build('-quarterly');

        // The negation never becomes SQL: it is a `!` prefix on the bound tsquery.
        $this->assertStringNotContainsString('quarterly', $sql);
        $this->assertStringNotContainsString('!', $sql);
        $this->assertContains('!quarterly', $params);
        $this->assertPlaceholdersMatchParams($sql, $params);
    }

    public function test_boolean_keyword_search_binds_nothing(): void {
        [$sql, , $params] = $this->build('star:true');

        $this->assertStringContainsString('marked = true', $sql);
        $this->assertPlaceholdersMatchParams($sql, $params);
    }

    public function test_multiple_terms_keep_one_placeholder_each(): void {
        [$sql, , $params] = $this->build('alpha beta gamma');

        $this->assertPlaceholdersMatchParams($sql, $params);
    }

    public function test_a_quoted_phrase_is_still_bound(): void {
        [$sql, , $params] = $this->build('"exact phrase"');

        $this->assertStringNotContainsString('exact phrase', $sql);
        $this->assertPlaceholdersMatchParams($sql, $params);
    }
}
