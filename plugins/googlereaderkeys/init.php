<?php
class GoogleReaderKeys extends Plugin {

	function about() {
		return array(1.0,
			"Keyboard hotkeys emulate Google Reader",
			"markwaters");
	}

	function init($host) {
		$host->add_hook($host::HOOK_HOTKEY_MAP, $this);
	}

	function hook_hotkey_map($hotkeys) {

		$hotkeys["j"]		= "next_article_noscroll";
		$hotkeys["k"]		= "prev_article_noscroll";
		$hotkeys["J"]		= "next_unread_feed";
		$hotkeys["K"]		= "prev_unread_feed";
		$hotkeys["N"]		= "next_feed";
		$hotkeys["P"]		= "prev_feed";
		$hotkeys["v"]		= "open_in_new_window";
		$hotkeys["r"]		= "feed_refresh";
		$hotkeys["m"]		= "toggle_unread";
		$hotkeys["o"]		= "toggle_expand";
		$hotkeys["(13)|Enter"]	= "toggle_expand";
		$hotkeys["?"]		= "help_dialog";
		$hotkeys[" |Space"]	= "next_article_noscroll";
		$hotkeys["(38)|Up"]	= "article_scroll_up";
		$hotkeys["(40)|Down"]	= "article_scroll_down";

		return $hotkeys;
	}

	function api_version() {
		return 2;
	}

}
