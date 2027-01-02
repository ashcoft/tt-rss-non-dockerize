<?php
/** @group integration */
final class HeadlinePageSizeIntegrationTest extends DbTestCase {

    private const UID = 1;

    protected function tearDown(): void {
        Prefs::set(Prefs::_DEFAULT_VIEW_LIMIT, Feeds::HEADLINE_PAGE_SIZE_DEFAULT, self::UID, null);

        parent::tearDown();
    }

    // ── Defaults ──

    public function test_returns_the_default_when_nothing_is_set(): void {
        $this->assertSame(Feeds::HEADLINE_PAGE_SIZE_DEFAULT, Feeds::headline_page_size(self::UID, null));
    }

    // ── Preference ──

    public function test_honours_the_user_preference(): void {
        Prefs::set(Prefs::_DEFAULT_VIEW_LIMIT, 50, self::UID, null);

        $this->assertSame(50, Feeds::headline_page_size(self::UID, null));
    }

    // ── Bounds ──

    public function test_raises_a_preference_below_the_floor(): void {
        Prefs::set(Prefs::_DEFAULT_VIEW_LIMIT, 3, self::UID, null);

        $this->assertSame(Feeds::HEADLINE_PAGE_SIZE_MIN, Feeds::headline_page_size(self::UID, null));
    }

    public function test_lowers_a_preference_above_the_ceiling(): void {
        Prefs::set(Prefs::_DEFAULT_VIEW_LIMIT, 5000, self::UID, null);

        $this->assertSame(Feeds::HEADLINE_PAGE_SIZE_MAX, Feeds::headline_page_size(self::UID, null));
    }

    public function test_zero_falls_back_to_the_default(): void {
        Prefs::set(Prefs::_DEFAULT_VIEW_LIMIT, 0, self::UID, null);

        $this->assertSame(Feeds::HEADLINE_PAGE_SIZE_DEFAULT, Feeds::headline_page_size(self::UID, null));
    }
}
