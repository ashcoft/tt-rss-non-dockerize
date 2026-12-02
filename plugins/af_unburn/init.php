<?php
class Af_Unburn extends Plugin {

	function about() {
		return array(null,
			"Resolves feedburner and similar feed redirector URLs (requires CURL)",
			"fox");
	}

	function flags() {
		return array("needs_curl" => true);
	}

	function init($host) {
		$host->add_hook($host::HOOK_ARTICLE_FILTER, $this);
	}

	function hook_article_filter($article) {
		$owner_uid = $article["owner_uid"];

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (!function_exists("curl_init") || ini_get("open_basedir"))
			return $article;

		if ((strpos($article["link"], "feedproxy.google.com") !== false ||
		  		strpos($article["link"], "/~r/") !== false ||
				strpos($article["link"], "feedsportal.com") !== false)) {

				$url = UrlHelper::validate($article["link"], true);
				$real_url = false;

                                // phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
                                if ($url && UrlHelper::fetch(["url" => $url, "timeout" => 5, "max_size" => 4096]) !== false) {
                                        $real_url = UrlHelper::$fetch_effective_url;
                                }

				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				if ($real_url) {
					/* remove the rest of it */

					$query = parse_url($real_url, PHP_URL_QUERY);

					// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
					if ($query && strpos($query, "utm_source") !== false) {
						$args = array();
						parse_str($query, $args);

						foreach (array("utm_source", "utm_medium", "utm_campaign") as $param) {
							// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
							if (isset($args[$param])) unset($args[$param]);
						}

						$new_query = http_build_query($args);

						// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
						if ($new_query != $query) {
							$real_url = str_replace("?$query", "?$new_query", $real_url);
						}
					}

					$real_url = preg_replace("/\?$/", "", $real_url);

					$article["link"] = $real_url;
				}
		}

		return $article;
	}

	function api_version() {
		return 2;
	}

}
