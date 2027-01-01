<?php
	$op = $_REQUEST['op'] ?? '';
	$method = !empty($_REQUEST['subop']) ?
		$_REQUEST['subop'] :
		$_REQUEST["method"] ?? false;

	if (!$method)
		$method = 'index';
	else
		$method = strtolower($method);

	// Public calls compatibility shim
	if (in_array($op, ['rss', 'getUnread', 'getProfiles', 'share'])) {
		$query_string = $_SERVER['QUERY_STRING'] ?? '';
		header('Location: public.php?' . htmlspecialchars($query_string, ENT_QUOTES, 'UTF-8'));
		return;
	}

	$csrf_token = $_POST['csrf_token'] ?? "";

	require_once __DIR__ . '/include/autoload.php';
	require_once __DIR__ . '/include/sessions.php';

	$op = clean($op);
	$method = clean($method);

	startup_gettext();

	if (!init_plugins()) {
		return;
	}

	header("Content-Type: application/json; charset=utf-8");

	if (Config::get(Config::SINGLE_USER_MODE)) {
		UserHelper::authenticate("admin", null);
	}

	if (!empty($_SESSION["uid"])) {
		if (!Sessions::validate_session()) {
			header("Content-Type: application/json");
			print Errors::to_json(Errors::E_UNAUTHORIZED);

			return;
		}
		UserHelper::load_user_plugins($_SESSION["uid"]);
	}

	if (Config::is_migration_needed()) {
		print Errors::to_json(Errors::E_SCHEMA_MISMATCH);

		return;
	}

	// These are exposed to templates as globals; Feeds::subscribeToFeed(),
	// Pref_Feeds and Pref_Prefs read them via `global`. Keep the assignments
	// until those call sites are converted.
	$purge_intervals = Feeds::_get_purge_intervals();
	$update_intervals = Feeds::_get_update_intervals();
	$update_intervals_nodefault = Feeds::_get_update_intervals(with_default: false);

	$access_level_names = [
		UserHelper::ACCESS_LEVEL_DISABLED 	=> __("Disabled"),
		UserHelper::ACCESS_LEVEL_READONLY 	=> __("Read Only"),
		UserHelper::ACCESS_LEVEL_USER			=> __("User"),
		UserHelper::ACCESS_LEVEL_POWERUSER	=> __("Power User"),
		UserHelper::ACCESS_LEVEL_ADMIN		=> __("Administrator")
	];

	// shortcut syntax for plugin methods (?op=plugin--pmethod&...params)
	/* if (str_contains($op, PluginHost::PUBLIC_METHOD_DELIMITER)) {
		list ($plugin, $pmethod) = explode(PluginHost::PUBLIC_METHOD_DELIMITER, $op, 2);

		// Disabled: this rewrote $op into "pluginhandler" and injected $_REQUEST["plugin"].
		// PluginHost::lookup_handler() below resolves plugin handlers directly, so the
		// rewrite is no longer needed.
		$_REQUEST["plugin"] = $plugin;
		$method = $pmethod;
		$op = "pluginhandler";
	} */

	// $op = str_replace(, "_", $op);

	$override = PluginHost::getInstance()->lookup_handler($op, $method);

	if (class_exists($op) || $override) {

		if (str_starts_with($method, "_")) {
			user_error("Refusing to invoke method $method of handler $op which starts with underscore.", E_USER_WARNING);
			header("Content-Type: application/json");
			print Errors::to_json(Errors::E_UNAUTHORIZED);

			return;
		}

		if ($override) {
			$handler = $override;
		} else {
			$reflection = new ReflectionClass($op);
			$handler = $reflection->newInstanceWithoutConstructor();
		}

		if (implements_interface($handler, 'IHandler')) {

			$handler->__construct($_REQUEST);

			if (validate_csrf($csrf_token) || $handler->csrf_ignore($method)) {

				$before = $handler->before($method);

				if ($before) {
					if ($method && method_exists($handler, $method)) {
						$reflection = new ReflectionMethod($handler, $method);

						if ($reflection->getNumberOfRequiredParameters() == 0) {
							$handler->{$method}();
						} else {
							user_error("Refusing to invoke method $method of handler $op which has required parameters.", E_USER_WARNING);
							header("Content-Type: application/json");

							print Errors::to_json(Errors::E_UNAUTHORIZED);
						}
					} else {
						if (method_exists($handler, "catchall")) {
							$handler->catchall($method);
						} else {
							header("Content-Type: application/json");

							print Errors::to_json(Errors::E_UNKNOWN_METHOD, ["info" => $handler::class . "->$method"]);
						}
					}

					$handler->after();
					return;
				} else {
					header("Content-Type: application/json");
					print Errors::to_json(Errors::E_UNAUTHORIZED);

					return;
				}
			} else {
				// A bad token is usually a stale tab: the session expired, the page kept
				// polling, and the token it sends belongs to a session that no longer
				// exists. Looking for a token in the session cannot tell that apart - in
				// SINGLE_USER_MODE the auto-login re-authenticates before dispatch and
				// issues a fresh one. The request origin can: a same-origin request is that
				// stale tab, anything else is worth a warning.
				$origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? $_SERVER['HTTP_REFERER'] ?? '');
				$same_origin = $origin !== '' && Config::matchesSelfUrl($origin);

				if ($same_origin === true) {
					header("Content-Type: application/json");
					print Errors::to_json(Errors::E_UNAUTHORIZED, ["info" => "session expired"]);

					return;
				}

				user_error("Refusing to invoke method $method of handler $op with invalid CSRF token.", E_USER_WARNING);
				header("Content-Type: application/json");
				print Errors::to_json(Errors::E_UNAUTHORIZED);

				return;
			}
		}
	}

	header("Content-Type: application/json");
	print Errors::to_json(Errors::E_UNKNOWN_METHOD, [ "info" => (isset($handler) ? $handler::class : "UNKNOWN:".$op) . "->$method"]);

