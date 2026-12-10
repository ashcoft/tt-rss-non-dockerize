<?php

use PHPUnit\Framework\TestCase;

/**
 * A failed GitHub release check must not be retried on every poll, otherwise
 * the event log fills with warnings from a network that cannot reach GitHub.
 */
final class RPCUpdateCheckTest extends TestCase {
	private string $cache_dir;
	private string $previous_cache_dir;

	protected function setUp(): void {
		$this->cache_dir = sys_get_temp_dir() . '/ttrss-rpc-update-' . uniqid('', true);
		mkdir($this->cache_dir, 0777, true);
		$this->previous_cache_dir = (string) Config::get(Config::CACHE_DIR);
		Config::set(Config::CACHE_DIR, $this->cache_dir);
		self::call('_clear_release_check_failed');
	}

	protected function tearDown(): void {
		self::call('_clear_release_check_failed');

		$files = glob($this->cache_dir . '/version/*');

		if ($files !== false) {
			foreach ($files as $file) {
				@unlink($file);
			}
		}

		@rmdir($this->cache_dir . '/version');
		@rmdir($this->cache_dir);

		Config::set(Config::CACHE_DIR, $this->previous_cache_dir);
	}

	private static function call(string $method, mixed ...$args): mixed {
		$reflection = new ReflectionMethod(RPC::class, $method);

		return $reflection->invoke(null, ...$args);
	}

	public function test_failed_check_suppresses_non_forced_retries(): void {
		$this->assertFalse(self::call('_release_check_recently_failed', false));

		self::call('_mark_release_check_failed');

		$this->assertTrue(self::call('_release_check_recently_failed', false));
		$this->assertFalse(self::call('_release_check_recently_failed', true), 'force must bypass the cache');
	}

	public function test_failure_expires_after_the_retry_ttl(): void {
		self::call('_mark_release_check_failed');

		$cache = new Cache_Local();
		$cache->set_dir('version');
		touch($cache->get_full_path('release_check_failed.json'), time() - 901);

		$this->assertFalse(self::call('_release_check_recently_failed', false));
	}

	public function test_success_clears_the_failure_marker(): void {
		self::call('_mark_release_check_failed');
		self::call('_clear_release_check_failed');

		$this->assertFalse(self::call('_release_check_recently_failed', false));
	}
}
