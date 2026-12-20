<?php
use PHPUnit\Framework\TestCase;

/**
 * HOOK_HEADLINES_BEFORE: plugins render markup above the headline list.
 *
 * The output used to be concatenated onto the row array inside Feeds::view(),
 * which is an array-to-string conversion on PHP 8 and was then overwritten by
 * the rows. It is collected separately now, and only the first page carries it.
 */
final class FeedsHeadlinesBeforeTest extends TestCase {

    public function test_collects_plugin_markup_on_the_first_page(): void {
        $plugin = new class extends Plugin {
            // Skip Plugin::__construct(), which opens a database handle the
            // hook itself never needs.
            public function __construct() {}

            public function init($host) {}

            public function about() {
                return [1.0, 'fixture', 'Test fixture', 'Tests', false];
            }

            public function hook_headlines_before($feed, $cat_view, $qfh_ret) {
                return '<div class="plugin-banner">banner</div>';
            }
        };

        PluginHost::getInstance()->add_hook(PluginHost::HOOK_HEADLINES_BEFORE, $plugin);

        try {
            $this->assertSame(
                '<div class="plugin-banner">banner</div>',
                Feeds::headlines_before(1, false, null, true)
            );
        } finally {
            $this->forgetHeadlinesBeforeHook();
        }
    }

    public function test_later_pages_do_not_repeat_the_markup(): void {
        $this->assertSame('', Feeds::headlines_before(1, false, null, false));
    }

    private function forgetHeadlinesBeforeHook(): void {
        $host = PluginHost::getInstance();
        $property = new ReflectionProperty(PluginHost::class, 'hooks');
        $hooks = $property->getValue($host);
        unset($hooks[PluginHost::HOOK_HEADLINES_BEFORE]);
        $property->setValue($host, $hooks);
    }
}
