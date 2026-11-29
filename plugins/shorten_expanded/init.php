<?php
class Shorten_Expanded extends Plugin {

	function about() {
		return [null,
			"Shorten overly long articles in CDM/expanded",
			"fox"];
	}

	function init($host) {

	}

	function api_version() {
		return 2;
	}

	function get_css() {
		return file_get_contents(__DIR__ . "/init.css");
	}


}
