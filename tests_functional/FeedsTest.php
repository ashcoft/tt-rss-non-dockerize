<?php
use PHPUnit\Framework\TestCase;

final class FeedsTest extends TestCase {

    protected function setUp(): void {
        $_SESSION['uid'] = 1;
    }

    protected function tearDown(): void {
        unset($_SESSION['uid']);
    }

    public function test_titles_of_feeds_found_on_a_page_have_no_tags(): void {
        $feeds = (new ReflectionMethod(Feeds::class, '_get_feeds_from_html'))->invoke(null, 'https://example.com/',
            '<html><head><link rel="alternate" type="application/rss+xml" title="&lt;img src=x onerror=y&gt;News" href="/feed"></head></html>');

        $this->assertSame(['https://example.com/feed' => 'News'], $feeds);
    }

    /**
     * A page that advertises no feed is probed on its origin: teknologi.id serves
     * its feed at /rss without a <link rel="alternate"> in the page.
     */
    /** @return array<int, string> */
    private static function probeCandidates(string $url): array {
        /** @var array<int, string> $candidates */
        $candidates = (new ReflectionMethod(Feeds::class, '_feed_probe_candidates'))->invoke(null, $url);

        return $candidates;
    }

    public function test_feed_probe_candidates_use_the_page_origin(): void {
        $this->assertSame(
            ['https://teknologi.id/feed', 'https://teknologi.id/rss', 'https://teknologi.id/feed.xml'],
            self::probeCandidates('https://teknologi.id/')
        );
    }

    public function test_feed_probe_candidates_keep_the_port_and_drop_the_path(): void {
        $this->assertSame(
            ['http://localhost:8080/feed', 'http://localhost:8080/rss', 'http://localhost:8080/feed.xml'],
            self::probeCandidates('http://localhost:8080/blog/post?utm_source=x')
        );
    }

    public function test_feed_probe_candidates_reject_a_url_without_a_host(): void {
        $this->assertSame([], self::probeCandidates('not a url'));
        $this->assertSame([], self::probeCandidates('ftp://example.com/'));
    }

    private static function sameOrigin(string $a, string $b): bool {
        return (bool)(new ReflectionMethod(Feeds::class, '_is_same_origin'))->invoke(null, $a, $b);
    }

    public function test_feed_probe_candidates_stay_on_the_page_origin_only(): void {
        // The credentials a user typed belong to the origin they typed.
        $this->assertTrue(self::sameOrigin('https://example.com/a', 'https://example.com/feed'));
        $this->assertFalse(self::sameOrigin('https://example.com/', 'https://www.example.com/'));
        $this->assertFalse(self::sameOrigin('https://example.com/', 'http://example.com/'));
        $this->assertFalse(self::sameOrigin('https://example.com/', 'https://example.com:8443/'));
    }

    /**
     * Test _get_title for all special feed IDs that return hardcoded strings.
     * These do not require a database connection.
     */
    public function test_get_title_special_feeds(): void {
        $this->assertEquals(
            __("Starred articles"),
            Feeds::_get_title(Feeds::FEED_STARRED, $_SESSION['uid'])
        );
        $this->assertEquals(
            __("Published articles"),
            Feeds::_get_title(Feeds::FEED_PUBLISHED, $_SESSION['uid'])
        );
        $this->assertEquals(
            __("Fresh articles"),
            Feeds::_get_title(Feeds::FEED_FRESH, $_SESSION['uid'])
        );
        $this->assertEquals(
            __("All articles"),
            Feeds::_get_title(Feeds::FEED_ALL, $_SESSION['uid'])
        );
        $this->assertEquals(
            __("Archived articles"),
            Feeds::_get_title(Feeds::FEED_ARCHIVED, $_SESSION['uid'])
        );
        $this->assertEquals(
            __("Recently read"),
            Feeds::_get_title(Feeds::FEED_RECENTLY_READ, $_SESSION['uid'])
        );
    }

    /**
     * Test _get_title for the error feed ID.
     * FEED_ERROR (-7) is < 0 and >= LABEL_BASE_INDEX, so it falls through
     * to the final else branch which returns the id as a string.
     */
    public function test_get_title_error_feed(): void {
        $this->assertEquals(
            "-7",
            Feeds::_get_title(Feeds::FEED_ERROR, $_SESSION['uid'])
        );
    }

    /**
     * Test _get_title with a non-numeric string id falls through to the
     * final else branch.
     */
    public function test_get_title_non_numeric_id(): void {
        $this->assertEquals(
            "some-string-id",
            Feeds::_get_title("some-string-id", $_SESSION['uid'])
        );
    }

    /**
     * A malformed interval must be rejected, not silently read as the
     * default interval (key 0). filter_var() returns false for these, which a
     * loose in_array() would match against 0.
     */
    public function test_validate_update_interval_rejects_malformed(): void {
        foreach (['abc', '60.5', '', '0x1E', '60abc', []] as $malformed) {
            $this->assertFalse(
                Feeds::validateUpdateInterval($malformed),
                "malformed interval " . var_export($malformed, true) . " must be rejected"
            );
        }
    }

    /** Surrounding whitespace is tolerated, as filter_var() strips it. */
    public function test_validate_update_interval_tolerates_whitespace(): void {
        $this->assertSame(60, Feeds::validateUpdateInterval(' 60 '));
    }

    /** A well-formed but disallowed interval is rejected too. */
    public function test_validate_update_interval_rejects_unknown(): void {
        $this->assertFalse(Feeds::validateUpdateInterval(9000));
        $this->assertFalse(Feeds::validateUpdateInterval('9000'));
    }

    /** The allowed intervals (including the 0 default) are accepted. */
    public function test_validate_update_interval_accepts_allowed(): void {
        foreach (array_keys(Feeds::_get_update_intervals()) as $allowed) {
            $this->assertSame(
                $allowed,
                Feeds::validateUpdateInterval($allowed),
                "allowed interval $allowed must be accepted"
            );
            $this->assertSame($allowed, Feeds::validateUpdateInterval((string)$allowed));
        }
    }

    /** Interval keys are shared by both helpers, so the default is key 0. */
    public function test_update_intervals_include_default_only_when_requested(): void {
        $this->assertArrayHasKey(0, Feeds::_get_update_intervals());
        $this->assertArrayNotHasKey(0, Feeds::_get_update_intervals(with_default: false));
    }
    public function test_decrypt_feed_pass(): void {
        Config::set(Config::ENCRYPTION_KEY, bin2hex(Crypt::generate_key()));

        try {
            $this->assertSame('secret', Feeds::decrypt_feed_pass(base64_encode(serialize(Crypt::encrypt_string('secret')))));
            $this->assertSame('plain', Feeds::decrypt_feed_pass('plain'));

            // serialized data which isn't an encrypted object is a plaintext password
            foreach (['b:1;', serialize(new ArrayObject([]))] as $data)
                $this->assertSame(base64_encode($data), Feeds::decrypt_feed_pass(base64_encode($data)));

            // encrypted objects made up by the user
            foreach (['unsupported', 'xchacha20poly1305_ietf'] as $algo)
                foreach (['short', str_repeat('n', 24)] as $nonce)
                    $this->assertSame('', Feeds::decrypt_feed_pass(base64_encode(serialize(['algo' => $algo, 'nonce' => $nonce, 'payload' => str_repeat('p', 40)]))));
        } finally {
            Config::set(Config::ENCRYPTION_KEY, '');
        }
    }
}
