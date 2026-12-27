<?php

use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../classes/Plugin.php';
require_once __DIR__ . '/../../plugins/google_news_image/init.php';

#[Group('mocked')]
final class GoogleNewsImagePluginTest extends TestCase {

	public function test_item_links_are_recognised(): void {
		$this->assertTrue(Google_News_Image::isGoogleNewsItem(
			'https://news.google.com/rss/articles/CBMiogFBVV95cUxNZw?oc=5'));
		$this->assertTrue(Google_News_Image::isGoogleNewsItem(
			'https://news.google.com/rss/articles/CBMiogFBVV95cUxNZw/'));
	}

	public function test_publisher_and_search_links_are_not_items(): void {
		$this->assertFalse(Google_News_Image::isGoogleNewsItem('https://www.defense.gov/story/1'));
		$this->assertFalse(Google_News_Image::isGoogleNewsItem('https://news.google.com/rss/search?q=x'));
		$this->assertFalse(Google_News_Image::isGoogleNewsItem('https://news.google.com./rss/articles/x'));
	}

	public function test_item_id_is_extracted(): void {
		$this->assertSame('CBMiogFBVV95cUxNZw', Google_News_Image::itemId(
			'https://news.google.com/rss/articles/CBMiogFBVV95cUxNZw?oc=5&hl=en-US'));
	}

	public function test_item_id_is_empty_for_other_links(): void {
		$this->assertSame('', Google_News_Image::itemId('https://www.defense.gov/story/1'));
	}

	public function test_locale_follows_the_item_link(): void {
		$this->assertSame('GB:en', Google_News_Image::locale(
			'https://news.google.com/rss/articles/x?hl=en-GB&gl=GB&ceid=GB:en'));
		$this->assertSame('ID:id', Google_News_Image::locale(
			'https://news.google.com/rss/articles/x?hl=id&gl=id&ceid=ID:id'));
	}

	public function test_locale_falls_back_to_united_states_english(): void {
		$this->assertSame('US:en', Google_News_Image::locale('https://news.google.com/rss/articles/x'));
	}
}
