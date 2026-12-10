<?php

use PHPUnit\Framework\TestCase;

/**
 * A failed GitHub release check must not be retried on every poll, otherwise
 * the event log fills with warnings from a network that cannot reach GitHub.
 *
 * The list endpoint and the latest-release endpoint keep separate cooldowns, so
 * a failure of one never suppresses the other.
 */
final class RPCUpdateCheckTest extends TestCase {
        private const LATEST = 'release_check_failed_latest.json';
        private const RELEASES = 'release_check_failed_releases.json';

        private string $cache_dir;
        private string $previous_cache_dir;

        protected function setUp(): void {
                $this->cache_dir = sys_get_temp_dir() . '/ttrss-rpc-update-' . uniqid('', true);
                mkdir($this->cache_dir, 0777, true);
                $this->previous_cache_dir = (string) Config::get(Config::CACHE_DIR);
                Config::set(Config::CACHE_DIR, $this->cache_dir);
        }

        protected function tearDown(): void {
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
                $this->assertFalse(self::call('_release_check_recently_failed', false, self::LATEST));

                self::call('_mark_release_check_failed', self::LATEST);

                $this->assertTrue(self::call('_release_check_recently_failed', false, self::LATEST));
                $this->assertFalse(self::call('_release_check_recently_failed', true, self::LATEST),
                        'force must bypass the cache');
        }

        public function test_failure_expires_after_the_retry_ttl(): void {
                self::call('_mark_release_check_failed', self::LATEST);

                $cache = new Cache_Local();
                $cache->set_dir('version');
                $cache->put(self::LATEST, json_encode(['failed_at' => time() - 901]));

                $this->assertFalse(self::call('_release_check_recently_failed', false, self::LATEST));
        }

        public function test_success_clears_the_failure_marker(): void {
                self::call('_mark_release_check_failed', self::LATEST);
                self::call('_clear_release_check_failed', self::LATEST);

                $this->assertFalse(self::call('_release_check_recently_failed', false, self::LATEST));
        }

        /**
         * One endpoint failing must not suppress the other, and clearing one
         * must not end the other's cooldown.
         */
        public function test_endpoints_keep_independent_cooldowns(): void {
                self::call('_mark_release_check_failed', self::RELEASES);

                $this->assertTrue(self::call('_release_check_recently_failed', false, self::RELEASES));
                $this->assertFalse(self::call('_release_check_recently_failed', false, self::LATEST),
                        'a list-endpoint failure must not suppress the latest-release fetch');

                self::call('_mark_release_check_failed', self::LATEST);
                self::call('_clear_release_check_failed', self::RELEASES);

                $this->assertFalse(self::call('_release_check_recently_failed', false, self::RELEASES));
                $this->assertTrue(self::call('_release_check_recently_failed', false, self::LATEST),
                        'clearing one endpoint must not clear the other');
        }
}
