<?php
class Prefs_Effective_Config extends Plugin {
	private const CONFIG_KEYS_TO_MASK = ['DB_PASS', 'ENCRYPTION_KEY'];
	private const PARAM_TYPE_TO_NAME = [
		Config::T_BOOL => 'boolean',
		Config::T_STRING => 'string',
		Config::T_INT => 'integer',
	];

	/** @return array<null|float|string|bool> */
	function about() {
		return [
			null, // version
			'Shows your effective tt-rss config @ Preferences --> System', // description
			'wn', // author
			false, // is system
			'https://github.com/tt-rss/tt-rss-plugin-prefs-effective-config', // more info URL
		];
	}

	/** @return int */
	function api_version() {
		return 2;
	}

	/**
	 * @param PluginHost $host
	 *
	 * @return void
	 */
	function init($host) {
		$host->add_hook($host::HOOK_PREFS_TAB, $this);
	}

	function get_js() {
		return (string) file_get_contents(__DIR__ . '/init.js');
	}

	/**
	 * @param string $tab
	 * @return void
	 */
	function hook_prefs_tab($tab) {
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if ($tab != 'prefSystem' || !self::is_admin()) {
			return;
		}
?>
		<div class="plugin-prefs-pane" data-plugin-load="Plugins.Prefs_Effective_Config.load" title='<i class="material-icons">subject</i> <?= __('Effective Config') ?>'>
			
			<span class='loading'><?= __('Loading, please wait...') ?></span>
		</div>
<?php
	}

	function get_effective_config(): void {
		// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
		if (!self::is_admin()) {
			print Errors::to_json(Errors::E_UNAUTHORIZED);
			return;
		}

		$cfg_instance = new Config();
		$cfg_rc = new ReflectionClass($cfg_instance);

		$cfg_rc_constants_by_name = [];
		foreach ($cfg_rc->getReflectionConstants() as $c) {
			$cfg_rc_constants_by_name[$c->getName()] = $c;
		}

		$envvar_prefix = $cfg_rc_constants_by_name['_ENVVAR_PREFIX']->getValue();
		$defaults = $cfg_rc_constants_by_name['_DEFAULTS']->getValue();

		$params_rc = $cfg_rc->getProperty('params');
		$params_rc->setAccessible(true);

		$params = [];

		foreach ($params_rc->getValue($cfg_instance) as $p => $v) {
			list($pval, $ptype) = $v;
			$env_val = getenv($envvar_prefix . $p);
			list($defval, $deftype) = $defaults[$cfg_rc_constants_by_name[$p]->getValue()];
			$should_redact = in_array($p, self::CONFIG_KEYS_TO_MASK);
			// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
			$doc_comment = trim(preg_replace('#(^/\*\*\s+|[ \t]+\*[ \t]+|\s+\*/$)#s', '', $cfg_rc_constants_by_name[$p]->getDocComment() ?: ''));

			$params[] = [
				'name' => $p,
				'should_redact' => $should_redact,
				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				'effective_val' => $should_redact ? 'redacted' : strval(self::maybe_bool_to_str($pval)),
				// phpcs:ignore Squiz.Operators.ComparisonOperatorUsage
				'env_val' => $env_val ? ($should_redact ? 'redacted' : $env_val) : '',
				'default_val' => strval($defval),
				'type_hint' => self::PARAM_TYPE_TO_NAME[$ptype],
				'doc_comment' => $doc_comment,
			];
		}

		print json_encode([
			'envvar_prefix' => $envvar_prefix,
			'params' => $params,
		]);
	}

	private static function is_admin(): bool {
		return ($_SESSION['access_level'] ?? UserHelper::ACCESS_LEVEL_DISABLED) >= UserHelper::ACCESS_LEVEL_ADMIN;
	}

	private static function maybe_bool_to_str(bool|int|string $val): int|string {
		return $val === true ? 'true' : ($val === false ? 'false' : $val);
	}
}
