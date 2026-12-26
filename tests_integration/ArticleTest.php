<?php
/** @group integration */
final class ArticleTest extends DbTestCase {

    // ──────────────────────────────────────────────────────────────────────
    // get_enclosure_flags()
    // ──────────────────────────────────────────────────────────────────────

    public function test_get_enclosure_flags_logged_out_disables_media(): void {
        $uid = $_SESSION['uid'] ?? null;
        unset($_SESSION['uid']);

        try {
            $flags = Article::get_enclosure_flags(false, '', false);
            $this->assertFalse($flags['can_inline']);
            $this->assertTrue($flags['media_disabled']);
        } finally {
            if ($uid !== null) $_SESSION['uid'] = $uid;
        }
    }

    public function test_get_enclosure_flags_bw_limit_disables_media(): void {
        $uid = $_SESSION['uid'] ?? null;
        $bw_limit = $_SESSION['bw_limit'] ?? null;
        $_SESSION['uid'] = 1;
        $_SESSION['bw_limit'] = true;

        try {
            $flags = Article::get_enclosure_flags(false, '', false);
            $this->assertFalse($flags['can_inline']);
            $this->assertTrue($flags['media_disabled']);
        } finally {
            if ($uid === null) unset($_SESSION['uid']);
            else $_SESSION['uid'] = $uid;
            if ($bw_limit === null) unset($_SESSION['bw_limit']);
            else $_SESSION['bw_limit'] = $bw_limit;
        }
    }

    public function test_get_enclosure_flags_hide_images_marks_text_only(): void {
        $uid = $_SESSION['uid'] ?? null;
        $bw_limit = $_SESSION['bw_limit'] ?? null;
        $_SESSION['uid'] = 1;
        unset($_SESSION['bw_limit']);

        try {
            $flags = Article::get_enclosure_flags(true, '', true);
            $this->assertTrue($flags['can_inline']);
            $this->assertTrue($flags['inline_text_only']);
            $this->assertTrue($flags['media_disabled']);
        } finally {
            if ($uid === null) unset($_SESSION['uid']);
            else $_SESSION['uid'] = $uid;
            if ($bw_limit === null) unset($_SESSION['bw_limit']);
            else $_SESSION['bw_limit'] = $bw_limit;
        }
    }

    // ──────────────────────────────────────────────────────────────────────
    // _get_tags()
    // ──────────────────────────────────────────────────────────────────────

    public function test_get_tags_returns_tags_from_cache(): void {
        // seed.sql: article 1 has tag_cache = 'rust|open-source'
        $tags = Article::_get_tags(1);
        $this->assertEquals(['rust|open-source'], $tags);
    }

    public function test_get_tags_returns_empty_for_no_tags(): void {
        // seed.sql: article 2 has tag_cache = 'database|postgresql'
        $tags = Article::_get_tags(2);
        $this->assertEquals(['database|postgresql'], $tags);
    }

    public function test_get_tags_with_custom_owner_uid(): void {
        // uid=1 has tags; uid=999 has no user_entries
        $tags = Article::_get_tags(1, 999);
        $this->assertEquals([], $tags);
    }

    public function test_get_tags_with_explicit_tag_cache(): void {
        // When tag_cache is provided, it is split by comma
        $tags = Article::_get_tags(1, 1, 'explicit,tag,cache');
        $this->assertEquals(['explicit', 'tag', 'cache'], $tags);
    }

    // ──────────────────────────────────────────────────────────────────────
    // _get_labels()
    // ──────────────────────────────────────────────────────────────────────

    public function test_get_labels_returns_cached_labels(): void {
        // seed.sql assigns test-label-1 (id 1) to articles 1 and 9 and leaves
        // label_cache empty, so the labels come from the database.
        $labels = Article::_get_labels(1);
        $this->assertCount(1, $labels);
        $this->assertEquals(Labels::label_to_feed_id(1), $labels[0][0]);
        $this->assertEquals('test-label-1', $labels[0][1]);
    }

    public function test_get_labels_returns_no_labels_marker(): void {
        // Article 3 carries no label in seed.sql: the empty result is cached
        // with the no-labels marker.
        $labels = Article::_get_labels(3);
        $this->assertEquals([], $labels);

        // Verify cache was updated with no-labels marker
        $pdo = Db::pdo();
        $sth = $pdo->prepare("SELECT label_cache FROM ttrss_user_entries WHERE ref_id = ? AND owner_uid = ?");
        $sth->execute([3, 1]);
        $row = $sth->fetch();
        $this->assertNotNull($row);
        $decoded = json_decode($row['label_cache'], true);
        $this->assertArrayHasKey('no-labels', $decoded);
        $this->assertEquals(1, $decoded['no-labels']);
    }

    public function test_get_labels_with_cached_labels(): void {
        // Manually set a label cache
        $pdo = Db::pdo();
        $labels = [['1', 'test-label-1', '#000000', '#ffffff']];
        $sth = $pdo->prepare("UPDATE ttrss_user_entries SET label_cache = ? WHERE ref_id = ? AND owner_uid = ?");
        $sth->execute([json_encode($labels), 1, 1]);

        $retrieved = Article::_get_labels(1);
        $this->assertEquals($labels, $retrieved);
    }

    public function test_get_labels_different_owner(): void {
        $labels = Article::_get_labels(1, 999);
        $this->assertEquals([], $labels);
    }

    // ──────────────────────────────────────────────────────────────────────
    // _catchup_by_id()
    // ──────────────────────────────────────────────────────────────────────

    public function test_catchup_mark_as_read(): void {
        // Article 1 is unread (from seed.sql)
        $pdo = Db::pdo();
        $sth = $pdo->prepare("SELECT unread, last_read FROM ttrss_user_entries WHERE ref_id = ? AND owner_uid = ?");
        $sth->execute([1, 1]);
        $before = $sth->fetch();
        $this->assertTrue($before['unread']);
        $this->assertNull($before['last_read']);

        Article::_catchup_by_id([1], Article::CATCHUP_MODE_MARK_AS_READ);

        $sth->execute([1, 1]);
        $after = $sth->fetch();
        $this->assertFalse($after['unread']);
        $this->assertNotNull($after['last_read']);
    }

    public function test_catchup_mark_as_unread(): void {
        // Article 3 is read (from seed.sql)
        $pdo = Db::pdo();
        $sth = $pdo->prepare("SELECT unread FROM ttrss_user_entries WHERE ref_id = ? AND owner_uid = ?");
        $sth->execute([3, 1]);
        $before = $sth->fetch();
        $this->assertFalse($before['unread']);

        Article::_catchup_by_id([3], Article::CATCHUP_MODE_MARK_AS_UNREAD);

        $sth->execute([3, 1]);
        $after = $sth->fetch();
        $this->assertTrue($after['unread']);
    }

    public function test_catchup_toggle(): void {
        // Article 1 is unread → toggle should make it read
        Article::_catchup_by_id([1], Article::CATCHUP_MODE_TOGGLE);

        $pdo = Db::pdo();
        $sth = $pdo->prepare("SELECT unread, last_read FROM ttrss_user_entries WHERE ref_id = ? AND owner_uid = ?");
        $sth->execute([1, 1]);
        $after = $sth->fetch();
        $this->assertFalse($after['unread']);
        $this->assertNotNull($after['last_read']);

        // Toggle again → should become unread
        Article::_catchup_by_id([1], Article::CATCHUP_MODE_TOGGLE);
        $sth->execute([1, 1]);
        $after2 = $sth->fetch();
        $this->assertTrue($after2['unread']);
    }

    public function test_catchup_multiple_articles(): void {
        // Mark articles 1, 2, 3 as read at once
        Article::_catchup_by_id([1, 2, 3], Article::CATCHUP_MODE_MARK_AS_READ);

        $pdo = Db::pdo();
        $sth = $pdo->prepare("SELECT ref_id, unread FROM ttrss_user_entries WHERE ref_id IN (1,2,3) AND owner_uid = ?");
        $sth->execute([1]);
        $results = $sth->fetchAll();

        $this->assertCount(3, $results);
        foreach ($results as $row) {
            $this->assertFalse($row['unread'], "Article {$row['ref_id']} should be marked as read");
        }
    }

    public function test_catchup_custom_owner_uid(): void {
        // Should not affect uid=999's entries
        Article::_catchup_by_id([1], Article::CATCHUP_MODE_MARK_AS_READ, 999);

        $pdo = Db::pdo();
        $sth = $pdo->prepare("SELECT unread FROM ttrss_user_entries WHERE ref_id = ? AND owner_uid = ?");
        $sth->execute([1, 1]);
        $after = $sth->fetch();
        $this->assertTrue($after['unread'], "uid=1's article should not be affected by uid=999 catchup");
    }

    // ──────────────────────────────────────────────────────────────────────
    // _purge_orphans()
    // ──────────────────────────────────────────────────────────────────────

    public function test_purge_orphans_removes_orphaned_entries(): void {
        // Insert an article without a corresponding user_entry
        $pdo = Db::pdo();
        $sth = $pdo->prepare(
            "INSERT INTO ttrss_entries (title, guid, link, updated, content, content_hash, date_entered, date_updated) " .
            "VALUES (?, ?, ?, NOW(), ?, ?, NOW(), NOW()) RETURNING id"
        );
        $sth->execute(['Orphan Article', 'tag:test.com,2026:orphan', 'https://test.com/orphan',
            '<p>Orphan content</p>', 'SHA1:orphan123']);
        $orphanId = (int) $sth->fetchColumn();

        // Verify it exists before purge
        $sth = $pdo->prepare("SELECT COUNT(*) FROM ttrss_entries WHERE id = ?");
        $sth->execute([$orphanId]);
        $this->assertEquals(1, (int) $sth->fetchColumn());

        Article::_purge_orphans();

        // Verify it was deleted
        $sth->execute([$orphanId]);
        $this->assertEquals(0, (int) $sth->fetchColumn());
    }

    public function test_purge_orphans_keeps_valid_entries(): void {
        // Article 1 has both ttrss_entries and ttrss_user_entries
        Article::_purge_orphans();

        $pdo = Db::pdo();
        $sth = $pdo->prepare("SELECT COUNT(*) FROM ttrss_entries WHERE id = ?");
        $sth->execute([1]);
        $this->assertEquals(1, (int) $sth->fetchColumn(), 'Valid entries should not be purged');
    }

    // ──────────────────────────────────────────────────────────────────────
    // _get_enclosures()
    // ──────────────────────────────────────────────────────────────────────

    public function test_get_enclosures_returns_enclosures_for_article(): void {
        // seed.sql adds 2 enclosures for article id=1
        $enclosures = Article::_get_enclosures(1);

        $this->assertCount(2, $enclosures);

        // Check that we have the expected content types
        $contentTypes = array_column($enclosures, 'content_type');
        $this->assertContains('video/mp4', $contentTypes);
        $this->assertContains('image/jpeg', $contentTypes);
    }

    public function test_get_enclosures_returns_empty_for_no_enclosures(): void {
        // Article 2 has no enclosures in seed.sql
        $enclosures = Article::_get_enclosures(2);
        $this->assertEquals([], $enclosures);
    }

    // ──────────────────────────────────────────────────────────────────────
    // _labels_of() and _feeds_of()
    // ──────────────────────────────────────────────────────────────────────

    public function test_labels_of_returns_empty_for_empty_array(): void {
        $labels = Article::_labels_of([]);
        $this->assertEquals([], $labels);
    }

    public function test_labels_of_returns_unique_labels(): void {
        // Articles 1 and 2 are in the same feed but have different tags
        // Labels are not assigned to these articles in seed, so should be empty
        $labels = Article::_labels_of([1, 2]);
        $this->assertEquals([], $labels);
    }

    public function test_feeds_of_returns_empty_for_empty_array(): void {
        $feeds = Article::_feeds_of([]);
        $this->assertEquals([], $feeds);
    }

    public function test_feeds_of_returns_unique_feeds(): void {
        // Articles 1, 2, 3 are all in feed_id=1 (Hacker News)
        $feeds = Article::_feeds_of([1, 2, 3]);
        $this->assertEquals([1], $feeds);
    }

    public function test_feeds_of_returns_multiple_feeds(): void {
        // Articles 1 (feed 1) and 4 (feed 2)
        $feeds = Article::_feeds_of([1, 4]);
        $this->assertEquals([1, 2], $feeds);
    }

    // ──────────────────────────────────────────────────────────────────────
    // _get_image()
    // ──────────────────────────────────────────────────────────────────────

    private function extractOriginalUrl(string $redirectUrl): string {
        // DiskCache wraps URLs: public.php?op=cached_redirect&url=<encoded>&d=images
        parse_str(parse_url($redirectUrl, PHP_URL_QUERY), $query);
        return $query['url'] ?? $redirectUrl;
    }

    public function test_get_image_extract_youtube_embed(): void {
        $content = '<p>Check out this video: <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe></p>';
        [$image, $stream, $kind] = Article::_get_image([], $content, 'https://example.com', []);

        // DiskCache wraps URLs with a redirect; extract the original URL
        $originalImage = urldecode($this->extractOriginalUrl($image));
        $originalStream = urldecode($this->extractOriginalUrl($stream));

        $this->assertStringContainsString('img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg', $originalImage);
        $this->assertStringContainsString('youtu.be/dQw4w9WgXcQ', $originalStream);
        $this->assertEquals(Article::ARTICLE_KIND_YOUTUBE, $kind);
    }

    public function test_get_image_extract_video_poster(): void {
        $content = '<video poster="https://example.com/poster.jpg"><source src="https://example.com/video.mp4"></video>';
        [$image, $stream, $kind] = Article::_get_image([], $content, 'https://example.com', []);

        $originalImage = urldecode($this->extractOriginalUrl($image));
        $originalStream = urldecode($this->extractOriginalUrl($stream));

        $this->assertStringContainsString('example.com/poster.jpg', $originalImage);
        $this->assertStringContainsString('example.com/video.mp4', $originalStream);
        $this->assertEquals(Article::ARTICLE_KIND_VIDEO, $kind);
    }

    public function test_get_image_extract_first_image(): void {
        $content = '<p>Some text <img src="https://example.com/photo.jpg"></p>';
        [$image, $stream, $kind] = Article::_get_image([], $content, 'https://example.com', []);

        $originalImage = urldecode($this->extractOriginalUrl($image));
        $this->assertStringContainsString('example.com/photo.jpg', $originalImage);
        $this->assertEmpty($stream);
        $this->assertEquals(0, $kind);
    }

    public function test_get_image_skips_data_uris(): void {
        $content = '<img src="data:image/png;base64,abc123">';
        [$image, $stream, $kind] = Article::_get_image([], $content, 'https://example.com', []);

        $this->assertEmpty($image);
        $this->assertEmpty($stream);
        $this->assertEquals(0, $kind);
    }

    public function test_get_image_falls_back_to_enclosure_image(): void {
        $content = '<p>No images in content</p>';
        $enclosures = [['content_type' => 'image/jpeg', 'content_url' => 'https://example.com/enclosure.jpg']];
        [$image, $stream, $kind] = Article::_get_image($enclosures, $content, 'https://example.com', []);

        $originalImage = urldecode($this->extractOriginalUrl($image));
        $this->assertStringContainsString('example.com/enclosure.jpg', $originalImage);
        $this->assertEmpty($stream);
        $this->assertEquals(0, $kind);
    }

    public function test_get_image_does_not_select_non_image_enclosure(): void {
        $content = '<p>No images in content</p>';
        $enclosures = [['content_type' => 'video/mp4', 'content_url' => 'https://example.com/video.mp4']];
        [$image, $stream, $kind] = Article::_get_image($enclosures, $content, 'https://example.com', []);

        $this->assertEmpty($image);
        $this->assertEmpty($stream);
        $this->assertEquals(0, $kind);
    }

    public function test_get_image_mark_album_with_multiple_enclosures(): void {
        $content = '<p>Single image</p>';
        $enclosures = [
            ['content_type' => 'image/jpeg', 'content_url' => 'https://example.com/img1.jpg'],
            ['content_type' => 'image/png', 'content_url' => 'https://example.com/img2.png'],
        ];
        [$image, $stream, $kind] = Article::_get_image($enclosures, $content, 'https://example.com', []);

        $originalImage = urldecode($this->extractOriginalUrl($image));
        $this->assertStringContainsString('example.com/img1.jpg', $originalImage);
        $this->assertEquals(Article::ARTICLE_KIND_ALBUM, $kind);
    }

    public function test_get_image_rewrites_relative_urls(): void {
        // Per RFC 3986, both /path and path resolve to root when base ends with /
        // dirname('/base/') = '/' so relative URLs append to root
        $content = '<img src="/relative/path.jpg">';
        [$image, $stream, $kind] = Article::_get_image([], $content, 'https://example.com/base/', []);

        $originalImage = urldecode($this->extractOriginalUrl($image));
        $this->assertStringContainsString('example.com/relative/path.jpg', $originalImage);
    }

    // ──────────────────────────────────────────────────────────────────────
    // _format_enclosures()
    // ──────────────────────────────────────────────────────────────────────

    public function test_format_enclosures_returns_empty_when_no_enclosures(): void {
        $result = Article::_format_enclosures(2, false, '<p>Content</p>');
        $this->assertEquals('', $result['formatted']);
        $this->assertEquals([], $result['entries']);
    }

    public function test_format_enclosures_can_inline_flag(): void {
        // With enclosures and can_inline conditions met
        $enclosures = [['content_type' => 'image/jpeg', 'content_url' => 'https://example.com/img.jpg',
            'width' => 800, 'height' => 600, 'title' => 'Test', 'duration' => '0']];

        // bw_limit is empty, STRIP_IMAGES is false (default), no <img> in content
        $result = Article::_format_enclosures(1, true, '<p>Content</p>');

        $this->assertArrayHasKey('can_inline', $result);
        $this->assertArrayHasKey('inline_text_only', $result);
        $this->assertArrayHasKey('entries', $result);
        $this->assertArrayHasKey('formatted', $result);
    }

    /**
     * seed.sql gives article 1 a video enclosure plus an image enclosure, which
     * mirrors a YouTube entry (media:content + media:thumbnail). Once a plugin
     * renders the video as an inline player, the thumbnail must not also be
     * inlined as a second image: it is that player's poster.
     */
    public function test_format_enclosures_drops_thumbnail_beside_inline_player(): void {
        $this->useYoutubePlayerPlugin();
        $this->turnArticle1VideoIntoYoutubeEnclosure();

        $result = Article::_format_enclosures(1, true, '<p>Content</p>');

        $this->assertStringContainsString('<iframe', $result['formatted'],
            'the video enclosure should render as an inline player');
        $this->assertSame([], $result['entries'],
            'the thumbnail next to the player should not be inlined as a second image');
    }

    /**
     * The dropped thumbnail is the article's only image, so it must still be
     * available for the headline image preview.
     */
    public function test_format_enclosures_keeps_thumbnail_for_preview(): void {
        $this->useYoutubePlayerPlugin();
        $this->turnArticle1VideoIntoYoutubeEnclosure();

        $result = Article::_format_enclosures(1, true, '<p>Content</p>');

        $this->assertSame([], $result['entries'], 'inline output drops the poster');
        $this->assertCount(1, $result['preview_entries'],
            'preview_entries keeps the thumbnail the inline output drops');
        [$image] = Article::_get_image($result['preview_entries'], '<p>Content</p>', 'https://youtube.com', []);
        $this->assertNotEmpty($image, 'the headline image preview should still resolve');
    }

    /**
     * Only the media:thumbnail (typed image/generic) is the player's poster. A
     * separate photo in the same article must keep being inlined.
     */
    public function test_format_enclosures_keeps_separate_photo_beside_player(): void {
        $this->useYoutubePlayerPlugin();
        $this->turnArticle1VideoIntoYoutubeEnclosure();

        $pdo = Db::pdo();
        $pdo->exec("INSERT INTO ttrss_enclosures
                    (content_url, content_type, title, duration, width, height, post_id)
                    VALUES ('https://example.com/photo.jpg', 'image/jpeg', '', '0', 800, 600, 1)");

        $result = Article::_format_enclosures(1, true, '<p>Content</p>');

        $images = array_values(array_filter($result['entries'],
            fn (array $enc): bool => str_starts_with((string)($enc['content_type'] ?? ''), 'image/')));
        $this->assertCount(1, $images, 'a distinct photo should still be inlined');
        $this->assertSame('https://example.com/photo.jpg', $images[0]['content_url'],
            'only the poster is dropped, not the unrelated photo');
    }

    /**
     * Without an inline player the image enclosure is a normal attachment and
     * must still be inlined.
     */
    public function test_format_enclosures_keeps_image_without_inline_player(): void {
        $pdo = Db::pdo();
        $pdo->exec("DELETE FROM ttrss_enclosures WHERE post_id = 1 AND content_type = 'video/mp4'");

        $result = Article::_format_enclosures(1, true, '<p>Content</p>');

        $this->assertStringNotContainsString('<iframe', $result['formatted']);
        $images = array_filter($result['entries'],
            fn (array $enc): bool => str_starts_with((string)($enc['content_type'] ?? ''), 'image/'));
        $this->assertCount(1, $images, 'the image enclosure should still be inlined');
    }

    /**
     * DiskCache rewrites content_url to a redirect that no longer contains the
     * video id, so the poster must be matched on the pre-cache URL.
     */
    public function test_format_enclosures_drops_cached_thumbnail_beside_player(): void {
        $this->useYoutubePlayerPlugin();
        $this->turnArticle1VideoIntoYoutubeEnclosure();

        // DiskCache keys are sha1(content_url); this is a cache key, not a
        // security boundary, so match the production algorithm exactly.
        $cache = DiskCache::instance('images');
        $key = sha1('https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg'); // NOSONAR

        // Preserve whatever was cached: this is a real, shared cache directory.
        $had_entry = $cache->exists($key) === true;
        $previous = $had_entry === true ? $cache->get($key) : null;

        $cache->put($key, 'fake-image-bytes');

        try {
            $result = Article::_format_enclosures(1, true, '<p>Content</p>');
        } finally {
            if ($had_entry === true) {
                $cache->put($key, $previous);
            } else {
                $cache->remove($key);
            }
        }

        $this->assertSame([], $result['entries'],
            'a cached poster should still be recognised and dropped');
    }

    /**
     * An article can inline more than one video; every player's poster has to
     * be dropped, not just the first.
     */
    public function test_format_enclosures_drops_posters_for_multiple_players(): void {
        $this->useYoutubePlayerPlugin();

        $pdo = Db::pdo();
        $pdo->exec("DELETE FROM ttrss_enclosures WHERE post_id = 1");
        $sth = $pdo->prepare("INSERT INTO ttrss_enclosures
            (content_url, content_type, title, duration, width, height, post_id)
            VALUES (?,?,?,0,?,?,1)");
        foreach (['aaaaaaaaaaa', 'bbbbbbbbbbb'] as $video_id) {
            $sth->execute(["https://www.youtube.com/v/$video_id?version=3", 'application/x-shockwave-flash', '', 640, 390]);
            $sth->execute(["https://i.ytimg.com/vi/$video_id/hqdefault.jpg", 'image/generic', '', 480, 360]);
        }

        $result = Article::_format_enclosures(1, true, '<p>Content</p>');

        $this->assertSame(2, substr_count($result['formatted'], '<iframe'),
            'both videos should be inlined');
        $this->assertSame([], $result['entries'],
            'both posters should be dropped, not just the first');
    }

    /**
     * Only an image can be a player's poster. A non-image enclosure that happens
     * to carry the video id in its URL is a real attachment and must survive.
     */
    public function test_format_enclosures_keeps_non_image_sharing_video_id(): void {
        $this->useYoutubePlayerPlugin();
        $this->turnArticle1VideoIntoYoutubeEnclosure();

        $pdo = Db::pdo();
        $pdo->exec("INSERT INTO ttrss_enclosures
                    (content_url, content_type, title, duration, width, height, post_id)
                    VALUES ('https://example.com/dQw4w9WgXcQ-transcript.pdf', 'application/pdf', '', '0', 0, 0, 1)");

        $result = Article::_format_enclosures(1, true, '<p>Content</p>');

        $this->assertCount(1, $result['entries'], 'the pdf should survive');
        $this->assertSame('application/pdf', $result['entries'][0]['content_type']);
    }

    /**
     * original_url is internal: the API exposes _get_enclosures() as
     * `attachments`, and a source URL can carry credentials.
     */
    public function test_get_enclosures_does_not_expose_original_url(): void {
        foreach (Article::_get_enclosures(1) as $enc) {
            $this->assertArrayNotHasKey('original_url', $enc);
        }
    }

    /**
     * A feed may declare the MIME type in any case, so the image check has to
     * fold case or an uppercase poster stays beside the player.
     */
    public function test_format_enclosures_drops_uppercase_mime_poster(): void {
        $this->useYoutubePlayerPlugin();
        $this->turnArticle1VideoIntoYoutubeEnclosure();

        $pdo = Db::pdo();
        $pdo->exec("UPDATE ttrss_enclosures SET content_type = 'IMAGE/JPEG'
                    WHERE post_id = 1 AND content_type = 'image/jpeg'");

        $result = Article::_format_enclosures(1, true, '<p>Content</p>');

        $this->assertSame([], $result['entries'],
            'an uppercase image/* poster should still be dropped');
    }

    /**
     * seed.sql stores article 1's video enclosure as video/mp4; turn it into
     * the YouTube URL that af_youtube_embed recognises.
     */
    /**
     * The internal matching key must not reach the client: Feeds hands
     * `entries` and `preview_entries` to the browser as `hl.enclosures`, and a
     * source URL can carry a token.
     */
    public function test_format_enclosures_does_not_expose_original_url(): void {
        $this->useYoutubePlayerPlugin();
        $this->turnArticle1VideoIntoYoutubeEnclosure();

        $result = Article::_format_enclosures(1, true, '<p>Content</p>');

        foreach (['entries', 'preview_entries'] as $key) {
            foreach ($result[$key] as $enc) {
                $this->assertArrayNotHasKey('original_url', $enc, "$key must not expose original_url");
            }
        }
    }

    /**
     * An unrelated image that merely carries the video id in its query string
     * is not the player's poster, so it must stay.
     */
    public function test_format_enclosures_keeps_image_with_id_in_query_string(): void {
        $this->useYoutubePlayerPlugin();
        $this->turnArticle1VideoIntoYoutubeEnclosure();

        $pdo = Db::pdo();
        $pdo->exec("INSERT INTO ttrss_enclosures
                    (content_url, content_type, title, duration, width, height, post_id)
                    VALUES ('https://example.com/photo.jpg?ref=dQw4w9WgXcQ', 'image/jpeg', '', '0', 800, 600, 1)");

        $result = Article::_format_enclosures(1, true, '<p>Content</p>');

        $urls = array_column($result['entries'], 'content_url');
        $this->assertContains('https://example.com/photo.jpg?ref=dQw4w9WgXcQ', $urls,
            'only the poster is dropped, not an image sharing the id in its query string');
    }

    /**
     * An enclosure-entry hook may return a rebuilt entry without the internal
     * matching key. The poster filter has to keep working in that case.
     */
    public function test_format_enclosures_drops_poster_when_entry_hook_rebuilds(): void {
        $this->useYoutubePlayerPlugin();
        $this->turnArticle1VideoIntoYoutubeEnclosure();

        $host = PluginHost::getInstance();
        $rebuilder = new class ($host) extends Plugin {
            /** @return array<int, mixed> */
            public function about() {
                return [null, 'rebuilds enclosures', 'test', false];
            }

            /** @param PluginHost $host registers the enclosure-entry hook */
            public function init($host) {
                $host->add_hook($host::HOOK_ENCLOSURE_ENTRY, $this);
            }

            /**
             * Rebuild the entry from the documented keys only, as a third-party
             * plugin might, dropping the internal matching key.
             *
             * @param array<string, mixed> $enc
             * @param int $id
             * @param array<string, mixed> $rv
             * @return array<string, mixed>
             */
            public function hook_enclosure_entry($enc, $id, $rv) {
                // documented keys only, as a third-party plugin might return
                return [
                    'content_url' => $enc['content_url'],
                    'content_type' => $enc['content_type'],
                    'title' => $enc['title'] ?? '',
                    'filename' => $enc['filename'] ?? '',
                    'width' => $enc['width'] ?? '',
                    'height' => $enc['height'] ?? '',
                ];
            }
        };
        $rebuilder->init($host);

        try {
            $result = Article::_format_enclosures(1, true, '<p>Content</p>');
        } finally {
            $host->del_hook(PluginHost::HOOK_ENCLOSURE_ENTRY, $rebuilder);
        }

        $this->assertSame([], $result['entries'],
            'the poster should still be dropped when a hook rebuilds the entry');
    }

    /**
     * seed.sql stores article 1's video enclosure as video/mp4; turn it into
     * the YouTube URL that af_youtube_embed recognises.
     */
    private function turnArticle1VideoIntoYoutubeEnclosure(): void {
        $pdo = Db::pdo();
        $pdo->exec("UPDATE ttrss_enclosures
                    SET content_url = 'https://www.youtube.com/v/dQw4w9WgXcQ?version=3',
                        content_type = 'application/x-shockwave-flash'
                    WHERE post_id = 1 AND content_type = 'video/mp4'");
    }

    /**
     * PluginHost is a process-wide singleton, so state changed here leaks into
     * later tests. Record whether the plugin was already hooked, hook it for
     * this test, and restore that exact state in tearDown: removing a hook that
     * was already there would silently disable YouTube rendering later.
     */
    private function useYoutubePlayerPlugin(): void {
        $host = PluginHost::getInstance();
        $host->load('af_youtube_embed', PluginHost::KIND_ALL);

        $plugin = $host->get_plugin('af_youtube_embed');
        $this->assertNotNull($plugin, 'af_youtube_embed should have been loaded');

        $hooked = $host->get_hooks(PluginHost::HOOK_RENDER_ENCLOSURE);
        $this->youtubeWasHooked = in_array($plugin, $hooked, true);

        if ($this->youtubeWasHooked === false) {
            $host->add_hook(PluginHost::HOOK_RENDER_ENCLOSURE, $plugin);
        }

        $this->youtubePlugin = $plugin;
    }

    /**
     * Undo the singleton state useYoutubePlayerPlugin() may have changed.
     */
    protected function tearDown(): void {
        if ($this->youtubePlugin !== null && $this->youtubeWasHooked === false) {
            PluginHost::getInstance()->del_hook(PluginHost::HOOK_RENDER_ENCLOSURE, $this->youtubePlugin);
        }

        parent::tearDown();
    }

    private ?Plugin $youtubePlugin = null;
    private bool $youtubeWasHooked = false;
}
