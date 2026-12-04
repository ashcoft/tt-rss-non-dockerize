<?php
// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
if (file_exists(__DIR__ . "/vendor/autoload.php")) {
        require_once __DIR__ . "/vendor/autoload.php";
}

use \Jenssegers\ImageHash\Implementations\PerceptualHash;
use \Jenssegers\ImageHash\ImageHash;

class Af_Img_Phash extends Plugin {

	/** @var PluginHost $host */
	private $host;

	/** @var int */
	private $default_similarity = 5;

	/** @var int (days) */
	private $data_max_age = 30;

	/** @var DiskCache $cache */
	private $cache;

	/** @var array<string, bool> per-request memo of is_phash_duplicate() results */
	private $dupe_memo = [];

	/** @var bool True when the jenssegers/imagehash dependency is available. */
	private $available = false;

	/** @var bool True when the missing-dependency warning has been emitted once. */
	private static $warned = false;

	function about() {
		return array(null,
			"Filter duplicate images using perceptual hashing (requires GD/Imagick)",
			"fox",
			false,
			"https://github.com/tt-rss/tt-rss-plugin-perceptual-image-hash");
	}

	function get_js() {
		return file_get_contents(__DIR__ . "/init.js");
	}

	function get_css() {
		return file_get_contents(__DIR__ . "/init.css");
	}

	function save() : void {
		$similarity = (int) $_POST["similarity"];

		$enable_globally = checkbox_to_sql_bool($_POST["phash_enable_globally"]);

		if ($similarity < 0) $similarity = 0;
		if ($similarity > 64) $similarity = 64;

		$this->host->set($this, "similarity", $similarity);
		$this->host->set($this, "enable_globally", $enable_globally);

		echo $this->__("Data saved.");
	}

	function init($host) {
		$this->host = $host;
		$this->cache = DiskCache::instance("images");

		$migrations = new Db_Migrations();
		$migrations->initialize_for_plugin($this);

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($migrations->migrate()) {
			// Check if the ImageHash dependency is available; skip hooks that
			// need it if not, so the plugin doesn't spam the event log.
			$this->available = class_exists(\Jenssegers\ImageHash\Implementations\PerceptualHash::class);

			if (!$this->available) {
				if (!self::$warned) {
					trigger_error($this->__("af_img_phash: jenssegers/imagehash not installed; run composer install in plugins/af_img_phash"), E_USER_WARNING);
					self::$warned = true;
				}
			} else {
				$host->add_hook($host::HOOK_ARTICLE_FILTER, $this, 100);
				$host->add_hook($host::HOOK_RENDER_ARTICLE, $this, 100);
				$host->add_hook($host::HOOK_RENDER_ARTICLE_CDM, $this, 100);
				$host->add_hook($host::HOOK_RENDER_ARTICLE_API, $this, 100);
				$host->add_hook($host::HOOK_ARTICLE_IMAGE, $this, 100);
			}
			$host->add_hook($host::HOOK_PREFS_TAB, $this);
			$host->add_hook($host::HOOK_PREFS_EDIT_FEED, $this);
			$host->add_hook($host::HOOK_PREFS_SAVE_FEED, $this);
			$host->add_hook($host::HOOK_HOUSE_KEEPING, $this);
		}
	}

	function hook_prefs_tab($args) {
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($args != "prefFeeds") return;

		?>
		<div class="plugin-prefs-pane"
			title="<i class='material-icons'>photo</i> <?= $this->__( 'Filter similar images (af_img_phash)') ?>">

			<?php
			$similarity = (int) $this->host->get($this, "similarity", $this->default_similarity);
			$enable_globally = $this->host->get($this, "enable_globally");

			?>
			<form>

				<?= \Controls\pluginhandler_tags($this, "save") ?>

				

				<fieldset>
					<label><?= $this->__( "Maximum Hamming distance:") ?></label>
					<input type="number"
						placeholder='5' required='1' name='similarity' id='phash_img_similarity' value='<?= $similarity ?>'>

					<div class="plugin-tooltip">
					<?= $this->__( "Lower Hamming distance value indicates images being more similar.") ?>
					</div>
				</fieldset>

				<fieldset class='narrow'>
					<label class='checkbox'>
						<?= \Controls\checkbox_tag("phash_enable_globally", $enable_globally) ?>
						<?= $this->__( "Enable for all feeds") ?>
					</label>
				</fieldset>

				<hr/>
				<?= \Controls\submit_tag($this->__( "Save")) ?>

			</form>

			<?php
			$enabled_feeds = $this->filter_unknown_feeds(
				$this->host->get_array($this, "enabled_feeds"));

			$this->host->set($this, "enabled_feeds", $enabled_feeds);

			if (count($enabled_feeds) > 0) { ?>
				<hr/>
				<h3><?= __("Currently enabled for (click to edit):") ?></h3>

				<ul class='panel panel-scrollable list list-unstyled'>
				<?php foreach ($enabled_feeds as $f) { ?>
					<li><i class='material-icons'>rss_feed</i> <a href='#' data-feed-edit="<?= $f ?>">
						<?= htmlspecialchars(Feeds::_get_title($f, $_SESSION["uid"])) ?></a></li>
				<?php } ?>
				</ul>
			<?php	} ?>
		</div>
		<?php
	}

	function hook_prefs_edit_feed($feed_id) {
		$enabled_feeds = $this->host->get_array($this, "enabled_feeds");
		?>
		<header><?= $this->__( "Similar images") ?></header>
		<section>
			<fieldset>
				<label class='checkbox'>
					<?= \Controls\checkbox_tag("phash_similarity_enabled", in_array($feed_id, $enabled_feeds)) ?>
					<?= $this->__( 'Filter similar images') ?></label>
			</fieldset>
		</section>
		<?php
	}

	function hook_prefs_save_feed($feed_id) {
		$enabled_feeds = $this->host->get_array($this, "enabled_feeds");

		$enable = checkbox_to_sql_bool($_POST["phash_similarity_enabled"] ?? "");
		$key = array_search($feed_id, $enabled_feeds);

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($enable) {
			if ($key === false) {
				array_push($enabled_feeds, $feed_id);
			}
		} else {
			if ($key !== false) {
				unset($enabled_feeds[$key]);
			}
		}

		$this->host->set($this, "enabled_feeds", $enabled_feeds);
	}

	private function parse_html(string $content) : \DOMDocument {
                $doc = new \DOMDocument();
                $previous = libxml_use_internal_errors(true);
                $doc->loadHTML('<?xml encoding="utf-8" ?>' . $content, LIBXML_NOERROR | LIBXML_NOWARNING);
                libxml_clear_errors();
                libxml_use_internal_errors($previous);

                return $doc;
        }

        private function query_media(\DOMDocument $doc) {
                $xpath = new \DOMXPath($doc);

                // phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
                return $xpath->query("//img[@src] | //video[@poster]") ?: $xpath->query("//none");
        }

        private function save_html(\DOMDocument $doc) : string {
                $body = $doc->getElementsByTagName("body")->item(0);

                // phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
                if (!$body) {
                        return (string) $doc->saveHTML();
                }

                $html = "";

                foreach ($body->childNodes as $child) {
                        $html .= $doc->saveHTML($child);
                }

                return $html;
        }

        private function create_dupe_link(\DOMDocument $doc, string $uri) : \DOMElement {
		$a = $doc->createElement("a");
		$a->appendChild($doc->createTextNode(truncate_middle($uri, 48, "...")));
		$a->setAttribute("href", $uri);
		$a->setAttribute("target", "_blank");
		$a->setAttribute("rel", "noopener noreferrer");

		return $a;
	}

	private function create_dupe_details(\DOMDocument $doc, string $uri, string $check_uri) : \DOMElement {
		$det = $doc->createElement("details");
		$sum = $doc->createElement("summary");

		$sum->appendChild($this->create_dupe_link($doc, $uri));
		$sum->appendChild($doc->createTextNode(" "));

		$a = $doc->createElement("a");
		$a->setAttribute("href", "#");
		$a->setAttribute("onclick", "Plugins.Af_Img_Phash.showSimilar(this)");
		$a->setAttribute("data-check-url", $check_uri);
		$a->appendChild($doc->createTextNode("(similar)"));

		$sum->appendChild($a);
		$det->appendChild($sum);

		return $det;
	}

	private function rewrite_duplicate(\DOMDocument $doc, \DOMElement $elem, bool $api_mode = false) : void {

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($elem->hasAttribute("src")) {
			$uri = UrlHelper::validate($elem->getAttribute("src"));
			$check_uri = $uri;
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		} else if ($elem->hasAttribute("poster")) {
			$check_uri = UrlHelper::validate($elem->getAttribute("poster"));

			/** @var \DOMElement|null */
			$video_source = $elem->getElementsByTagName("source")->item(0);

			// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
			if ($video_source) {
				$uri = $video_source->getAttribute("src");
			}
		}

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (!empty($check_uri) && !empty($uri)) {

			// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
			if ($api_mode) {
				$a = $this->create_dupe_link($doc, $uri);

				$elem->parentNode->replaceChild($a, $elem);
			} else {
				$det = $this->create_dupe_details($doc, $uri, $check_uri);

				$elem->parentNode->replaceChild($det, $elem);
				$det->appendChild($elem);
			}
		}
	}

	function hook_article_filter($article) {

		$enable_globally = $this->host->get($this, "enable_globally");

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (!$enable_globally) {
			// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
			if (!in_array($article["feed"]["id"],
					$this->host->get_array($this, "enabled_feeds"))) {

				return $article;
			}
		}

		$owner_uid = $article["owner_uid"];
		$article_guid = $article["guid_hashed"];

		$doc = !empty($article["content"])
			// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
			? $this->parse_html($article["content"])
			: null;

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($doc) {
			$imgs = $this->query_media($doc);

			foreach ($imgs as $img) {

				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				$src = $img->localName == "video" ? $img->getAttribute("poster") : $img->getAttribute("src");
				$src = UrlHelper::validate(UrlHelper::rewrite_relative($article["link"], $src));
				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				if (!$src) continue;

				Debug::log("phash: checking $src", Debug::LOG_VERBOSE);

				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				if (!$this->process_image_url($src, $article_guid, $owner_uid)) {
					return $article;
				}
			}
		}

		// also hash image enclosures
		foreach ($article["enclosures"] as $enc) {
			if (stripos($enc->type, "image/") === false) continue;

			$src = UrlHelper::validate($enc->link);
			if (!$src) continue;

			Debug::log("phash: checking enclosure $src", Debug::LOG_VERBOSE);

			if (!$this->process_image_url($src, $article_guid, $owner_uid)) {
				return $article;
			}
		}

		return $article;
	}

	/**
	 * Download, hash, and store a single image URL in the phash database.
	 * @return bool false if cache is not writable (caller should abort processing)
	 */
	private function process_image_url(string $src, string $article_guid, int $owner_uid): bool {

		$sth = $this->pdo->prepare("SELECT id FROM ttrss_plugin_img_phash_urls WHERE
			owner_uid = ? AND url = ? LIMIT 1");
		$sth->execute([$owner_uid, $src]);

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($sth->fetch()) {
			Debug::log("phash: url already stored, not processing", Debug::LOG_VERBOSE);
			return true;
		}

		Debug::log("phash: probing content type...", Debug::LOG_VERBOSE);

		$content_type = $this->get_content_type($src);

		Debug::log("phash: content type: $content_type", Debug::LOG_VERBOSE);

		if (strpos($content_type, "image/") === FALSE) {
			Debug::log("phash: received content type is not an image, marking as processed and skipping.", Debug::LOG_VERBOSE);

			$sth = $this->pdo->prepare("INSERT INTO
						ttrss_plugin_img_phash_urls (url, article_guid, owner_uid, phash) VALUES
						(?, ?, ?, ?)");
			$sth->execute([$src, $article_guid, $owner_uid, '-1']);
			return true;
		}

		$cached_file = sha1($src);
		$cached_file_flag = "$cached_file.phash-flag";

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (!$this->cache->is_writable()) {
			Debug::log("phash: cache directory is not writable", Debug::LOG_VERBOSE);
			return false;
		}

		// check for .flag to prevent repeated failures or create it
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($this->cache->exists($cached_file_flag)) {
			Debug::log("phash: $cached_file_flag exists, looks like we failed on this URL before; skipping.", Debug::LOG_VERBOSE);
			return true;
		} else {
			$this->cache->put($cached_file_flag, "");
		}

		// check for local cache
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (!$this->cache->exists($cached_file)) {
			Debug::log("phash: downloading URL...", Debug::LOG_VERBOSE);

			$data = UrlHelper::fetch(["url" => $src, "max_size" => Config::get(Config::MAX_CACHE_FILE_SIZE)]);

			// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
			if ($data) {
				$this->cache->put($cached_file, $data);
			}
		}

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($this->cache->exists($cached_file)) {
			Debug::log("phash: using local cache...", Debug::LOG_VERBOSE);

			if (!$this->available) {
				Debug::log("phash: ImageHash dependency not available, skipping hash calculation", Debug::LOG_VERBOSE);
				return true;
			}

			$implementation = new PerceptualHash();
			$hasher = new ImageHash($implementation);

			$hash = (string)$hasher->hash($this->cache->get_full_path($cached_file));

			Debug::log("phash: calculated perceptual hash: $hash", Debug::LOG_VERBOSE);

			// we managed to process this image, it should be safe to remove the flag now
			$this->cache->remove($cached_file_flag);

			// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
			if ($hash) {
				// nosemgrep
				$hash = base_convert($hash, 16, 10);

				if (PHP_INT_SIZE > 4) {
					while ($hash > PHP_INT_MAX) {
						// nosemgrep
						$bitstring = base_convert($hash, 10, 2);
						$bitstring = substr($bitstring, 1);

						$hash = base_convert($bitstring, 2, 10);
					}
				}

				$similarity = (int) $this->host->get($this, "similarity", $this->default_similarity);
				$duplicate_of = $this->find_duplicate_of($hash, $article_guid, $owner_uid, $similarity);

				$sth = $this->pdo->prepare("INSERT INTO
					ttrss_plugin_img_phash_urls (url, article_guid, owner_uid, phash, duplicate_of, dupe_similarity) VALUES
					(?, ?, ?, ?, ?, ?)");
				$sth->execute([$src, $article_guid, $owner_uid, $hash, $duplicate_of, $similarity]);
			}
		}

		return true;
	}

	function api_version() {
		return 2;
	}

	/**
	 * @param array<int> $enabled_feeds
	 * @return array<int>
	 * @throws PDOException
	 */
	private function filter_unknown_feeds(array $enabled_feeds) : array {
		$tmp = array();

		foreach ($enabled_feeds as $feed) {

			$sth = $this->pdo->prepare("SELECT id FROM ttrss_feeds WHERE id = ? AND owner_uid = ?");
			$sth->execute([$feed, $_SESSION['uid']]);

			// phpcs:ignore Generic.CodeAnalysis.AssignmentInCondition
			if (($row = $sth->fetch())) {
				array_push($tmp, $feed);
			}
		}

		return $tmp;
	}

	function hook_render_article($article) {
		return $this->_hook_render_article_cdm($article, false);
	}

	function hook_render_article_api($row) {
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		$article = isset($row['headline']) ? $row['headline'] : $row['article'];

		return $this->_hook_render_article_cdm($article, true);
	}

	function hook_article_image($enclosures, $content, $site_url, $article) {
		// fake guid because of further checking in hook_render_article_cdm() which we don't need here
		$article = $this->_hook_render_article_cdm(["guid" => time(), "link" => $site_url, "content" => $content], true);

		return ["", "", $article["content"]];
	}

	/**
	 * Find the oldest similar image within the retention window (oldest wins).
	 * @return ?string guid of the owning article, or null if the oldest match is
	 * the article itself or there is no match
	 */
	private function find_duplicate_of(string $phash, string $article_guid, int $owner_uid, int $similarity): ?string {

		$sth = $this->pdo->prepare("SELECT article_guid FROM ttrss_plugin_img_phash_urls WHERE
			owner_uid = ? AND
			created_at >= ".$this->interval_days($this->data_max_age)." AND
			".$this->bitcount_func($phash)." <= ? ORDER BY created_at LIMIT 1");
		$sth->execute([$owner_uid, $similarity]);

		// phpcs:ignore Generic.CodeAnalysis.AssignmentInCondition
		if ((($row = $sth->fetch()) && $row['article_guid'] != $article_guid)) {
			return $row['article_guid'];
		}

		return null;
	}

	/**
	 * Check if an image URL is a duplicate of one in a different article.
	 */
	private function is_phash_duplicate(string $src, string $article_guid, int $owner_uid, int $similarity): bool {

		$memo_key = "$src|$article_guid";

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (isset($this->dupe_memo[$memo_key])) {
			return $this->dupe_memo[$memo_key];
		}

		$sth = $this->pdo->prepare("SELECT id, article_guid, phash, duplicate_of, dupe_similarity
			FROM ttrss_plugin_img_phash_urls WHERE
			owner_uid = ? AND
			url = ? LIMIT 1");
		$sth->execute([$owner_uid, $src]);

		// phpcs:ignore Generic.CodeAnalysis.AssignmentInCondition
		if ((!($row = $sth->fetch()))) {
			return $this->dupe_memo[$memo_key] = false;
		}

		// URL first seen in a different article
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($row['article_guid'] != $article_guid) {
			return $this->dupe_memo[$memo_key] = true;
		}

		// not an image
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($row['phash'] == -1) {
			return $this->dupe_memo[$memo_key] = false;
		}

		// stored computed result under the current similarity threshold
		if ($row['dupe_similarity'] !== null && (int)$row['dupe_similarity'] === $similarity) {
			return $this->dupe_memo[$memo_key] =
				!empty($row['duplicate_of']) && $row['duplicate_of'] != $article_guid;
		}

		// legacy row or threshold changed: recompute once and store the fresh result
		$duplicate_of = $this->find_duplicate_of($row['phash'], $row['article_guid'], $owner_uid, $similarity);

		$sth = $this->pdo->prepare("UPDATE ttrss_plugin_img_phash_urls
			SET duplicate_of = ?, dupe_similarity = ? WHERE id = ?");
		$sth->execute([$duplicate_of, $similarity, $row['id']]);

		return $this->dupe_memo[$memo_key] =
			!empty($duplicate_of) && $duplicate_of != $article_guid;
	}

	/**
	 * Get original URL for an enclosure entry (before disk cache rewriting).
	 * @param array<string,mixed> $enc
	 */
	private function get_enclosure_original_url(array $enc): string {
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (!empty($enc["id"])) {
			$sth = $this->pdo->prepare("SELECT content_url FROM ttrss_enclosures WHERE id = ?");
			$sth->execute([$enc["id"]]);

			// phpcs:ignore Generic.CodeAnalysis.AssignmentInCondition
			if (($row = $sth->fetch())) {
				return $row["content_url"];
			}
		}

		return $enc["content_url"] ?? "";
	}

	/** we can't freely screw around with hook argument lists anymore
	 * @param array<string,mixed> $article
	 // phpcs:ignore Generic.Metrics.CyclomaticComplexity
	 * @param bool $api_mode
	 * @return array<string,mixed>
	 * @throws PDOException
	 */
	private function _hook_render_article_cdm($article, $api_mode) {
		$owner_uid = $_SESSION["uid"];
		$similarity = (int) $this->host->get($this, "similarity", $this->default_similarity);

		$doc = !empty($article["content"])
			? $this->parse_html($article["content"])
			: new \DOMDocument();
		$article_guid = ($article["guid"] ?? false);
		$need_saving = false;

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (!empty($article_guid) && !empty($article["content"])) {
			$imgs = $this->query_media($doc);

			foreach ($imgs as $img) {

				$src = $img->localName == "video" ? $img->getAttribute("poster") : $img->getAttribute("src");
				$src = UrlHelper::validate(UrlHelper::rewrite_relative($article["link"], $src));
				if (!$src) continue;

				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				if ($this->is_phash_duplicate($src, $article_guid, $owner_uid, $similarity)) {
					$need_saving = true;
					$this->rewrite_duplicate($doc, $img, $api_mode);
				}
			}
		}

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($need_saving) $article["content"] = $this->save_html($doc);

		// check image enclosure entries for duplicates
		// (CDM only: API rows carry enclosures as a flat 'attachments' list instead)
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (!$api_mode && !empty($article_guid) && isset($article["enclosures"]["entries"]) && is_array($article["enclosures"]["entries"])) {
			$filtered_entries = [];

			foreach ($article["enclosures"]["entries"] as $enc) {
				if (stripos($enc["content_type"] ?? "", "image/") === false) {
					$filtered_entries[] = $enc;
					continue;
				}

				// get original URL before cache rewriting for phash DB lookup
				$orig_url = UrlHelper::validate($this->get_enclosure_original_url($enc));

				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				if (!$orig_url || !$this->is_phash_duplicate($orig_url, $article_guid, $owner_uid, $similarity)) {
					$filtered_entries[] = $enc;
					continue;
				}

				// duplicate found, render as <details> and remove from entries
				$display_url = $enc["content_url"];

				$det = $this->create_dupe_details($doc, $orig_url, $orig_url);

				$p = $doc->createElement("p");
				$img = $doc->createElement("img");
				$img->setAttribute("loading", "lazy");
				$img->setAttribute("src", $display_url);
				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				if (!empty($enc["width"])) $img->setAttribute("width", (string)(int)$enc["width"]);
				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				if (!empty($enc["height"])) $img->setAttribute("height", (string)(int)$enc["height"]);
				$p->appendChild($img);
				$det->appendChild($p);

				$article["enclosures"]["formatted"] .= $doc->saveHTML($det);
			}

			$article["enclosures"]["entries"] = $filtered_entries;
		}

		return $article;
	}

	function hook_render_article_cdm($article) {
		return $this->_hook_render_article_cdm($article, false);
	}

	function hook_house_keeping() {
		$this->pdo->query("DELETE FROM ttrss_plugin_img_phash_urls
			WHERE created_at < ".$this->interval_days($this->data_max_age));
	}

	private function guid_to_article_title(string $article_guid, int $owner_uid) : string {
		$sth = $this->pdo->prepare("SELECT feed_id, title, updated
			FROM ttrss_entries, ttrss_user_entries
			WHERE ref_id = id AND
				guid = ? AND
				owner_uid = ?");
		$sth->execute([$article_guid, $owner_uid]);

		// phpcs:ignore Generic.CodeAnalysis.AssignmentInCondition
		if (($row = $sth->fetch())) {
			$article_title = htmlspecialchars($row["title"]);
			$feed_id = $row["feed_id"];
			$updated = $row["updated"];

			$article_title = $this->T_sprintf("%s (%s) %s",
				"<span title='$article_guid'>$article_title</span>",
				TimeHelper::make_local_datetime($updated, true),
				"<a href='#' data-feed-open='$feed_id'><i class='material-icons'>rss_feed</i></a>");

		} else {
			$article_title = "N/A ($article_guid)";
		}

		return $article_title;
	}

	function showsimilar() : void {
		$url = $_REQUEST["url"];
		$owner_uid = $_SESSION["uid"];
		$similarity = (int) $this->host->get($this, "similarity", $this->default_similarity);

		?>
		<section class='narrow'>
			<img class='trgm-related-thumb pull-right' src="<?= htmlspecialchars($url) ?>">

			<fieldset>
					<label><?= $this->__("URL:") ?></label>
					<a target='_blank' href="<?= htmlspecialchars($url) ?>">
						<?= truncate_middle(htmlspecialchars($url), 48) ?>
					</a>
			</fieldset>
		<?php

		$sth = $this->pdo->prepare("SELECT phash FROM ttrss_plugin_img_phash_urls WHERE
			owner_uid = ? AND
			phash != -1 AND
			url = ? LIMIT 1");
		$sth->execute([$owner_uid, $url]);

		// phpcs:ignore Generic.CodeAnalysis.AssignmentInCondition
		if (($row = $sth->fetch())) {

			$phash = $row['phash'];

			$sth = $this->pdo->prepare("SELECT article_guid, SUBSTRING_FOR_DATE(created_at,1,19) AS created_at FROM ttrss_plugin_img_phash_urls WHERE
							owner_uid = ? AND
							created_at >= ".$this->interval_days($this->data_max_age)." AND
							".$this->bitcount_func($phash)." <= ? ORDER BY created_at LIMIT 1");
			$sth->execute([$owner_uid, $similarity]);

			// phpcs:ignore Generic.CodeAnalysis.AssignmentInCondition
			if (($row = $sth->fetch())) {

				$article_guid = $row['article_guid'];
				$article_title = $this->guid_to_article_title($article_guid, $owner_uid);
				$created_at = $row['created_at'];

				?>
				<fieldset class='narrow'><label><?= $this->__( "Perceptual hash:") ?></label>
					<?= base_convert($phash, 10, 16) ?>
				</fieldset>
				<fieldset class='narrow'><label><?= $this->__( "Belongs to:") ?></label>
					<?= $article_title ?>
				</fieldset>
				<fieldset class='narrow'><label><?= $this->__( "Registered:") ?></label>
					<?= $created_at ?>
				</fieldset>

				<ul class='panel panel-scrollable list list-unstyled'>
					<?php

					$sth = $this->pdo->prepare("SELECT url, article_guid, ".$this->bitcount_func($phash)." AS distance
						FROM ttrss_plugin_img_phash_urls WHERE
						owner_uid = ? AND
						".$this->bitcount_func($phash)." <= ?
						ORDER BY distance LIMIT 30");
						$sth->execute([$owner_uid, $similarity]);

					// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
					while ($line = $sth->fetch()) {
						$url = htmlspecialchars($line["url"]);
						$distance = $line["distance"];
						$rel_article_guid = $line["article_guid"];
						$article_title = $this->guid_to_article_title($rel_article_guid, $owner_uid);

						// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
						$is_checked = ($rel_article_guid == $article_guid) ? "checked" : "";

						?>
						<li>
							<div>
								<a target='_blank' href="<?= $url ?>"><?= truncate_middle($url, 48) ?></a>

								(<?= $this->T_sprintf("Distance: %d", $distance) ?>)

								<?php // phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
								if ($is_checked) { ?>
									<strong>(<?= $this->__( "Original") ?>)</strong>
								<?php } ?>

								<div><?= $article_title ?></div>
								<div><img class='trgm-related-thumb' src="<?= $url ?>"></div>
							</div>
						</li>
						<?php
					}
					?>
				</ul>
				<?php

			} else {
				print "<div class='text-error'>" . $this->__( "No information found for this URL.") . "</div>";
			}
		} else {
			print "<div class='text-error'>" . $this->__( "No information found for this URL.") . "</div>";
		}

		?>
		</section>

		<footer class='text-center'>
			<button class='alt-primary' type='submit'>
				<?= $this->__( 'Close this window') ?>
			</button>
		</footer>

		<?php
	}

	private function interval_days(int $days) : string {
		return "NOW() - INTERVAL '$days days' ";
	}

	private function bitcount_func(string $phash) : string {
		return "bit_count((($phash)::bigint # phash)::bit(64))";
	}

        /** $useragent defaults to Config::get_user_agent() */
        private function get_content_type(string $url, string $useragent = "") : string {
                $valid = UrlHelper::validate($url, true);

                // phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
                if (!$valid) return "";

                UrlHelper::fetch([
                        "url" => $valid,
                        "timeout" => 5,
                        "max_size" => 4096,
                        // phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
                        "useragent" => $useragent ? $useragent : Config::get_user_agent(),
                ]);

                return UrlHelper::$fetch_last_content_type;
        }

}
