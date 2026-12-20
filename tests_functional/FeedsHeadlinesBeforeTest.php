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

    /** PluginHost instance that was installed before the test, if any. */
    private mixed $previous_host = null;

    /**
     * A PluginHost without its constructor: it opens a database handle, which
     * the hook machinery itself never needs.
     */
    private function install_host_without_db(): PluginHost {
        $instance = new ReflectionProperty(PluginHost::class, 'instance');
        $this->previous_host = $instance->getValue();
        $host = (new ReflectionClass(PluginHost::class))->newInstanceWithoutConstructor();
        $instance->setValue(null, $host);

        return $host;
    }

    private function restore_host(): void {
        $instance = new ReflectionProperty(PluginHost::class, 'instance');
        $instance->setValue(null, $this->previous_host);
    }

    public function test_collects_plugin_markup_on_the_first_page(): void {
        $plugin = new class extends Plugin {
            // Skip Plugin::__construct(), which opens a database handle too.
            public function __construct() {}

            public function init($host) {}

            public function about() {
                return [1.0, 'fixture', 'Test fixture', 'Tests', false];
            }

            public function hook_headlines_before($feed, $cat_view, $qfh_ret) {
                return '<div class="plugin-banner">banner</div>';
            }
        };

        $this->install_host_without_db();
        PluginHost::getInstance()->add_hook(PluginHost::HOOK_HEADLINES_BEFORE, $plugin);

        try {
            $this->assertSame(
                '<div class="plugin-banner">banner</div>',
                Feeds::headlines_before(1, false, null, true)
            );
        } finally {
            $this->restore_host();
        }
    }

    public function test_later_pages_do_not_repeat_the_markup(): void {
        $this->assertSame('', Feeds::headlines_before(1, false, null, false));
    }
}
