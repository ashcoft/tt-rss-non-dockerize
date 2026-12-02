<?php
class Af_Zz_Pause_Bg extends Plugin {
	function about() {
		return array(1.0,
			"Pause HTML5 videos when in background",
			"fox");
	}

	function init($host) {

	}

	function get_js() {
		return file_get_contents(__DIR__ . "/init.js");
	}

	function api_version() {
		return 2;
	}

}
