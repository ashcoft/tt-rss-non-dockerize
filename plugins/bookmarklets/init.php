<?php
class Bookmarklets extends Plugin {

	/** @var PluginHost $host */
	private $host;

	function about() {
		return [null,
			"Easy feed subscription and web page sharing using bookmarklets",
			"fox",
			false,
			"https://tt-rss.org/docs/Share-Anything.html"];
  }

	function init($host) {
		$this->host = $host;

		$host->add_hook($host::HOOK_PREFS_TAB, $this);
	}

	function is_public_method($method) {
		return in_array($method, ["subscribe", "sharepopup"]);
	}

	function subscribe() : void {
		if (Config::get(Config::SINGLE_USER_MODE)) {
			UserHelper::login_sequence();
		}

		if (empty($_SESSION["uid"])) {
			Handler_Public::_render_login_form($this->host->get_public_method_url($this, "subscribe"));
			return;
		}

		$feed_url = clean($_REQUEST["feed_url"] ?? "");
		$csrf_token = clean($_POST["csrf_token"] ?? "");
		$prefill = $this->_read_prefill(intval($_SESSION["uid"]));

		header('Content-Type: text/html; charset=utf-8');
		?>
		<!DOCTYPE html>
		<html>
		<head>
			<title><?= __("Subscribe to feed...") ?></title>
			<?= javascript_tag("js/utility.js") ?>
			<?= javascript_tag("js/common.js") ?>
			<meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
			<link rel="shortcut icon" type="image/png" href="images/favicon.png">
			<link rel="icon" type="image/png" sizes="72x72" href="images/favicon-72px.png">
			<style type="text/css">
				@media (prefers-color-scheme: dark) {
					body {
						background : #303030;
					}
				}

				body.css_loading * {
					display : none;
				}
			</style>
			<?= Config::get_override_links() ?>
		</head>
		<body class='flat ttrss_utility css_loading'>
		<div class="container">
		<h1><?= __("Subscribe to feed...") ?></h1>
		<div class='content'>
		<?php

		if (!$feed_url || !validate_csrf($csrf_token)) {
			$this->_render_form($prefill, $feed_url);
		} else {
			$this->_submit($prefill, $feed_url);
		}
		?>
		</div>
		</div>
		</body>
		</html>
		<?php
	}

	/**
	 * The category, interval and credentials a bookmarklet may prefill.
	 *
	 * The category, the interval and the auth flag can ride in the query string, so a
	 * category-specific bookmarklet prefills the form. Credentials come from the POST body
	 * only: a password in a URL lands in browser history, in the proxy log and in the referer.
	 *
	 * @return array{cat_id: int, update_interval: int, need_auth: bool, login: string, pass: string}
	 */
	private function _read_prefill(int $uid): array {

		$cat_id = intval($_POST["cat_id"] ?? $_GET["cat_id"] ?? 0);

		// ttrss_feeds.cat_id has a foreign key, so an unknown category would make the
		// insert fail. Fall back to Uncategorized instead.
		if (in_array($cat_id, $this->_get_category_ids($uid), true) === false) {
			$cat_id = 0;
		}

		$update_interval = intval($_POST["update_interval"] ?? $_GET["update_interval"] ?? 0);

		// A prefilled interval the select does not offer would leave its first option
		// selected in the browser, and that option is "disable updates".
		if (array_key_exists($update_interval, Feeds::_get_update_intervals()) === false) {
			$update_interval = 0;
		}

		return [
			"cat_id" => $cat_id,
			"update_interval" => $update_interval,
			"need_auth" => !empty($_POST["need_auth"]) || !empty($_GET["need_auth"]),
			"login" => (string) ($_POST["login"] ?? ""),
			"pass" => (string) ($_POST["pass"] ?? ""),
		];
	}

	/**
	 * The form that prefills a new subscription.
	 *
	 * @param array{cat_id: int, update_interval: int, need_auth: bool, login: string, pass: string} $prefill
	 */
	private function _render_form(array $prefill, string $feed_url): void {

		// The form echoes both numbers into attributes, so escape them once here.
		$cat_id_html = htmlspecialchars((string)$prefill["cat_id"]);
		$update_interval_html = htmlspecialchars((string)$prefill["update_interval"]);
		?>
		<form method="post" action='public.php'>
			<?= \Controls\public_method_tags($this, "subscribe") ?>
			<?= \Controls\hidden_tag("csrf_token", $_SESSION["csrf_token"]) ?>

			<fieldset>
				<label for="feed_url"><?= __("Feed or site URL:") ?></label>
				<input id="feed_url" style="width: 300px" required="1" name="feed_url" value="<?= htmlspecialchars($feed_url) ?>">
			</fieldset>

			<fieldset>
				<label for="cat_id"><?= __("Category:") ?></label>
				<?= \Controls\select_feeds_cats("cat_id", (int) $cat_id_html, [], true, null, 0, "cat_id") ?>
			</fieldset>

			<fieldset>
				<label for="update_interval"><?= __("Update interval:") ?></label>
				<?= \Controls\select_hash("update_interval", (int) $update_interval_html, Feeds::_get_update_intervals(), [], "update_interval") ?>
			</fieldset>

			<fieldset>
				<label for="need_auth"><?= __("This feed requires authentication") ?></label>
				<?= \Controls\checkbox_tag("need_auth", !empty($prefill["need_auth"]), "on", [], "need_auth") ?>
			</fieldset>

			<fieldset>
				<label for="login"><?= __("Login:") ?></label>
				<input id="login" name="login" autocomplete="off" value="<?= htmlspecialchars($prefill["login"]) ?>">
			</fieldset>

			<fieldset>
				<label for="pass"><?= __("Password:") ?></label>
				<input id="pass" type="password" name="pass" autocomplete="off" value="" placeholder="<?= $prefill["pass"] !== "" ? __("saved password") : "" ?>">
			</fieldset>

			<button class="alt-primary" type="submit">
				<?= __("Subscribe") ?>
			</button>

			<a href="index.php"><?= __("Return to Tiny Tiny RSS") ?></a>
		</form>
		<?php
	}

	/**
	 * @param array{cat_id: int, update_interval: int, need_auth: bool, login: string, pass: string} $prefill
	 */
	private function _submit(array $prefill, string $feed_url): void {

		$rc = Feeds::_subscribe($feed_url, $prefill["cat_id"],
			$prefill["need_auth"] === true ? $prefill["login"] : "",
			$prefill["need_auth"] === true ? $prefill["pass"] : "",
			$prefill["update_interval"]);

		$feed_urls = $this->_print_result($rc, $feed_url);

		if ($feed_urls) {
			$this->_render_multi_feed_form($feed_urls, $prefill);
		}

		$feed_id = intval($rc['feed_id']
			?? ($rc['code'] <= 2 ? Feeds::_find_by_url($feed_url, intval($_SESSION['uid'])) : 0));

		if ($feed_id) {
			?>
			<form method='GET' action="<?= htmlspecialchars(Config::get_self_url() . "/prefs.php") ?>">
				<input type='hidden' name='tab' value='feeds'>
				<input type='hidden' name='method' value='editfeed'>
				<input type='hidden' name='methodparam' value="<?= $feed_id ?>">
				<button class='alt-info' type='submit'><?= __("Edit subscription options") ?></button>
				<a href='index.php'><?= __("Return to Tiny Tiny RSS") ?></a>
			</form>
			<?php
		} else if (!$feed_urls) {
			?>
			<a href='index.php'><?= __("Return to Tiny Tiny RSS") ?></a>
			<?php
		}
	}

	/**
	 * Print what Feeds::_subscribe() did, and hand back the choice of feeds it found.
	 *
	 * @param array<string, mixed> $rc
	 * @return false|array<string, string>
	 */
	private function _print_result(array $rc, string $feed_url) {

		switch ($rc['code']) {
			case 0:
				print_warning(T_sprintf("Already subscribed to <b>%s</b>.", $feed_url));
				break;
			case 1:
				print_notice(T_sprintf("Subscribed to <b>%s</b>.", $feed_url));
				break;
			case 2:
				print_error(T_sprintf("Could not subscribe to <b>%s</b>.", $feed_url));
				break;
			case 3:
				print_error(T_sprintf("No feeds found in <b>%s</b>.", $feed_url));
				break;
			case 4:
				return $rc["feeds"];
			case 5:
				print_error(T_sprintf("Could not subscribe to <b>%s</b>.<br>Can't download the Feed URL.", $feed_url));
				break;
			case 9:
				print_error(__("Invalid update interval."));
				break;
		}

		return false;
	}

	/**
	 * The subscription is ambiguous: offer the feeds the URL advertised.
	 *
	 * @param array<string, string> $feed_urls
	 * @param array{cat_id: int, update_interval: int, need_auth: bool, login: string, pass: string} $prefill
	 */
	private function _render_multi_feed_form(array $feed_urls, array $prefill): void {
		?>
		<form method='post' action='public.php'>
			<?= \Controls\public_method_tags($this, "subscribe") ?>
			<?= \Controls\hidden_tag("csrf_token", $_SESSION["csrf_token"]) ?>
			<?= \Controls\hidden_tag("cat_id", htmlspecialchars((string)$prefill["cat_id"])) ?>
			<?= \Controls\hidden_tag("update_interval", htmlspecialchars((string)$prefill["update_interval"])) ?>
			<?php if ($prefill["need_auth"] === true) { ?>
				<?= \Controls\hidden_tag("need_auth", "on") ?>
				<p class="feed_auth_note"><?= __("Credentials are not carried over; add them in the subscription options.") ?></p>
			<?php } ?>

			<fieldset>
				<label for='feed_url_select' style='display : inline'><?= __("Multiple feed URLs found:") ?></label>
				<select name='feed_url' id='feed_url_select'>
				<?php foreach ($feed_urls as $url => $name) { ?>
					<option value="<?= htmlspecialchars($url) ?>"><?= htmlspecialchars($name) ?></option>
				<?php } ?>
				</select>
			</fieldset>

			<button class='alt-primary' type='submit'><?= __("Subscribe to selected feed") ?></button>
			<a href='index.php'><?= __("Return to Tiny Tiny RSS") ?></a>
		</form>
		<?php
	}

	/**
	 * Category ids owned by a user, so a prefill cannot point at someone else's category.
	 *
	 * @return array<int>
	 */
	private function _get_category_ids(int $uid): array {
		$sth = Db::pdo()->prepare("SELECT id FROM ttrss_feed_categories WHERE owner_uid = ?");
		$sth->execute([$uid]);

		return array_map('intval', $sth->fetchAll(PDO::FETCH_COLUMN));
	}

	function sharepopup() : void {
		if (Config::get(Config::SINGLE_USER_MODE)) {
			UserHelper::login_sequence();
		}

		header('Content-Type: text/html; charset=utf-8');
		?>
		<!DOCTYPE html>
		<html>
		<head>
			<title><?= __("Share with Tiny Tiny RSS") ?></title>
			<?= javascript_tag("js/utility.js") ?>
			<?= javascript_tag("js/common.js") ?>
			<meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
			<link rel="shortcut icon" type="image/png" href="images/favicon.png">
			<link rel="icon" type="image/png" sizes="72x72" href="images/favicon-72px.png">
			<style type="text/css">
				@media (prefers-color-scheme: dark) {
					body {
						background : #303030;
					}
				}

				body.css_loading * {
					display : none;
				}
			</style>
			<?= Config::get_override_links() ?>
		</head>
		<body class='flat ttrss_utility share_popup css_loading'>
		<div class="content">

		<?php
			if ($_SESSION["uid"]) {

				$action = clean($_REQUEST["action"] ?? "");

				if ($action == 'share' && validate_csrf(clean($_POST['csrf_token'] ?? ''))) {

					$title = strip_tags(clean($_REQUEST["title"]));
					$url = strip_tags(clean($_REQUEST["url"]));
					$content = strip_tags(clean($_REQUEST["content"]));
					$labels = strip_tags(clean($_REQUEST["labels"]));

					Article::_create_published_article($title, $url, $content, $labels,
						$_SESSION["uid"]);

					?>
					<script type="text/javascript">
						window.close();
					</script>
					<?php

				} else {
					$title = htmlspecialchars(clean($_REQUEST["title"]));
					$url = htmlspecialchars(clean($_REQUEST["url"]));

					?>
					<form method='post' action='public.php'>

						<?= \Controls\public_method_tags($this, "sharepopup") ?>
						<?= \Controls\hidden_tag("csrf_token", $_SESSION["csrf_token"]) ?>
						<?= \Controls\hidden_tag("action", "share") ?>

						<fieldset>
							<label for="share_title"><?= __("Title:") ?></label>
							<input id="share_title" style='width : 270px' name='title' value="<?= $title ?>">
						</fieldset>

						<fieldset>
							<label for="share_url"><?= __("URL:") ?></label>
							<input id="share_url" style='width : 270px' name='url' value="<?= $url ?>">
						</fieldset>

						<fieldset>
							<label for="share_content"><?= __("Content:") ?></label>
							<input id="share_content" style='width : 270px' name='content' value="">
						</fieldset>

						<fieldset>
							<label for="labels_value"><?= __("Labels:") ?></label>
							<input style='width : 270px' name='labels' id="labels_value"
								placeholder='Alpha, Beta, Gamma' value="">
							<!-- <div class="autocomplete" id="labels_choices"
								style="display : block"></div> -->
						</fieldset>

						<hr/>

						<fieldset>
							<?= \Controls\submit_tag(__("Share")) ?>
							<?= \Controls\button_tag(__("Cancel"), "", ["onclick" => "window.close()"]) ?>
							<span class="text-muted small"><?= __("Shared article will appear in the Published feed.") ?></span>
						</fieldset>

					</form>
					<?php

				}

			} else {
				$return_to = $this->host->get_public_method_url($this, "sharepopup");
			?>

			<?= format_error("Not logged in") ?>

			<form action="public.php?return=<?= urlencode($return_to) ?>" method="post">

				<input type="hidden" name="op" value="login">

				<fieldset>
					<label for="login"><?= __("Login:") ?></label>
					<input name="login" id="login" type="text"
							onchange="fetchProfiles()" onfocus="fetchProfiles()" onblur="fetchProfiles()"
							required="1" value="<?= $_SESSION["fake_login"] ?>" />
				</fieldset>

				<fieldset>
					<label for="password"><?= __("Password:") ?></label>

					<input type="password" id="password" name="password" required="1"
							class="input input-text"
							value="<?= $_SESSION["fake_password"] ?>"/>
				</fieldset>

				<hr/>

				<fieldset>
					<label> </label>

					<button type="submit" class="alt-primary"><?= __('Log in') ?></button>
				</fieldset>

			</form>
			<?php
			}
		?>
		</div>
		</body>
		</html>
		<?php
	}

	function hook_prefs_tab($args) {
		if ($args != "prefFeeds")
			return;

			$bm_subscribe_url = $this->host->get_public_method_url($this, "subscribe");
			$bm_share_url = $this->host->get_public_method_url($this, "sharepopup");

			$confirm_str = str_replace("'", "\'", __('Subscribe to %s in Tiny Tiny RSS?'));

			$bm_subscribe_url = htmlspecialchars("javascript:{if(confirm('$confirm_str'.replace('%s',window.location.href)))window.location.href='$bm_subscribe_url&feed_url='+encodeURIComponent(window.location.href)}");
			$bm_share_url = htmlspecialchars("javascript:(function(){var d=document,w=window,e=w.getSelection,k=d.getSelection,x=d.selection,s=(e?e():(k)?k():(x?x.createRange().text:0)),f='$bm_share_url',l=d.location,e=encodeURIComponent,g=f+'&title='+((e(s))?e(s):e(document.title))+'&url='+e(l.href);function a(){if(!w.open(g,'t','toolbar=0,resizable=0,scrollbars=1,status=1,width=500,height=250')){l.href=g;}}a();})()");
		?>

		<div
			title="<i class='material-icons'>bookmark</i> <?= __('Bookmarklets') ?>">

			<h3><?= __("Drag the link below to your browser toolbar, open the feed you're interested in in your browser and click on the link to subscribe to it.") ?></h3>

			<label class='plugin-bookmarklet'>
				<a href="<?= $bm_subscribe_url ?>"><?= __('Subscribe in Tiny Tiny RSS') ?></a>
			</label>

			<h3><?= __("Use this bookmarklet to publish arbitrary pages using Tiny Tiny RSS") ?></h3>

			<label class='plugin-bookmarklet'>
				<a href="<?= $bm_share_url ?>"><?= __('Share with Tiny Tiny RSS') ?></a>
			</label>

			<?= \Controls\button_tag(\Controls\icon("help") . " " . __("More info..."), "",
									["class" => 'alt-info', "onclick" => "window.open('https://tt-rss.org/docs/Share-Anything.html', '_blank', 'noreferrer')"]) ?>

		</div>

		<?php
	}

	function api_version() {
		return 2;
	}

}
