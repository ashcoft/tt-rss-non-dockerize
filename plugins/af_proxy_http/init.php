<?php
class Af_Proxy_Http extends Plugin {

	/** @var PluginHost $host */
	private $host;

	/** @var DiskCache $cache */
	private $cache;

	function about() {
		return array(null,
			"Loads media served over plain HTTP via built-in secure proxy",
			"fox");
	}

	/** @var string */
	private $ssl_known_whitelist = "imgur.com gfycat.com i.reddituploads.com pbs.twimg.com i.redd.it i.sli.mg media.tumblr.com";

	function is_public_method($method) {
		return $method === "imgproxy";
	}

	function init($host) {
		$this->host = $host;
		$this->cache = DiskCache::instance("images");

		$host->add_hook($host::HOOK_RENDER_ARTICLE, $this, 150);
		$host->add_hook($host::HOOK_RENDER_ARTICLE_CDM, $this, 150);
		$host->add_hook($host::HOOK_ENCLOSURE_ENTRY, $this);

		$host->add_hook($host::HOOK_PREFS_TAB, $this);

        }

	function hook_enclosure_entry($enc, $id, $rv) {
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (preg_match("/image/", $enc["content_type"])) {
			$proxy_all = $this->host->get($this, "proxy_all");

			$enc["content_url"] = $this->rewrite_url_if_needed($enc["content_url"], $proxy_all);
		}

		return $enc;
	}

	function hook_render_article($article) {
		return $this->hook_render_article_cdm($article);
	}

	public function imgproxy() : void {
		$url = UrlHelper::validate(clean($_REQUEST["url"]));

		// immediately redirect to original URL if:
		// - url points back to ourselves
		// - called without user context
		// - session-spefific token is invalid
                // phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
                if (!$url) {
                        http_response_code(400);
                        return;
                }

                if (strpos($url, Config::get_self_url()) === 0) {
                        header("Location: $url");
                        return;
                }

                // phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
                if (empty($_SESSION["uid"]) ||
                        // phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
                        ($_REQUEST['af_proxy_http_token'] ?? '') != ($_SESSION['af_proxy_http_token'] ?? '')) {
                        http_response_code(403);
                        return;
                }

		$local_filename = sha1($url);

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($this->cache->exists($local_filename)) {
			header("Location: " . $this->cache->get_url($local_filename));
			return;
		} else {
			$data = UrlHelper::fetch(["url" => $url, "max_size" => Config::get(Config::MAX_CACHE_FILE_SIZE)]);

			// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
			if ($data) {
				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				if ($this->cache->put($local_filename, $data)) {
					header("Location: " . $this->cache->get_url($local_filename));
					return;
				}
			} else {
				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				if (function_exists("imagecreate") && !isset($_REQUEST["text"])) {
					$img = imagecreate(450, 75);

					/*$bg =*/ imagecolorallocate($img, 255, 255, 255);
					$textcolor = imagecolorallocate($img, 255, 0, 0);

					imagerectangle($img, 0, 0, 450-1, 75-1, $textcolor);

					imagestring($img, 5, 5, 5, "Proxy request failed", $textcolor);
					imagestring($img, 5, 5, 30, truncate_middle($url, 46, "..."), $textcolor);
					imagestring($img, 5, 5, 55, "HTTP Code: ".UrlHelper::$fetch_last_error_code, $textcolor);

					header("Content-type: image/png");
					print imagepng($img);
					imagedestroy($img);

				} else {
					header("Content-type: text/plain");

					http_response_code(400);

					// nosemgrep
					print "Proxy request failed.\n".
						"Fetch error ".UrlHelper::$fetch_last_error." (".UrlHelper::$fetch_last_error_code.")\n".
						"Requested URL: $url";
				}
			}
		}
	}

	private function rewrite_url_if_needed(string $url, bool $all_remote = false) : string {
		/* don't rewrite urls pointing to ourselves */

		if (strpos($url, Config::get_self_url()) === 0)
			return $url;

		/* we don't need to handle URLs where local cache already exists, tt-rss rewrites those automatically */
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (!$this->cache->exists(sha1($url))) {

			$scheme = parse_url($url, PHP_URL_SCHEME);

			// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
			if ($all_remote) {
				$host = parse_url($url, PHP_URL_HOST);
				$self_host = parse_url(Config::get_self_url(), PHP_URL_HOST);

				$is_remote = $host != $self_host;
			} else {
				$is_remote = false;
			}

			// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
			if (($scheme != 'https' && $scheme != "") || $is_remote) {
				if (strpos($url, "data:") !== 0) {
					$parts = parse_url($url);

					foreach (explode(" " , $this->ssl_known_whitelist) as $host) {
						if (substr(strtolower($parts['host']), -strlen($host)) === strtolower($host)) {
							$parts['scheme'] = 'https';
							$url = UrlHelper::build_url($parts);
							// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
							if ($all_remote && $is_remote) {
								break;
							} else {
								return $url;
							}
						}
					}

					return $this->host->get_public_method_url($this, "imgproxy",
						["url" => $url, "af_proxy_http_token" => $_SESSION["af_proxy_http_token"]]);
				}
			}
		}

		return $url;
	}

	// phpcs:ignore Generic.Metrics.CyclomaticComplexity
	function hook_render_article_cdm($article) {

		$need_saving = false;
		$proxy_all = $this->host->get($this, "proxy_all");

		$doc = new DOMDocument();
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (@$doc->loadHTML('<?xml encoding="UTF-8">' . $article["content"])) {
			$xpath = new DOMXPath($doc);

			// img elements
			$imgs = $xpath->query("//img[@src]");

			foreach ($imgs as $img) {
				$orig_src = $img->getAttribute('src');
				$new_src = $this->rewrite_url_if_needed($orig_src, $proxy_all);

				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				if ($new_src != $orig_src) {
					$img->setAttribute('src', $new_src);
					$need_saving = true;
				}

				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				if ($img->hasAttribute('srcset')) {
					$srcset_items = RSSUtils::decode_srcset($img->getAttribute('srcset'));

					foreach ($srcset_items as &$srcset_item) {
						$new_url = $this->rewrite_url_if_needed($srcset_item['url'], $proxy_all);

						// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
						if ($new_url != $srcset_item['url']) {
							$srcset_item['url'] = $new_url;
							$need_saving = true;
						}
					}

					$img->setAttribute('srcset', RSSUtils::encode_srcset($srcset_items));
				}
			}

			// video elements
			$vids = $xpath->query('//video');

			foreach ($vids as $vid) {
				// video elements can have the source URL in the 'src' attribute or nested <source> elements
				foreach (['poster', 'src'] as $video_attr) {
					// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
					if ($vid->hasAttribute($video_attr)) {
						$orig_val = $vid->getAttribute($video_attr);
						$new_val = $this->rewrite_url_if_needed($orig_val, $proxy_all);

						// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
						if ($new_val != $orig_val) {
							$vid->setAttribute($video_attr, $new_val);
							$need_saving = true;
						}
					}
				}

				// <source> must have the 'src' attribute, and must not have the 'srcset' attribute,
				// when used with <video>
				$video_sources = $xpath->query('source', $vid);

				foreach ($video_sources as $video_source) {
					$old_src = $video_source->getAttribute('src');
					$new_src = $this->rewrite_url_if_needed($old_src, $proxy_all);

					// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
					if ($new_src != $old_src) {
						$video_source->setAttribute('src', $new_src);
						$need_saving = true;
					}
				}
			}

			// picture elements
			$pictures = $xpath->query('//picture');

			foreach ($pictures as $picture) {
				// <source> must have the 'srcset' attribute, and must not have the 'src' attribute,
				// when used with <picture>
				$picture_sources = $xpath->query('source', $picture);

				foreach ($picture_sources as $picture_source) {
					$srcset_items = RSSUtils::decode_srcset($picture_source->getAttribute('srcset'));

					foreach ($srcset_items as &$srcset_item) {
						$new_url = $this->rewrite_url_if_needed($srcset_item['url'], $proxy_all);

						if ($new_url != $srcset_item['url']) {
							$srcset_item['url'] = $new_url;
							$need_saving = true;
						}
					}

					$picture_source->setAttribute('srcset', RSSUtils::encode_srcset($srcset_items));
				}
			}
		}

		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($need_saving) $article["content"] = $doc->saveHTML();

		return $article;
	}

	function hook_prefs_tab($args) {
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($args != "prefFeeds") return;
		?>

		<div class="plugin-prefs-pane"
			title="<i class='material-icons'>extension</i> <?= __('Image proxy settings (af_proxy_http)') ?>">

			<form>

				<?= \Controls\pluginhandler_tags($this, "save") ?>

				

				<fieldset>
					<label class="checkbox">
						<?= \Controls\checkbox_tag("proxy_all", $this->host->get($this, "proxy_all")) ?>
						<?=  __("Enable proxy for all remote images.") ?>
					</label>
				</fieldset>

				<hr/>

				<?= \Controls\submit_tag(__("Save")) ?>
			</form>
		</div>
		<?php
	}

	function save() : void {
		$proxy_all = checkbox_to_sql_bool($_POST["proxy_all"] ?? "");

		$this->host->set($this, "proxy_all", $proxy_all);

		echo __("Configuration saved");
	}

	function api_version() {
		return 2;
	}
}
