<?php
class Card_View_Vue extends Plugin { // NOSONAR -- tt-rss derives the plugin name from the directory

    public function init($host): void {
        // Required by Plugin; this plugin only ships CSS/JS.
    }

    public function about() {
        return array(1.0,
            "Vue-native card view for combined mode",
            "OpenHands");
    }

    public function api_version() {
        return 2;
    }

    public function get_css() {
        return (string) file_get_contents(__DIR__ . "/init.css");
    }

    public function get_js() {
        return (string) file_get_contents(__DIR__ . "/init.js");
    }
}
