<?php

use PHPUnit\Framework\TestCase;

/**
 * PluginHost raises an E_USER_WARNING for every plugin reporting an older API
 * version, so a bundled plugin that forgets the declaration floods the event
 * log on each request that loads plugins.
 */
final class PluginApiVersionTest extends TestCase {

	public function test_bundled_plugins_declare_a_current_api_version(): void {
		$plugins_dir = dirname(__DIR__) . '/plugins';
		$problems = [];

		foreach (glob($plugins_dir . '/*/init.php') ?: [] as $file) {
			$plugin = basename(dirname($file));
			$source = (string) file_get_contents($file);

			$declaration = '/function\s+api_version\s*\(\s*\)\s*(?::\s*\w+\s*)?\{\s*(?:return\s+(\d+)\s*;)?/';

			if (preg_match($declaration, $source, $match) !== 1) {
				$problems[] = "$plugin: does not declare api_version()";
				continue;
			}

			if (($match[1] ?? '') !== '' && (int) $match[1] < PluginHost::API_VERSION) {
				$problems[] = "$plugin: reports API version {$match[1]}, host requires " . PluginHost::API_VERSION;
			}
		}

		$this->assertSame([], $problems, implode("\n", $problems));
	}
}
