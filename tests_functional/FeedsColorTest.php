<?php

use PHPUnit\Framework\TestCase;

final class FeedsColorTest extends TestCase {

    public function test_color_of_uses_utf8_bytes(): void {
        $this->assertSame('#1cd7d7', Feeds::_color_of('Café'));
        $this->assertSame('#f36b14', Feeds::_color_of('Fresh articles'));
        $this->assertSame(Feeds::_color_of('News'), Feeds::_color_of('News'));
    }

    public function test_get_bg_color_uses_the_favicon_color(): void {
        $this->assertSame('rgba(255,0,0,0.3)', Feeds::get_bg_color('Café', '#ff0000'));
    }

    public function test_get_bg_color_falls_back_to_the_name_hash(): void {
        $this->assertSame('rgba(28,215,215,0.3)', Feeds::get_bg_color('Café'));
        $this->assertSame('rgba(28,215,215,0.3)', Feeds::get_bg_color('Café', 'fail'));
    }
}
