<?php
class Article extends Handler_Protected {
	const ARTICLE_KIND_ALBUM = 1;
	const ARTICLE_KIND_VIDEO = 2;
	const ARTICLE_KIND_YOUTUBE = 3;

	/** how many article pages to probe for an image in one request */
	private const MAX_REMOTE_IMAGE_FETCHES = 10;

	/** Versioned so a miss cached by an older extraction stops blocking a page
	 *  that does have an image. */
	private const REMOTE_IMAGE_CACHE_PREFIX = "og_image:v2:";

	private const NO_REMOTE_IMAGE = "none";

	/** How long a page without a preview image is remembered before it is probed
	 *  again: pages gain images, and a permanent miss is a permanent blind spot. */
	private const NEGATIVE_CACHE_TTL = 604800;

	/** Endpoint that turns a Google News item id into the publisher URL. */
	private const GOOGLE_NEWS_LOOKUP_URL = "https://news.google.com/_/DotsSplashUi/data/batchexecute";

	private static int $remoteImageFetches = 0;

	const CATCHUP_MODE_MARK_AS_READ = 0;
	const CATCHUP_MODE_MARK_AS_UNREAD = 1;
	const CATCHUP_MODE_TOGGLE = 2;

	function redirect(): void {
		$article = ORM::for_table('ttrss_entries')
			->table_alias('e')
			->join('ttrss_user_entries', [ 'ref_id', '=', 'e.id'], 'ue')
			->where('ue.owner_uid', $_SESSION['uid'])
			->find_one((int)$_REQUEST['id']);

		if ($article) {
			$article_url = UrlHelper::validate($article->link);

			if ($article_url) {
				header("Location: $article_url");
				return;
			}

			header($_SERVER['SERVER_PROTOCOL'] . ' 404 Not Found');
			print 'Article URL did not pass validation.  No redirection performed.';
			return;
		}

		header($_SERVER['SERVER_PROTOCOL'] . ' 404 Not Found');
		print 'Article not found.';
	}

	static function _create_published_article(string $title, string $url, string $content, string $labels_str, int $owner_uid): bool {

		$guid = 'SHA1:' . sha1("ttshared:" . $url . $owner_uid); // include owner_uid to prevent global GUID clash

		if (!$content) {
			$pluginhost = new PluginHost();
			$pluginhost->load_all(PluginHost::KIND_ALL, $owner_uid);
			//$pluginhost->load_data();

			$pluginhost->run_hooks_callback(PluginHost::HOOK_GET_FULL_TEXT,
				function ($result) use (&$content) {
					if ($result) {
						$content = $result;
						return true;
					}
				},
				$url);
		}

		$content_hash = sha1($content);

		$labels = $labels_str == '' ? [] : explode(',', $labels_str);

		$rc = false;

		if (!$title) {
			if ($url)
				$title = $url;
			else
				return false;
		}

		if (filter_var($url, FILTER_VALIDATE_URL) === false) return false;

		$pdo = Db::pdo();

		$pdo->beginTransaction();

		// only check for our user data here, others might have shared this with different content etc
		$sth = $pdo->prepare("SELECT id FROM ttrss_entries, ttrss_user_entries WHERE
			guid = ? AND ref_id = id AND owner_uid = ? LIMIT 1");
		$sth->execute([$guid, $owner_uid]);

		if ($row = $sth->fetch()) {
			$ref_id = $row['id'];

			$sth = $pdo->prepare("SELECT int_id FROM ttrss_user_entries WHERE
				ref_id = ? AND owner_uid = ? LIMIT 1");
            $sth->execute([$ref_id, $owner_uid]);

			if ($row = $sth->fetch()) {
				$int_id = $row['int_id'];

				$sth = $pdo->prepare("UPDATE ttrss_entries SET
					content = ?, content_hash = ? WHERE id = ?");
				$sth->execute([$content, $content_hash, $ref_id]);

				$sth = $pdo->prepare("UPDATE ttrss_entries
				SET tsvector_combined = to_tsvector( :ts_content)
				WHERE id = :id");
				$params = [
					":ts_content" => mb_substr(\Soundasleep\Html2Text::convert($content), 0, 900000),
					":id" => $ref_id];
				$sth->execute($params);

				$sth = $pdo->prepare("UPDATE ttrss_user_entries SET published = true,
						last_published = NOW() WHERE
						int_id = ? AND owner_uid = ?");
				$sth->execute([$int_id, $owner_uid]);

				PluginHost::getInstance()->run_hooks(PluginHost::HOOK_ARTICLES_PUBLISH_TOGGLED, [$ref_id]);

			} else {

				$sth = $pdo->prepare("INSERT INTO ttrss_user_entries
					(ref_id, uuid, feed_id, orig_feed_id, owner_uid, published, tag_cache, label_cache,
						last_read, note, unread, last_published)
					VALUES
					(?, '', NULL, NULL, ?, true, '', '', NOW(), '', false, NOW())");
				$sth->execute([$ref_id, $owner_uid]);

				PluginHost::getInstance()->run_hooks(PluginHost::HOOK_ARTICLES_PUBLISH_TOGGLED, [$ref_id]);
			}

			if (count($labels) != 0) {
				foreach ($labels as $label) {
					Labels::add_article($ref_id, trim($label), $owner_uid);
				}
			}

			$rc = true;

		} else {
			$sth = $pdo->prepare("INSERT INTO ttrss_entries
				(title, guid, link, updated, content, content_hash, date_entered, date_updated)
				VALUES
				(?, ?, ?, NOW(), ?, ?, NOW(), NOW()) RETURNING id");
			$sth->execute([$title, $guid, $url, $content, $content_hash]);

			if ($row = $sth->fetch()) {
				$ref_id = $row["id"];

				$sth = $pdo->prepare("UPDATE ttrss_entries
					SET tsvector_combined = to_tsvector( :ts_content)
					WHERE id = :id");
				$params = [
					":ts_content" => mb_substr(\Soundasleep\Html2Text::convert($content), 0, 900000),
					":id" => $ref_id];
				$sth->execute($params);

				$sth = $pdo->prepare("INSERT INTO ttrss_user_entries
					(ref_id, uuid, feed_id, orig_feed_id, owner_uid, published, tag_cache, label_cache,
						last_read, note, unread, last_published)
					VALUES
					(?, '', NULL, NULL, ?, true, '', '', NOW(), '', false, NOW())");
				$sth->execute([$ref_id, $owner_uid]);

				PluginHost::getInstance()->run_hooks(PluginHost::HOOK_ARTICLES_PUBLISH_TOGGLED, [$ref_id]);

				if (count($labels) != 0) {
					foreach ($labels as $label) {
						Labels::add_article($ref_id, trim($label), $owner_uid);
					}
				}

				$rc = true;
			}
		}

		$pdo->commit();

		return $rc;
	}

	function printArticleTags(): void {
		$id = (int) clean($_REQUEST['id'] ?? 0);

		print json_encode(["id" => $id,
			"tags" => self::_get_tags($id)]);
	}

	function setScore(): void {
		$ids = self::_param_to_int_array($_REQUEST['ids'] ?? '');

		if (!$ids)
			return;

		$score = (int) clean($_REQUEST['score']);

		$ids_qmarks = arr_qmarks($ids);

		$sth = $this->pdo->prepare("UPDATE ttrss_user_entries SET
			score = ? WHERE ref_id IN ($ids_qmarks) AND owner_uid = ?");

		$sth->execute([$score, ...$ids, $_SESSION['uid']]);

		print json_encode(["id" => $ids, "score" => $score]);
	}

	function setArticleTags(): void {

		$id = clean($_REQUEST["id"]);

		// When user enters linefeeds, also process them as a separator.
		$tags = FeedItem_Common::normalize_categories(preg_split('/[,\r\n]+/', clean($_REQUEST['tags_str'] ?? ''), -1, PREG_SPLIT_NO_EMPTY));

		$this->pdo->beginTransaction();

		$sth = $this->pdo->prepare("SELECT int_id FROM ttrss_user_entries WHERE
				ref_id = ? AND owner_uid = ? LIMIT 1");
		$sth->execute([$id, $_SESSION['uid']]);

		if ($row = $sth->fetch()) {

			$tags_to_cache = [];

			$int_id = $row['int_id'];

			$dsth = $this->pdo->prepare("DELETE FROM ttrss_tags WHERE
				post_int_id = ? AND owner_uid = ?");
			$dsth->execute([$int_id, $_SESSION['uid']]);

			$csth = $this->pdo->prepare("SELECT post_int_id FROM ttrss_tags
				WHERE post_int_id = ? AND owner_uid = ? AND tag_name = ?");

			$usth = $this->pdo->prepare("INSERT INTO ttrss_tags
				(post_int_id, owner_uid, tag_name)
				VALUES (?, ?, ?)");

			foreach ($tags as $tag) {
				$csth->execute([$int_id, $_SESSION['uid'], $tag]);

				if (!$csth->fetch()) {
					$usth->execute([$int_id, $_SESSION['uid'], $tag]);
				}

				$tags_to_cache[] = $tag;
			}

			/* update tag cache */

			$tags_str = join(",", $tags_to_cache);

			$sth = $this->pdo->prepare("UPDATE ttrss_user_entries
				SET tag_cache = ? WHERE ref_id = ? AND owner_uid = ?");
			$sth->execute([$tags_str, $id, $_SESSION['uid']]);
		}

		$this->pdo->commit();

		// get latest tags from the database, original $tags is sometimes JSON-encoded as a hash ({}) - ???
		print json_encode(["id" => (int)$id, "tags" => static::_get_tags($id)]);
	}

	function completeTags(): void {
		$search = clean($_REQUEST["search"]);

		$sth = $this->pdo->prepare("SELECT DISTINCT tag_name FROM ttrss_tags
				WHERE owner_uid = ? AND
				tag_name LIKE ? ORDER BY tag_name
				LIMIT 10");

		$sth->execute([$_SESSION['uid'], "$search%"]);

		$results = [];

		while ($line = $sth->fetch())
			$results[] = $line['tag_name'];

		print json_encode($results);
	}

	function assigntolabel(): void {
		$this->_label_ops(true);
	}

	function removefromlabel(): void {
		$this->_label_ops(false);
	}

	private function _label_ops(bool $assign): void {
		$reply = [];

		$ids = self::_param_to_int_array($_REQUEST['ids'] ?? '');

		$label_id = clean($_REQUEST['lid']);
		$label = Labels::find_caption($label_id, $_SESSION['uid']);

		$reply["labels-for"] = [];

		if ($label) {
			foreach ($ids as $id) {
				if ($assign)
					Labels::add_article($id, $label, $_SESSION["uid"]);
				else
					Labels::remove_article($id, $label, $_SESSION["uid"]);

				$reply['labels-for'][] = [
					'id' => (int) $id,
					'labels' => static::_get_labels($id),
				];
			}
		}

		$reply["message"] = "UPDATE_COUNTERS";

		print json_encode($reply);
	}

	/**
	 * @param int $id article id
	 * @return array{formatted: string, entries: array<int, array<string, mixed>>, preview_entries: array<int, array<string, mixed>>, can_inline: bool, inline_text_only: bool, media_disabled: bool, always_display_enclosures: bool}
	 */
	static function _format_enclosures(int $id, bool $always_display_enclosures, string $article_content, bool $hide_images = false): array {
		$enclosures = self::_get_enclosures($id, with_original_url: true);
		$enclosures_formatted = "";

		/*foreach ($enclosures as &$enc) {
			array_push($enclosures, [
				"type" => $enc["content_type"],
				"filename" => basename($enc["content_url"]),
				"url" => $enc["content_url"],
				"title" => $enc["title"],
				"width" => (int) $enc["width"],
				"height" => (int) $enc["height"]
			]);
		}*/

		PluginHost::getInstance()->chain_hooks_callback(PluginHost::HOOK_FORMAT_ENCLOSURES,
			function ($result) use (&$enclosures_formatted, &$enclosures) {
				if (is_array($result)) {
					$enclosures_formatted = $result[0];
					$enclosures = $result[1];
				} else {
					$enclosures_formatted = $result;
				}
			},
			$enclosures_formatted, $enclosures, $id, $always_display_enclosures, $article_content, $hide_images);

		if (!empty($enclosures_formatted)) {
			$entries = array_map(function (array $enc): array {
				$source_url = $enc['original_url'] ?? $enc['content_url'];
				$video_id = self::get_youtube_id($source_url);

				if ($video_id !== false) {
					$enc['youtube_id'] = $video_id;
				}

				unset($enc['original_url']);

				return $enc;
			}, $enclosures);

			return array_merge([
				'formatted' => $enclosures_formatted,
				'entries' => $entries,
				'preview_entries' => $entries
			], self::get_enclosure_flags($always_display_enclosures, $article_content, $hide_images));
		}
		$rv = array_merge([
			'formatted' => '',
			'entries' => []
		], self::get_enclosure_flags($always_display_enclosures, $article_content, $hide_images));

		foreach ($enclosures as $enc) {

			// this is highly approximate
			$enc["filename"] = basename($enc["content_url"]);

			$rendered_enc = "";
			PluginHost::getInstance()->chain_hooks_callback(PluginHost::HOOK_RENDER_ENCLOSURE,
				function ($result) use (&$rendered_enc) {
					$rendered_enc = $result;
				},
				$enc, $id, $rv);

			if ($rendered_enc) {
				$rv['formatted'] .= $rendered_enc;
			} else {
				// A hook may return a rebuilt entry without the internal key; keep the
				// pre-hook source URL so the poster filter can still identify it.
				$source_url = $enc['original_url'] ?? $enc['content_url'];
				PluginHost::getInstance()->chain_hooks_callback(PluginHost::HOOK_ENCLOSURE_ENTRY,
					function ($result) use (&$enc) {
						$enc = $result;
					},
					$enc, $id, $rv);

				$enc['original_url'] = $source_url;

				$video_id = self::get_youtube_id($source_url);

				if ($video_id !== false) {
					$enc['youtube_id'] = $video_id;
				}

				$rv['entries'][] = $enc;
			}
		}

		// A video's media:thumbnail is its player's poster; once af_youtube_embed
		// inlines the video as an iframe the thumbnail would show the same frame
		// twice. preview_entries keeps the unfiltered list, since the poster is
		// still the image the headline preview wants.
		$rv['preview_entries'] = $rv['entries'];
		$rv['entries'] = self::dropPlayerPosters($rv['entries'], $rv['formatted']);

		// original_url is an internal matching aid only. Both lists are handed to
		// the client as `hl.enclosures`, and a source URL can carry tokens.
		foreach (['entries', 'preview_entries'] as $key) {
			$rv[$key] = array_map(function (array $enc): array {
				unset($enc['original_url']);

				return $enc;
			}, $rv[$key]);
		}

		return $rv;
	}

	/**
	 * @return false|string
	 */
	public static function get_youtube_id(string $url): false|string {
		$host = strtolower((string) parse_url($url, PHP_URL_HOST));
		$path = (string) parse_url($url, PHP_URL_PATH);
		$query = (string) parse_url($url, PHP_URL_QUERY);

		if (in_array($host, [
			'youtube.com', 'www.youtube.com', 'm.youtube.com',
			'youtube-nocookie.com', 'www.youtube-nocookie.com',
		], true) === true) {
			$params = [];
			parse_str($query, $params);

			if (is_string($params['v'] ?? null) === true && preg_match('/^[\w-]{11}\z/', $params['v']) === 1) {
				return $params['v'];
			}

			if (preg_match('~^/(?:v|embed|shorts)/([\w-]{11})(?:$|[/?#])~', $path, $matches) === 1) {
				return $matches[1];
			}

			return false;
		}

		if ($host === 'youtu.be') {
			if (preg_match('~^/([\w-]{11})(?:$|[/?#])~', $path, $matches) === 1) {
				return $matches[1];
			}

			return false;
		}

		if (preg_match('#^(?:i\d?\.ytimg\.com|img\.youtube\.com)$#i', $host) === 1) {
			if (preg_match('#^/vi/([\w-]{11})/#', $path, $matches) === 1) {
				return $matches[1];
			}
		}

		return false;
	}

	/**
	 * @return array{can_inline: bool, inline_text_only: bool, media_disabled: bool, always_display_enclosures: bool}
	 */
	public static function get_enclosure_flags(bool $always_display_enclosures, string $article_content, bool $hide_images): array {
		$can_inline = isset($_SESSION["uid"]) &&
			empty($_SESSION["bw_limit"]) &&
			!Prefs::get(Prefs::STRIP_IMAGES, $_SESSION["uid"], $_SESSION["profile"] ?? null) &&
			($always_display_enclosures || !preg_match("/<img/i", $article_content));

		return [
			'can_inline' => (bool) $can_inline,
			'inline_text_only' => (bool) ($hide_images && $can_inline),
			'media_disabled' => !isset($_SESSION["uid"]) ||
				!empty($_SESSION["bw_limit"]) ||
				(bool) Prefs::get(Prefs::STRIP_IMAGES, $_SESSION["uid"], $_SESSION["profile"] ?? null) ||
				$hide_images,
			'always_display_enclosures' => $always_display_enclosures,
		];
	}

	/**
	 * Remove the poster enclosure of every video that was inlined as a player.
	 *
	 * The thumbnail is matched on `original_url`, because DiskCache rewrites
	 * `content_url` to a redirect that no longer contains the video id.
	 *
	 * @param array<int, array<string, mixed>> $entries
	 * @return array<int, array<string, mixed>>
	 */
	private static function dropPlayerPosters(array $entries, string $formatted): array {
		if (preg_match_all('/<iframe[^>]+src=["\']([^"\']+)/i', $formatted, $matches) === 0) {
			return $entries;
		}

		$video_ids = [];

		foreach ($matches[1] as $src) {
			$video_id = UrlHelper::url_to_youtube_vid(html_entity_decode($src));

			if ($video_id !== false) {
				$video_ids[] = $video_id;
			}
		}

		if ($video_ids === []) {
			return $entries;
		}

		// Only an image can be the player's poster: a PDF or audio file that
		// happens to carry the id in its URL is a real attachment. Match the URL
		// path only, so an unrelated image carrying the id in a query string or
		// host is left alone.
		return array_values(array_filter($entries,
			fn (array $enc): bool => str_starts_with(mb_strtolower((string)($enc['content_type'] ?? '')), 'image/') === false
				|| array_filter($video_ids,
					fn (string $video_id): bool => str_contains(
						(string)parse_url((string)($enc['original_url'] ?? ''), PHP_URL_PATH), $video_id)) === []));
	}

	/**
	 * @return array<int, string>
	 */
	static function _get_tags(int $id, int $owner_uid = 0, ?string $tag_cache = null): array {
		$a_id = $id;

		if (!$owner_uid) $owner_uid = $_SESSION["uid"];

		$pdo = Db::pdo();

		$sth = $pdo->prepare("SELECT DISTINCT tag_name,
			owner_uid as owner FROM	ttrss_tags
			WHERE post_int_id = (SELECT int_id FROM ttrss_user_entries WHERE
			ref_id = ? AND owner_uid = ? LIMIT 1) ORDER BY tag_name");

		$tags = [];

		/* check cache first */

		if (!$tag_cache) {
			$csth = $pdo->prepare("SELECT tag_cache FROM ttrss_user_entries
				WHERE ref_id = ? AND owner_uid = ?");
			$csth->execute([$id, $owner_uid]);

			if ($row = $csth->fetch()) {
				$tag_cache = $row["tag_cache"];
			}
		}

		if ($tag_cache) {
			$tags = explode(",", $tag_cache);
		} else {

			/* do it the hard way */

			$sth->execute([$a_id, $owner_uid]);

			while ($tmp_line = $sth->fetch())
				$tags[] = $tmp_line['tag_name'];

			/* update the cache */

			$tags_str = join(",", $tags);

			$sth = $pdo->prepare("UPDATE ttrss_user_entries
				SET tag_cache = ? WHERE ref_id = ?
				AND owner_uid = ?");
			$sth->execute([$tags_str, $id, $owner_uid]);
		}

		return $tags;
	}

	function getmetadatabyid(): void {
		$article = ORM::for_table('ttrss_entries')
			->join('ttrss_user_entries', ['ref_id', '=', 'id'], 'ue')
			->where('ue.owner_uid', $_SESSION['uid'])
			->find_one((int)$_REQUEST['id']);

		if ($article) {
			echo json_encode(["link" => $article->link, "title" => $article->title]);
		} else {
			echo json_encode([]);
		}
	}

	// Name and visibility match the other underscore-prefixed helpers in this
	// class and its callers across the codebase; kept as upstream has them.
	/**
	 * @param bool $with_original_url also return each enclosure's pre-cache URL
	 *     as `original_url`; for internal callers only
	 * @return array<int, array<string, mixed>>
	 */
	static function _get_enclosures(int $id, bool $with_original_url = false): array { // NOSONAR
		$encs = ORM::for_table('ttrss_enclosures')
			->where('post_id', $id)
			->find_many();

		$rv = [];

		$cache = DiskCache::instance("images");

		foreach ($encs as $enc) {
			if ($enc->content_type === null || $enc->content_type === "") {
				$enc->content_type = UrlHelper::guessContentTypeFromUrl($enc->content_url);
			}

			$cache_key = sha1($enc->content_url);

			// DiskCache rewrites content_url to a redirect, so callers that have
			// to identify an enclosure by its source URL ask for the pre-cache
			// value. It stays off by default: this result is published through
			// the API as `attachments` and the URL can carry credentials.
			if ($with_original_url === true) {
				$enc->original_url = $enc->content_url;
			}

			if ($cache->exists($cache_key)) {
				$enc->content_url = $cache->get_url($cache_key);
			}

			$rv[] = $enc->as_array();
		}

		return $rv;
	}

	static function _purge_orphans(): void {

        $pdo = Db::pdo();
        $res = $pdo->query("DELETE FROM ttrss_entries WHERE
			NOT EXISTS (SELECT ref_id FROM ttrss_user_entries WHERE ref_id = id)");

        if (Debug::enabled()) {
            $rows = $res->rowCount();
            Debug::log("Purged $rows orphaned posts.");
        }
    }

	/**
	 * @param array<int, int> $ids
	 * @param int $cmode Article::CATCHUP_MODE_*
	 */
	static function _catchup_by_id($ids, int $cmode, ?int $owner_uid = null): void {

		if (!$owner_uid) $owner_uid = $_SESSION["uid"];

		$pdo = Db::pdo();

		$ids_qmarks = arr_qmarks($ids);

		if ($cmode == Article::CATCHUP_MODE_MARK_AS_UNREAD) {
			$sth = $pdo->prepare("UPDATE ttrss_user_entries SET
				unread = true
					WHERE ref_id IN ($ids_qmarks) AND owner_uid = ?");
		} else if ($cmode == Article::CATCHUP_MODE_TOGGLE) {
			$sth = $pdo->prepare("UPDATE ttrss_user_entries SET
				unread = NOT unread,last_read = NOW()
					WHERE ref_id IN ($ids_qmarks) AND owner_uid = ?");
		} else {
			$sth = $pdo->prepare("UPDATE ttrss_user_entries SET
				unread = false,last_read = NOW()
					WHERE ref_id IN ($ids_qmarks) AND owner_uid = ?");
		}

		$sth->execute([...$ids, $owner_uid]);
	}

	/**
	 * @return array{'no-labels': 1}|array<int, array{int, string, string, string}>
	 */
	static function _get_labels(int $id, ?int $owner_uid = null): array {
		/** @var array{'no-labels': 1}|array<int, array{int, string, string, string}> */
		$rv = [];

		if (!$owner_uid) $owner_uid = $_SESSION["uid"];

		$pdo = Db::pdo();

		$sth = $pdo->prepare("SELECT label_cache FROM
			ttrss_user_entries WHERE ref_id = ? AND owner_uid = ?");
		$sth->execute([$id, $owner_uid]);

		if ($row = $sth->fetch()) {
			$label_cache = $row["label_cache"];

			if ($label_cache) {
				$tmp = json_decode($label_cache, true);
				return (empty($tmp) || ($tmp['no-labels'] ?? 0) == 1) ? $rv : $tmp;
			}
		}

		$sth = $pdo->prepare("SELECT DISTINCT label_id,caption,fg_color,bg_color
				FROM ttrss_labels2, ttrss_user_labels2
			WHERE id = label_id
				AND article_id = ?
				AND owner_uid = ?
			ORDER BY caption");
		$sth->execute([$id, $owner_uid]);

		while ($line = $sth->fetch()) {
			$rv[] = [
				Labels::label_to_feed_id($line['label_id']),
				$line['caption'],
				$line['fg_color'],
				$line['bg_color'],
			];
		}

		Labels::update_cache($owner_uid, $id, count($rv) > 0 ? $rv : ['no-labels' => 1]);

		return $rv;
	}

	public static function resetRemoteImageFetchBudget(): void {
		self::$remoteImageFetches = 0;
	}

	public static function remoteImageBudgetExhausted(): bool {
		return self::$remoteImageFetches >= self::MAX_REMOTE_IMAGE_FETCHES;
	}

	public static function hasCachedRemoteImage(string $url): bool {
		$url = UrlHelper::validate($url, true);

		if ($url === false || $url === "") {
			return false;
		}

		$cache = DiskCache::instance("images");
		$cacheKey = self::remoteImageCacheKey($url);

		if ($cache->exists($cacheKey) === false) {
			return false;
		}

		return !self::isStaleMiss($cache, $cacheKey);
	}

	private static function remoteImageCacheKey(string $url): string {
		return self::REMOTE_IMAGE_CACHE_PREFIX . hash("sha256", $url);
	}

	private static function isStaleMiss(DiskCache $cache, string $cacheKey): bool {
		if ((string)$cache->get($cacheKey) !== self::NO_REMOTE_IMAGE) {
			return false;
		}

		$stamp = $cache->get_mtime($cacheKey);

		return $stamp === null || $stamp === false || time() - (int)$stamp > self::NEGATIVE_CACHE_TTL;
	}

	/**
	 * Fetch the social preview image from an article page, with a small
	 * per-request budget and a disk cache (including negative results).
	 */
	public static function fetchRemoteImage(string $url, bool $allowDownload = true): string {
		$image = "";

		if (Config::get(Config::FETCH_ARTICLE_IMAGES) === true) {
			$image = self::cachedRemoteImage($url, $allowDownload);
		}

		return $image;
	}

	private static function cachedRemoteImage(string $url, bool $allowDownload): string {
		$image = "";
		$url = UrlHelper::validate($url, true);

		if ($url !== false && $url !== "" && UrlHelper::has_disallowed_ip($url, true, false) === false) {
			$cache = DiskCache::instance("images");
			$cacheKey = self::remoteImageCacheKey($url);

			if ($cache->exists($cacheKey) === true && self::isStaleMiss($cache, $cacheKey) === false) {
				$cached = (string)$cache->get($cacheKey);
				$image = $cached === self::NO_REMOTE_IMAGE ? "" : $cached;
			} elseif ($allowDownload === true
					&& self::$remoteImageFetches < self::MAX_REMOTE_IMAGE_FETCHES
					&& $cache->is_writable() === true) {
				self::$remoteImageFetches++;
				$image = self::downloadRemoteImage($url);
				$cache->put($cacheKey, $image !== "" ? $image : self::NO_REMOTE_IMAGE);
			}
		}

		return $image;
	}

	/**
	 * Preview image of the publisher page a Google News item points at.
	 */
	private static function googleNewsImage(string $html, string $url, int $max_size, int $timeout): string {
		$target = self::googleNewsTarget($html, $url, $max_size, $timeout);

		if ($target === "") {
			return "";
		}

		[$targetHtml, , $targetUrl] = UrlHelper::fetchWithState([
			"url" => $target,
			"max_size" => $max_size,
			"timeout" => $timeout,
			"strict_private_ip" => true,
		]);

		if (!is_string($targetHtml) || $targetHtml === "") {
			return "";
		}

		$base = is_string($targetUrl) && $targetUrl !== "" ? $targetUrl : $target;

		return ArticleImage::extract($targetHtml, $base);
	}

	/**
	 * Publisher URL behind a Google News item id.
	 *
	 * The item page carries a signature and a timestamp that the lookup endpoint
	 * requires; the id alone is opaque.
	 */
	private static function googleNewsTarget(string $html, string $url, int $max_size, int $timeout): string {
		$articleId = ArticleImage::googleNewsArticleId($url);

		if ($articleId === "") {
			return "";
		}

		preg_match('/data-n-a-sg="([^"]+)"/', $html, $signature);
		preg_match('/data-n-a-ts="(\d+)"/', $html, $stamp);

		if (($signature[1] ?? "") === "" || ($stamp[1] ?? "") === "") {
			return "";
		}

		$request = [
			"garturlreq", [
				["X", "X", ["X", "X"], null, null, 1, 1, self::googleNewsLocale($url), null, 1, null, null, null, null, null, 0, 1],
				"X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0],
			$articleId, (int)$stamp[1], $signature[1]];

		$payload = [[["Fbv4je", json_encode($request), null, "generic"]]];

		[$body] = UrlHelper::fetchWithState([
			"url" => self::GOOGLE_NEWS_LOOKUP_URL,
			"post_query" => ["f.req" => (string)json_encode($payload)],
			"max_size" => $max_size,
			"timeout" => $timeout,
			"http_accept" => "*/*",
			"strict_private_ip" => true,
		]);

		if (!is_string($body)) {
			return "";
		}

		// The endpoint answers with an XSSI prefix and a frame list; the publisher
		// URL is the second element of a JSON string in the first frame.
		$frames = json_decode((string)preg_replace('/^\)\]\}\'\s*/', "", $body), true);
		$answer = is_array($frames) && is_string($frames[0][2] ?? null) ? json_decode($frames[0][2], true) : null;
		$target = is_array($answer) ? (string)($answer[1] ?? "") : "";

		if ($target === "" || UrlHelper::validate($target, true) === false) {
			return "";
		}

		return UrlHelper::has_disallowed_ip($target, true, false) === true ? "" : $target;
	}

	/** Language and region the lookup expects, taken from the item link when set. */
	private static function googleNewsLocale(string $url): string {
		parse_str((string)parse_url($url, PHP_URL_QUERY), $query);

		$region = strtoupper((string)($query["gl"] ?? ""));
		$language = explode("-", (string)($query["hl"] ?? ""))[0];

		return ($region !== "" ? $region : "US") . ":" . ($language !== "" ? $language : "en");
	}

	private static function downloadRemoteImage(string $url): string {
		$image = "";
		$maxSize = (int)Config::get(Config::MAX_DOWNLOAD_FILE_SIZE);
		$timeout = (int)Config::get(Config::FILE_FETCH_TIMEOUT);
		$maxSize = $maxSize > 0 ? min(2 * 1024 * 1024, $maxSize) : 2 * 1024 * 1024;
		$timeout = $timeout > 0 ? min(10, $timeout) : 10;

		[$html, $contentType, $effectiveUrl] = UrlHelper::fetchWithState([
			"url" => $url,
			"max_size" => $maxSize,
			"timeout" => $timeout,
			"strict_private_ip" => true,
		]);

		$isHtml = $contentType === ""
			|| str_contains($contentType, "text/html") === true
			|| str_contains($contentType, "application/xhtml") === true;

		$articleUrl = $url;

		// A rejected redirect can still be reported as the effective URL, so only
		// adopt it when it is a public address the fetcher would accept.
		if ($effectiveUrl !== ""
				&& UrlHelper::validate($effectiveUrl, true) !== false
				&& UrlHelper::has_disallowed_ip($effectiveUrl, true, false) === false) {
			$articleUrl = $effectiveUrl;
		}

		// A Google News item page describes the aggregator, not the story: its own
		// preview image is one brand tile shared by every item. Resolve the publisher
		// page and take the image from there.
		if (ArticleImage::isGoogleNewsArticleUrl($url) === true) {
			return $html !== false ? self::googleNewsImage((string)$html, $url, $maxSize, $timeout) : "";
		}

		if ($html !== false && $isHtml === true) {
			$image = ArticleImage::extract($html, $articleUrl);
		}

		// Some WordPress sites only serve article HTML to browsers and answer bots
		// with a challenge page, while their REST API stays reachable. Ask it for
		// the post content and take the image from there. Accessible pages that do
		// not look like WordPress are skipped to avoid pointless requests.
		$looksWordpress = $html === false
			|| self::looksLikeChallenge((string)$html) === true
			|| stripos((string)$html, "/wp-content/") !== false
			|| stripos((string)$html, "/wp-json") !== false
			|| stripos((string)$html, "wp-block-") !== false;

		if ($image === "" && $looksWordpress === true) {
			$image = self::wordpressImage($articleUrl, $maxSize, $timeout);
		}

		return $image;
	}

	private const MAX_WORDPRESS_IMAGE_REQUESTS = 10;


	/**
	 * Whether the response looks like a bot challenge rather than the article.
	 */
	private static function looksLikeChallenge(string $html): bool {
		$markers = ["Just a moment", "cf-chl", "challenge-platform", "Attention Required",
			"Enable JavaScript and cookies", "captcha-delivery"];

		foreach ($markers as $marker) {
			if (stripos($html, $marker) !== false) {
				return true;
			}
		}

		return false;
	}

	/**
	 * Fetch an article image through the WordPress REST API.
	 *
	 * Only used when the page itself yielded nothing, so text-only and video-only
	 * pages simply come back empty.
	 */
	private static function wordpressImage(string $url, int $max_size, int $timeout): string {
		$parts = parse_url($url);

		if (is_array($parts) === false) {
			return "";
		}

		$host = $parts["host"] ?? "";

		if ($host === "") {
			return "";
		}

		if (isset($parts["port"]) === true) {
			$host .= ":" . $parts["port"];
		}

		$scheme = $parts["scheme"] ?? "https";
		$path = (string)($parts["path"] ?? "");
		$timeout = $timeout > 0 ? min(10, $timeout) : 10;
		$max_size = $max_size > 0 ? $max_size : 512 * 1024;
		$deadline = microtime(true) + 15;

		$slugs = ArticleImage::wordpressSlugCandidates($url);

		if ($slugs === []) {
			return "";
		}

		// All candidate bases share the host, so one check covers them and avoids
		// repeated DNS lookups for a long permalink.
		if (UrlHelper::has_disallowed_ip($scheme . "://" . $host, true, false) === true) {
			return "";
		}

		$bases = self::wordpressBases($scheme, $host, $path);
		$baseCount = count($bases);
		$requests = 0;

		foreach ($bases as $index => $base) {
			if ($requests >= self::MAX_WORDPRESS_IMAGE_REQUESTS) {
				break;
			}

			// Reserve a plain and a cache-busted attempt for every base that still
			// has to be tried, so a wrong prefix cannot starve the real
			// installation path. The current base may use the rest.
			$reserved = 2 * ($baseCount - $index - 1);
			$available = self::MAX_WORDPRESS_IMAGE_REQUESTS - $requests - $reserved;
			$limit = max(1, min(2 * count($slugs), $available));

			[$image, $matched] = self::probeWordpressBase($base, $slugs, $limit, $url,
				$max_size, $timeout, $deadline, $requests);

			if ($image !== "") {
				return $image;
			}

			// The API answered with this article: it has no image.
			if ($matched === true) {
				return "";
			}
		}

		return "";
	}

	/**
	 * Try one candidate base: plain requests for every slug first, then the
	 * cache-busted retries, within the given request limit.
	 *
	 * @param array<int, string> $slugs
	 *
	 * @return array{0: string, 1: bool} image and whether the API matched the article
	 */
	private static function probeWordpressBase(string $base, array $slugs, int $limit, string $url,
			int $max_size, int $timeout, float $deadline, int &$requests): array {
		$baseRequests = 0;

		foreach ([false, true] as $bustCache) {
			foreach ($slugs as $slug) {
				if ($baseRequests >= $limit
						|| $requests >= self::MAX_WORDPRESS_IMAGE_REQUESTS) {
					return ["", false];
				}

				$baseRequests++;
				$body = self::fetchWordpressJson(self::wordpressUrl($base, $slug, $bustCache),
					$max_size, $timeout, $deadline, $requests);

				$image = ArticleImage::extractFromWordpressJson($body, $url, $url);

				if ($image !== "") {
					return [$image, false];
				}

				if (ArticleImage::matchingWordpressPost($body, $url) !== null) {
					return ["", true];
				}
			}
		}

		return ["", false];
	}

	private static function wordpressUrl(string $base, string $slug, bool $bust_cache): string {
		$query = "rest_route=" . rawurlencode("/wp/v2/posts")
			. "&slug=" . rawurlencode($slug)
			. "&_fields=" . rawurlencode("content.rendered,jetpack_featured_media_url,link");

		$path = $bust_cache === true ? "/feed/" . bin2hex(random_bytes(4)) . "/" : "/feed/";

		return $base . $path . "?" . $query;
	}

	private static function fetchWordpressJson(string $url, int $max_size, int $timeout,
			float $deadline, int &$requests): string {
		if ($requests >= self::MAX_WORDPRESS_IMAGE_REQUESTS) {
			return "";
		}

		$remaining = (int)ceil($deadline - microtime(true));

		if ($remaining < 1) {
			return "";
		}

		$requests++;

		[$body] = UrlHelper::fetchWithState([
			"url" => $url,
			"max_size" => $max_size,
			"timeout" => min($timeout, $remaining),
			"strict_private_ip" => true,
			"http_accept" => "application/json",
		]);

		return is_string($body) === true ? $body : "";
	}

	/**
	 * Candidate WordPress base URLs for an article: the host root, then the
	 * path prefixes of the permalink, shortest first, so installations under
	 * /blog/ or /sites/news/ are reachable.
	 *
	 * @return array<int, string>
	 */
	public static function wordpressBases(string $scheme, string $host, string $path): array {
		$bases = [$scheme . "://" . $host];
		$segments = array_values(array_filter(explode("/", trim(substr($path, 0, 512), "/")),
			static fn(string $segment): bool => $segment !== ""));

		// The last segment is the post slug; the rest are installation prefixes.
		// Cap the depth so a hostile permalink cannot grow the list quadratically.
		$segments = array_slice($segments, 0, 5);
		array_pop($segments);
		$prefix = "";

		foreach ($segments as $segment) {
			$prefix .= "/" . $segment;
			$bases[] = $scheme . "://" . $host . $prefix;
		}

		return array_values(array_unique($bases));
	}

	/**
	 * @param array<int, array<string, mixed>> $enclosures
	 * @param array<string, mixed> $headline
	 *
	 * @return array<int, Article::ARTICLE_KIND_*|string>
	 */
	static function _get_image(array $enclosures, string $content, string $site_url, array $headline): array {
		$article_image = "";
		$article_stream = "";
		$article_kind = 0;

		PluginHost::getInstance()->chain_hooks_callback(PluginHost::HOOK_ARTICLE_IMAGE,
			function ($result, $plugin) use (&$article_image, &$article_stream, &$content) {
				[$article_image, $article_stream, $content] = $result;

				// run until first hard match
				return !empty($article_image);
			},
			$enclosures, $content, $site_url, $headline);

		if (!$article_image && !$article_stream) {
			$tmpdoc = new DOMDocument();

			if (@$tmpdoc->loadHTML('<?xml encoding="UTF-8">' . mb_substr($content, 0, 131070))) {
				$tmpxpath = new DOMXPath($tmpdoc);
				$elems = $tmpxpath->query('(//img[@src]|//video[@poster]|//iframe[contains(@src , "youtube.com/embed/")])');

				/** @var DOMElement $e */
				foreach ($elems as $e) {
					if ($e->nodeName == "iframe") {
						$matches = [];
						if (preg_match("/\/embed\/([\w-]+)/", $e->getAttribute("src"), $matches)) {
							$article_image = "https://img.youtube.com/vi/" . $matches[1] . "/hqdefault.jpg";
							$article_stream = "https://youtu.be/" . $matches[1];
							$article_kind = Article::ARTICLE_KIND_YOUTUBE;
							break;
						}
					} else if ($e->nodeName == "video") {
						$article_image = $e->getAttribute("poster");

						/** @var DOMElement|null $src */
						$src = $tmpxpath->query("//source[@src]", $e)->item(0);

						if ($src) {
							$article_stream = $src->getAttribute("src");
							$article_kind = Article::ARTICLE_KIND_VIDEO;
						}

						break;
					} else if ($e->nodeName == 'img') {
						if (mb_strpos($e->getAttribute("src"), "data:") !== 0) {
							$article_image = $e->getAttribute("src");
						}
						break;
					}
				}
			}

			if (!$article_image)
				foreach ($enclosures as $enc) {
					$content_type = (string)($enc["content_type"] ?? "");

					if ($content_type === "") {
						$content_type = UrlHelper::guessContentTypeFromUrl((string)($enc["content_url"] ?? ""));
					}

					if (str_contains($content_type, "image/") === true) {
						$article_image = $enc["content_url"];
						break;
					}
				}

			if ($article_image === "" && $article_stream === "") {
				$articleLink = (string)($headline["link"] ?? "");

				if ($articleLink !== "") {
					$article_image = self::fetchRemoteImage($articleLink, true);
				}
			}

			if ($article_image) {
				$article_image = UrlHelper::rewrite_relative($site_url, $article_image);

				if (!$article_kind && (count($enclosures) > 1 || (isset($elems) && $elems->length > 1)))
					$article_kind = Article::ARTICLE_KIND_ALBUM;
			}

			if ($article_stream)
				$article_stream = UrlHelper::rewrite_relative($site_url, $article_stream);
		}

		$cache = DiskCache::instance("images");

		if ($article_image && $cache->exists(sha1($article_image)))
			$article_image = $cache->get_url(sha1($article_image));

		if ($article_stream && $cache->exists(sha1($article_stream)))
			$article_stream = $cache->get_url(sha1($article_stream));

		return [$article_image, $article_stream, $article_kind];
	}

	/**
	 * only cached, returns label ids (not label feed ids)
	 *
	 * @param array<int, int> $article_ids
	 * @return array<int, int>
	 */
	static function _labels_of(array $article_ids) {
		if (count($article_ids) == 0)
			return [];

		$entries = ORM::for_table('ttrss_entries')
			->table_alias('e')
			->select('ue.label_cache')
			->join('ttrss_user_entries', ['ue.ref_id', '=', 'e.id'], 'ue')
			->where_in('e.id', $article_ids)
			->where('ue.owner_uid', $_SESSION['uid'])
			->find_many();

		$rv = [];

		foreach ($entries as $entry) {
			$labels = json_decode($entry->label_cache);

			if (isset($labels) && is_array($labels)) {
				foreach ($labels as $label) {
					if (empty($label['no-labels']))
						$rv[] = Labels::feed_to_label_id($label[0]);
				}
			}
		}

		return array_unique($rv);
	}

	/**
	 * @param array<int, int> $article_ids
	 * @return array<int, int>
	 */
	static function _feeds_of(array $article_ids) {
		if (count($article_ids) == 0)
			return [];

		$entries = ORM::for_table('ttrss_entries')
			->table_alias('e')
			->select('ue.feed_id')
			->join('ttrss_user_entries', ['ue.ref_id', '=', 'e.id'], 'ue')
			->where_in('e.id', $article_ids)
			->where('ue.owner_uid', $_SESSION['uid'])
			->find_many();

		$rv = [];

		foreach ($entries as $entry)
			$rv[] = $entry->feed_id;

		return array_unique($rv);
	}
}
