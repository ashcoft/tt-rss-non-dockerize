<?php

/**
 * Give Google News items the publisher's preview image.
 *
 * A Google News item is a title and a link to news.google.com/rss/articles/… with no
 * media tag, enclosure or image of its own. Its item page cannot stand in either:
 * the og:image there is one brand tile shared by every story. That page does carry
 * the signature and timestamp that resolve the publisher URL, and the publisher
 * page has the picture.
 *
 * Enable in Preferences → Plugins, or list google_news_image in TTRSS_PLUGINS.
 */
class Google_News_Image extends Plugin {

	private const LOOKUP_URL = "https://news.google.com/_/DotsSplashUi/data/batchexecute";

	/** Item pages run ~600 KB each, so a single update pass probes only this many
	 *  articles; later passes pick up the rest. */
	private const MAX_LOOKUPS = 10;

	private const MAX_PAGE_BYTES = 2097152;

	private static int $lookups = 0;

	function about() {
		return [null,
			"Use the publisher's preview image for Google News items",
			"ashcoft",
			false];
	}

	function api_version() {
		return 2;
	}

	function init($host) {
		$host->add_hook($host::HOOK_ARTICLE_FILTER, $this);
	}

	function hook_article_filter($article) {
		$link = (string)($article["link"] ?? "");

		if (self::itemId($link) === "") {
			return $article;
		}

		// What the aggregator advertises as its own preview is one tile shared by
		// every item, so drop it instead of showing the same picture on each card.
		// The entry does not exist in the database yet, so dropping it here suffices.
		$enclosures = array_values(array_filter($article["enclosures"] ?? [],
			fn(FeedEnclosure $enc): bool => self::isGoogleImage($enc->link) === false));

		$article["enclosures"] = $enclosures;

		if (self::hasImage($enclosures) === true || self::$lookups >= self::MAX_LOOKUPS) {
			return $article;
		}

		self::$lookups++;

		$image = $this->imageFor($link);

		if ($image === "") {
			return $article;
		}

		$enclosure = new FeedEnclosure();
		$enclosure->link = $image;
		$type = UrlHelper::guessContentTypeFromUrl($image);
			$enclosure->type = ($type !== "" && $type !== false) ? $type : "image/generic";
		$enclosure->length = "0";
		$enclosure->width = "0";
		$enclosure->height = "0";

		$article["enclosures"][] = $enclosure;

		return $article;
	}

	private function imageFor(string $link): string {
		[$html] = UrlHelper::fetchWithState([
			"url" => $link,
			"max_size" => self::MAX_PAGE_BYTES,
			"timeout" => 8,
			"strict_private_ip" => true,
		]);

		if (is_string($html) === false || $html === "") {
			return "";
		}

		$publisher = self::publisherUrl($html, $link);

		if ($publisher !== "") {
			$image = Article::fetchRemoteImage($publisher, true);

			if ($image !== "") {
				return $image;
			}
		}

		// No signature to look up, or the publisher page answered the item link
		// directly through a redirect: whatever page arrived is worth reading.
		$image = ArticleImage::extract($html, $link);

		return self::isGoogleImage($image) === true ? "" : $image;
	}

	/**
	 * Publisher URL behind a Google News item id.
	 *
	 * The id alone is opaque: the item page carries the signature and timestamp the
	 * lookup endpoint requires.
	 */
	private static function publisherUrl(string $html, string $link): string {
		$id = self::itemId($link);

		preg_match('/data-n-a-sg="([^"]+)"/', $html, $signature);
		preg_match('/data-n-a-ts="(\d+)"/', $html, $stamp);

		if ($id === "" || ($signature[1] ?? "") === "" || ($stamp[1] ?? "") === "") {
			return "";
		}

		$request = [
			"garturlreq", [
				["X", "X", ["X", "X"], null, null, 1, 1, self::locale($link), null, 1, null, null, null, null, null, 0, 1],
				"X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0],
			$id, (int)$stamp[1], $signature[1]];

		[$body] = UrlHelper::fetchWithState([
			"url" => self::LOOKUP_URL,
			"post_query" => ["f.req" => (string)json_encode([[["Fbv4je", json_encode($request), null, "generic"]]])],
			"max_size" => self::MAX_PAGE_BYTES,
			"timeout" => 10,
			"http_accept" => "*/*",
			"strict_private_ip" => true,
		]);

		if (is_string($body) === false) {
			return "";
		}

		// The endpoint answers with an XSSI prefix and a frame list; the publisher
		// URL is the second element of a JSON string in the first frame.
		$frames = json_decode((string)preg_replace('/^\)\]\}\'\s*/', "", $body), true);
		$answer = is_array($frames) === true && is_string($frames[0][2] ?? null) === true ? json_decode($frames[0][2], true) : null;
		$target = is_array($answer) === true ? (string)($answer[1] ?? "") : "";

		if ($target === "" || UrlHelper::validate($target, true) === false) {
			return "";
		}

		return UrlHelper::has_disallowed_ip($target, true, false) === true ? "" : $target;
	}

	/** Whether the URL is served by Google itself rather than by a publisher. */
	private static function isGoogleImage(string $url): bool {
		$host = strtolower((string)parse_url($url, PHP_URL_HOST));

		return $host === "news.google.com" || str_ends_with($host, ".googleusercontent.com");
	}

	/** @param array<int, FeedEnclosure> $enclosures */
	private static function hasImage(array $enclosures): bool {
		foreach ($enclosures as $enclosure) {
			$type = $enclosure->type;
			if ($type === "" || $type === null) {
				$type = UrlHelper::guessContentTypeFromUrl($enclosure->link);
			}

			if (str_starts_with($type, "image/") === true) {
				return true;
			}
		}

		return false;
	}

	public static function isGoogleNewsItem(string $url): bool {
		$path = (string)parse_url($url, PHP_URL_PATH);

		return strtolower((string)parse_url($url, PHP_URL_HOST)) === "news.google.com"
			&& str_starts_with($path, "/rss/articles/");
	}

	public static function itemId(string $url): string {
		if (self::isGoogleNewsItem($url) === false) {
			return "";
		}

		$id = basename(rtrim((string)parse_url($url, PHP_URL_PATH), "/"));

		return $id === "." || $id === "" ? "" : $id;
	}

	/** Language and region the lookup expects, taken from the item link when set. */
	public static function locale(string $url): string {
		parse_str((string)parse_url($url, PHP_URL_QUERY), $query);

		$region = strtoupper((string)($query["gl"] ?? ""));
		$language = explode("-", (string)($query["hl"] ?? ""))[0];

		return ($region !== "" ? $region : "US") . ":" . ($language !== "" ? $language : "en");
	}
}
