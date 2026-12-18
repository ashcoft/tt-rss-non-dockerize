<?php
/**
 * Covers the parameterized search paths of Feeds::_search_to_sql(), Feeds::_get_headlines()
 * and Feeds::_catchup(): every user-supplied value must reach SQL as a bound parameter.
 *
 * @group integration
 */
final class FeedsSearchIntegrationTest extends DbTestCase {

    protected function setUp(): void {
        parent::setUp();

        Prefs::set(Prefs::FRESH_ARTICLE_MAX_AGE, 999999, 1, null);
        // to_tsquery() needs a real text search configuration; the schema default is empty.
        Prefs::set(Prefs::DEFAULT_SEARCH_LANGUAGE, 'simple', 1, null);

        // seed.sql leaves tags and labels unassigned; the tag/label branches need rows.
        $pdo = Db::pdo();
        $int_id = (int)$pdo->query("SELECT int_id FROM ttrss_user_entries WHERE ref_id = 1")->fetchColumn();
        $pdo->exec("INSERT INTO ttrss_tags (tag_name, owner_uid, post_int_id) VALUES ('rust-tag', 1, $int_id)");
        // label 2 is unassigned in seed.sql, so the label assertions are not
        // affected by the labels the fixture already puts on articles 1 and 9.
        $pdo->exec("INSERT INTO ttrss_user_labels2 (article_id, label_id) VALUES (5, 2)");

        // tsvector_combined is filled at ingest time (RSSUtils), so seed rows have it NULL.
        $pdo->exec("UPDATE ttrss_entries
                SET tsvector_combined = to_tsvector('simple',
                        coalesce(title, '') || ' ' || coalesce(content, ''))");
    }

    /** @return array<int, int> headline ids for a search query, ascending */
    private function headlineIds(string $query, bool $expect_error = false): array {
        [$res, , , , , , , , $query_error] = Feeds::_get_headlines([
            "feed" => Feeds::FEED_ALL,
            "view_mode" => "all",
            "owner_uid" => 1,
            "search" => $query,
            "search_language" => "",
        ]);

        if ($expect_error === true) {
            $this->assertNotSame("", (string)$query_error, "search '$query' was expected to be rejected");
        } else {
            $this->assertSame("", (string)$query_error, "search '$query' produced a query error");
        }

        $ids = array_map(static fn(array $row) => (int)$row["id"], $res->fetchAll(PDO::FETCH_ASSOC));
        sort($ids);

        return $ids;
    }

    /** @return array<int, int> ids of articles still unread for owner 1 */
    private function unreadIds(): array {
        $sth = Db::pdo()->prepare("SELECT ref_id FROM ttrss_user_entries
                WHERE owner_uid = ? AND unread = true ORDER BY ref_id");
        $sth->execute([1]);

        return array_map(static fn(array $row) => (int)$row["ref_id"], $sth->fetchAll(PDO::FETCH_ASSOC));
    }

    // ── _search_to_sql() branches ──────────────────────────────────────────

    public function test_free_text_search(): void {
        $this->assertSame([2], $this->headlineIds("postgresql"));
    }

    public function test_quoted_phrase_search(): void {
        $this->assertSame([11], $this->headlineIds('"quantum computing"'));
    }

    public function test_title_keyword(): void {
        $this->assertSame([8], $this->headlineIds("title:kubernetes"));
    }

    public function test_author_keyword_with_no_match(): void {
        $this->assertSame([], $this->headlineIds("author:nobody-with-this-name"));
    }

    public function test_note_keyword(): void {
        $this->assertCount(11, $this->headlineIds("note:false"));
    }

    public function test_star_keyword(): void {
        $this->assertSame([3, 8, 11], $this->headlineIds("star:true"));
    }

    public function test_tag_keyword(): void {
        $this->assertSame([1], $this->headlineIds("tag:rust-tag"));
    }

    public function test_label_keyword(): void {
        $this->assertSame([5], $this->headlineIds("label:test-label-2"));
    }

    public function test_date_keyword(): void {
        $this->assertSame([1, 2, 4, 7, 9], $this->headlineIds("@2026-05-25"));
    }

    public function test_negated_keyword(): void {
        // everything except the one article matching "postgresql"
        $ids = $this->headlineIds("-postgresql");
        $this->assertNotContains(2, $ids);
        $this->assertContains(1, $ids);
    }

    public function test_injection_attempt_is_not_executed(): void {
        // The payload must be treated as a search term, never as SQL: it either matches
        // nothing or is rejected as invalid tsquery syntax, and no table is touched.
        $this->assertSame([], $this->headlineIds("'); DROP TABLE ttrss_entries; --", true));

        $this->assertGreaterThan(0, (int)Db::pdo()
            ->query("SELECT count(*) FROM ttrss_entries")->fetchColumn(),
            "ttrss_entries was dropped");

        $this->assertSame([], $this->headlineIds("' OR 1=1 --", true));
    }

    // ── Browsing a tag binds the tag name ─────────────────────────────────

    public function test_get_headlines_by_tag(): void {
        [$res, , , , , , , , $query_error] = Feeds::_get_headlines([
            "feed" => "rust-tag",
            "view_mode" => "all",
            "owner_uid" => 1,
        ]);

        $this->assertSame("", (string)$query_error);
        $ids = array_map(static fn(array $row) => (int)$row["id"], $res->fetchAll(PDO::FETCH_ASSOC));
        sort($ids);
        $this->assertSame([1], $ids);
    }

    public function test_get_headlines_by_tag_ending_in_a_backslash(): void {
        // PDO's quoting turns a trailing backslash into an escaped quote, which
        // used to shift the placeholders that follow the tag name.
        $pdo = Db::pdo();
        $int_id = (int)$pdo->query("SELECT int_id FROM ttrss_user_entries WHERE ref_id = 2")->fetchColumn();
        $sth = $pdo->prepare("INSERT INTO ttrss_tags (tag_name, owner_uid, post_int_id) VALUES (?, 1, ?)");
        $sth->execute(['odd\\', $int_id]);

        [$res, , , , , , , , $query_error] = Feeds::_get_headlines([
            "feed" => 'odd\\',
            "view_mode" => "all",
            "owner_uid" => 1,
            "search" => "postgresql",
            "search_language" => "",
        ]);

        $this->assertSame("", (string)$query_error);
        $ids = array_map(static fn(array $row) => (int)$row["id"], $res->fetchAll(PDO::FETCH_ASSOC));
        $this->assertSame([2], $ids);
    }

    // ── _catchup() with bound parameters ───────────────────────────────────

    public function test_catchup_feed_all_with_search(): void {
        Feeds::_catchup((string)Feeds::FEED_ALL, false, 1, 'all', ["postgresql", ""]);

        $this->assertSame([1, 4, 5, 6, 7, 9, 10], $this->unreadIds());
    }

    public function test_catchup_with_interval_mode(): void {
        Feeds::_catchup((string)Feeds::FEED_ALL, false, 1, '1week', ["postgresql", ""]);

        $this->assertSame([1, 4, 5, 6, 7, 9, 10], $this->unreadIds());
    }

    public function test_catchup_single_feed_with_search(): void {
        Feeds::_catchup("1", false, 1, 'all', ["rust", ""]);

        $this->assertSame([2, 4, 5, 6, 7, 9, 10], $this->unreadIds());
    }

    public function test_catchup_category_with_search(): void {
        // category 1 holds feeds 1-3; only article 5 mentions "cloud"
        Feeds::_catchup("1", true, 1, 'all', ["cloud", ""]);

        $this->assertSame([1, 2, 4, 6, 7, 9, 10], $this->unreadIds());
    }

    public function test_catchup_labels_category_with_search(): void {
        // labels branch: articles carrying any label, narrowed by the search term
        Feeds::_catchup((string)Feeds::CATEGORY_LABELS, true, 1, 'all', ["cloud", ""]);

        $this->assertSame([1, 2, 4, 6, 7, 9, 10], $this->unreadIds());
    }

    public function test_catchup_fresh_feed_with_search(): void {
        Feeds::_catchup((string)Feeds::FEED_FRESH, false, 1, 'all', ["postgresql", ""]);

        $this->assertSame([1, 4, 5, 6, 7, 9, 10], $this->unreadIds());
    }

    public function test_catchup_by_tag_with_search(): void {
        // tag branch: article 1 carries rust-tag and also matches "rust"
        Feeds::_catchup("rust-tag", false, 1, 'all', ["rust", ""]);

        $this->assertSame([2, 4, 5, 6, 7, 9, 10], $this->unreadIds());
    }

    public function test_catchup_without_search_marks_all_unread_read(): void {
        Feeds::_catchup((string)Feeds::FEED_ALL, false, 1, 'all');

        $this->assertSame([], $this->unreadIds());
    }
}
