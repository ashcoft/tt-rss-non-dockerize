<?php
/**
 * Vue shell for Tiny Tiny RSS.
 *
 * Rendered by index.php when a production build is present. It replaces the
 * legacy markup that used to live inline in index.php: the widget tree, the
 * AMD loader bootstrap and the Dojo-specific plugin hooks are gone, and the
 * Vue bundle owns the DOM from #vue-app down.
 *
 * What PHP still provides here is everything the client cannot compute:
 *   - the session CSRF token the adapter sends with every backend.php call
 *   - the user's theme and per-user/per-plugin stylesheets
 *   - the PWA manifest and icons
 *
 * User-specific output is emitted only when authenticated: those helpers
 * (print_user_stylesheet, plugin CSS/JS) assume a loaded user and throw
 * otherwise.
 */

/** @var string $csrf_token */
/** @var bool $authenticated */

// Reflect the user's locale on <html>. Prefs::USER_LANGUAGE stores values like
// "en_US"; HTML wants a BCP-47 tag ("en-US"). "auto" and empty mean "no
// explicit choice", which is what the default is.
$html_lang = 'en';

if ($authenticated === true) {
	$lang_pref = (string)Prefs::get(Prefs::USER_LANGUAGE, $_SESSION['uid'], $_SESSION['profile'] ?? null);

	if ($lang_pref !== '' && $lang_pref !== 'auto') {
		$html_lang = str_replace('_', '-', $lang_pref);
	}
}
?>
<!DOCTYPE html>
<html lang="<?= htmlspecialchars($html_lang, ENT_QUOTES, 'UTF-8') ?>">
<head>
	<title>Tiny Tiny RSS</title>
	<meta name="viewport" content="initial-scale=1,width=device-width" />

	<?php
	if ($authenticated === true) {
		if (empty($_SESSION["safe_mode"]) === true) {
			$theme = Prefs::get(Prefs::USER_CSS_THEME, $_SESSION['uid'], $_SESSION['profile'] ?? null);

			if ($theme === "" || theme_exists("$theme") === false) {
				$theme = Config::get(Config::DEFAULT_LIGHT_THEME);
			}

			if (theme_exists("$theme") === true) {
				echo stylesheet_tag(get_theme_path($theme), ['id' => 'theme_css']);
			}
		}
	} else {
		// The login page should use the same default theme as the app.
		$theme = Config::get(Config::DEFAULT_LIGHT_THEME);

		if (theme_exists("$theme") === true) {
			echo stylesheet_tag(get_theme_path($theme), ['id' => 'theme_css']);
		}
	}

	$theme = $theme ?? Config::get(Config::DEFAULT_LIGHT_THEME);
	$boot_dark = preg_match('/(night|dark)/i', (string) $theme) === 1;
	?>

	<?= Config::get_override_links() ?>

	<script type="text/javascript">
		const __csrf_token = "<?= $csrf_token ?>";
		// `const` at top level does not create a window property, and the Vue
		// adapter reads this global first so it does not have to re-fetch the
		// shell (which can return a different session's copy).
		window.__csrf_token = __csrf_token;

		const __default_light_theme = "<?= get_theme_path(Config::get(Config::DEFAULT_LIGHT_THEME), 'themes/light.css') ?>";
		const __default_dark_theme = "<?= get_theme_path(Config::get(Config::DEFAULT_DARK_THEME), 'themes/night.css') ?>";
		// prefs.php serves this shell and asks the app to open the preferences
		// dialog on mount.
		window.__open_preferences = <?= !empty($open_preferences) ? 'true' : 'false' ?>;

		// Version of the code that rendered this page. The Updates panel compares
		// it with the installed tag to tell "reload still pending" from "this page
		// already runs the new files".
		window.__ttrss_version = "<?= htmlspecialchars((string) Config::get_version()) ?>";
		// Name of the theme whose stylesheet was loaded above. The Vue app applies
		// the matching palette from it before the first paint, so a signed-out
		// visitor follows a dark default theme instead of always rendering the
		// login screen with the light palette.
		window.__ttrss_theme = "<?= htmlspecialchars((string) $theme) ?>";
	</script>

	<?php
	// Plugin JS still registers callbacks against the legacy PluginHost
	// global. Provide the same tiny registry before those scripts run so
	// plugin-provided Select-menu and hotkey handlers can be dispatched by
	// the Vue app. The hook numbers mirror js/PluginHost.js.
	?>
	<script type="text/javascript">
		window.PluginHost = window.PluginHost || {
			HOOK_ARTICLE_RENDERED: 1,
			HOOK_ARTICLE_RENDERED_CDM: 2,
			HOOK_ARTICLE_SET_ACTIVE: 3,
			HOOK_FEED_SET_ACTIVE: 4,
			HOOK_FEED_LOADED: 5,
			HOOK_ARTICLE_EXPANDED: 6,
			HOOK_ARTICLE_COLLAPSED: 7,
			HOOK_PARAMS_LOADED: 8,
			HOOK_RUNTIME_INFO_LOADED: 9,
			HOOK_FLOATING_TITLE: 10,
			HOOK_INIT_COMPLETE: 11,
			HOOK_HEADLINE_RENDERED: 12,
			HOOK_COUNTERS_RECEIVED: 13,
			HOOK_COUNTERS_PROCESSED: 14,
			HOOK_HEADLINE_MUTATIONS: 15,
			HOOK_HEADLINE_MUTATIONS_SYNCED: 16,
			HOOK_HEADLINES_RENDERED: 17,
			HOOK_HEADLINES_SCROLL_HANDLER: 18,
			HOOK_HEADLINE_TOOLBAR_SELECT_MENU_ITEM2: 19,
			hooks: [],
			register: function (name, callback) {
				if (typeof this.hooks[name] === 'undefined')
					this.hooks[name] = [];
				this.hooks[name].push(callback);
			},
			run: function (name, args) {
				if (typeof this.hooks[name] !== 'undefined')
					for (let i = 0; i < this.hooks[name].length; i++)
						this.hooks[name][i](args);
			},
			run_until: function (name, check, ...args) {
				if (typeof this.hooks[name] !== 'undefined')
					for (let i = 0; i < this.hooks[name].length; i++)
						if (this.hooks[name][i](args) === check)
							return true;
				return false;
			},
			unregister: function (name, callback) {
				if (typeof this.hooks[name] !== 'undefined')
					for (let i = 0; i < this.hooks[name].length; i++)
						if (this.hooks[name][i] === callback)
							this.hooks[name].splice(i, 1);
			}
		};
	</script>

        <?php
        // Vue-safe globals for plugin JS: App/Headlines/Feeds/Article/Notify,
        // xhr, __, Plugins and PluginDialog. No Dojo/Dijit/AMD runtime.
        ?>
        <?= javascript_tag('js/plugin-sdk.js') ?>

	<?php
	if ($authenticated === true) {
		UserHelper::print_user_stylesheet();
	}
	?>

	<?php
	if ($authenticated === true) {
		?>
		<style type="text/css">
		<?php
		foreach (PluginHost::getInstance()->get_plugins() as $p) {
			$css = $p->get_css();

			if ($css !== "") {
				echo $css;
			}
		}
		?>
		</style>
		<?php
	}
	?>

	<link rel="shortcut icon" type="image/png" href="images/favicon.png"/>
	<link rel="icon" type="image/png" sizes="72x72" href="images/favicon-72px.png" />

	<!-- Progressive Web App: installable, launches standalone on mobile. -->
	<link rel="manifest" href="manifest.webmanifest"/>
	<meta name="theme-color" content="#257aa7" media="(prefers-color-scheme: light)"/>
	<meta name="theme-color" content="#303030" media="(prefers-color-scheme: dark)"/>
	<link rel="apple-touch-icon" href="images/icon-192.png"/>
	<meta name="apple-mobile-web-app-capable" content="yes"/>
	<meta name="mobile-web-app-capable" content="yes"/>
	<meta name="apple-mobile-web-app-status-bar-style" content="default"/>
	<meta name="apple-mobile-web-app-title" content="Tiny Tiny RSS"/>

	<?= VueAssets::tags() ?>

	<style type="text/css">
		@media (prefers-color-scheme: dark) {
			body {
				background : #303030;
			}
		}
	</style>
	<style type="text/css">
		/* Boot splash, removed by main.ts once the Vue app mounts. */
		.app-boot {
			position : fixed;
			inset : 0;
			z-index : 9999;
			display : grid;
			place-content : center;
			justify-items : center;
			gap : 14px;
			background : #f4f4f4;
			color : #257aa7;
			transition : opacity 240ms ease, visibility 240ms ease;
		}

		.app-boot-mark {
			animation : app-boot-pulse 1600ms ease-in-out infinite;
		}

		.app-boot-word {
			color : #333;
			font : 600 1rem/1.2 system-ui, sans-serif;
			letter-spacing : 0.01em;
		}

		.app-boot-bar {
			width : 148px;
			height : 3px;
			overflow : hidden;
			border-radius : 99px;
			background : rgb(37 122 167 / 18%);
		}

		.app-boot-bar span {
			display : block;
			width : 40%;
			height : 100%;
			border-radius : inherit;
			background : currentColor;
			animation : app-boot-slide 1100ms ease-in-out infinite;
		}

		.app-boot-hint {
			color : rgb(51 51 51 / 60%);
			font : 400 0.8rem/1.2 system-ui, sans-serif;
		}

		.app-boot.app-boot-done {
			opacity : 0;
			visibility : hidden;
		}

		@keyframes app-boot-pulse {
			0%, 100% { opacity : 0.55; transform : scale(0.96); }
			50% { opacity : 1; transform : scale(1); }
		}

		@keyframes app-boot-slide {
			0% { transform : translateX(-120%); }
			100% { transform : translateX(320%); }
		}

		@media (prefers-color-scheme: dark) {
			.app-boot {
				background : #303030;
				color : #66b8e0;
			}

			.app-boot-word {
				color : #e0e0e0;
			}

			.app-boot-hint {
				color : rgb(224 224 224 / 60%);
			}

			.app-boot-bar {
				background : rgb(102 184 224 / 20%);
			}
		}

		.app-boot.app-boot--dark {
			background : #303030;
			color : #66b8e0;
		}

		.app-boot.app-boot--dark .app-boot-word {
			color : #e0e0e0;
		}

		.app-boot.app-boot--dark .app-boot-hint {
			color : rgb(224 224 224 / 60%);
		}

		.app-boot.app-boot--dark .app-boot-bar {
			background : rgb(102 184 224 / 20%);
		}

		@media (prefers-reduced-motion: reduce) {
			.app-boot {
				transition : none;
			}

			.app-boot-mark,
			.app-boot-bar span {
				animation : none;
			}
		}
	</style>

	<noscript>
		<style type="text/css">#app-boot { display : none !important; }</style>
		<?= stylesheet_tag(get_theme_path(Config::get(Config::DEFAULT_LIGHT_THEME), "themes/light.css")) ?>
		<p style="margin : 16px">
			<?= __('Javascript is disabled. Please enable it.') ?>
		</p>
	</noscript>

	<meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
	<meta name="referrer" content="no-referrer"/>
</head>

<body class="flat ttrss_main ttrss_index">
<?php
if ($authenticated !== true) {
	// login_sequence() was called with $render_login_form = false, so the Vue
	// app is responsible for the login UI. It calls public.php?op=login and
	// re-reads the CSRF token on success.
	?>
	<noscript class="alert alert-error"><?= __('Javascript is disabled. Please enable it.') ?></noscript>
	<?php
}
?>

<div id="app-boot" class="app-boot<?= $boot_dark === true ? ' app-boot--dark' : '' ?>" role="status" aria-live="polite">
        <div class="app-boot-mark" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                        <path d="M4 11a9 9 0 0 1 9 9" />
                        <path d="M4 4a16 16 0 0 1 16 16" />
                        <circle cx="5" cy="19" r="1.5" fill="currentColor" stroke="none" />
                </svg>
        </div>
        <div class="app-boot-word">Tiny Tiny RSS</div>
        <div class="app-boot-bar" aria-hidden="true"><span></span></div>
        <div class="app-boot-hint"><?= __('Loading Tiny Tiny RSS...') ?></div>
</div>
<div id="vue-app"></div>

<?php
// Plugin JS is still emitted for the plugins that ship it, guarded so a
// failure cannot break the app. Plugins written against the removed
// Dojo/Dijit globals no longer run. Skipped when unauthenticated: these hooks
// assume a loaded user.
if ($authenticated === true) {
	foreach (PluginHost::getInstance()->get_plugins() as $n => $p) {
		$script = $p->get_js();

		if ($script !== "") {
			echo "<script type='text/javascript'>try {\n$script\n} catch (e) {\n"
				. "console.warn('failed to initialize plugin JS: " . $n . "', e);\n}</script>";
		}
	}
}
?>
</body>
</html>
