<?php
class Af_GoodShowSir extends Plugin {

	function about() {
		return array(1.0,
			"Fix image url in goodshowsir.co.uk RSS feed",
			"fox");
	}

	function init($host) {
		$host->add_hook($host::HOOK_ARTICLE_FILTER, $this);
	}

	function hook_article_filter($article) {

		$doc = new DOMDocument();

		$found = false;

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (!empty($article["content"]) && @$doc->loadHTML('<?xml encoding="UTF-8">' . $article["content"])) {

			$xpath = new DOMXpath($doc);
			$images = $xpath->query('(//img[contains(@src, \'goodshowsir.co.uk\')])');

			foreach ($images as $img) {
				$src = $img->getAttribute("src");

				$tmp = trim($src);
				$tmp = preg_replace("/^(?:%20)+|(?:%20)+$/", "", $tmp);

				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				if ($tmp != $src) {
					$img->setAttribute("src", $tmp);

					$found = true;
				}
			}
		}

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($found) {
			$article["content"] = $doc->saveXML();
		}

		return $article;

	}


	function api_version() {
		return 2;
	}

}
?>
