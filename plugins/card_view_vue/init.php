<?php
class Card_View_Vue extends Plugin {

    function about() {
        return array(1.0,
            "Vue-native card view for combined mode",
            "OpenHands");
    }

    function api_version() {
        return 2;
    }

    function get_css() {
        return file_get_contents(__DIR__ . "/init.css");
    }

    function get_js() {
        return file_get_contents(__DIR__ . "/init.js");
    }
}
