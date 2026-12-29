<?php

use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../classes/LoginGuard.php';

/**
 * The guard is a throttle file under the cache directory plus a honeypot
 * check, so it can be exercised without a database.
 */
#[Group('mocked')]
final class LoginGuardUnitTest extends TestCase {

        protected function setUp(): void {
                $_SERVER['REMOTE_ADDR'] = '203.0.113.7';
                $_POST = [];
                LoginGuard::clear_failures();
        }

        protected function tearDown(): void {
                LoginGuard::clear_failures();
                @rmdir((string) Config::get(Config::CACHE_DIR) . '/login-throttle');
                $_POST = [];

                unset($_SERVER['REMOTE_ADDR']);
        }

        public function test_failures_accumulate_until_the_account_is_throttled(): void {
                $this->assertFalse(LoginGuard::is_throttled());

                for ($i = 0; $i < 7; $i++) {
                        LoginGuard::record_failure();
                }
                $this->assertFalse(LoginGuard::is_throttled(), 'still below the limit');

                LoginGuard::record_failure();
                $this->assertTrue(LoginGuard::is_throttled());

                LoginGuard::clear_failures();
                $this->assertFalse(LoginGuard::is_throttled(), 'clearing resets the window');
        }

        public function test_verify_request_reports_throttling(): void {
                for ($i = 0; $i < 8; $i++) {
                        LoginGuard::record_failure();
                }

                $result = LoginGuard::verify_request();

                $this->assertFalse($result['ok']);
                $this->assertStringContainsString('Too many failed login attempts', $result['error']);
        }

        public function test_verify_request_accepts_a_clean_post(): void {
                $_POST = ['login' => 'someone', 'password' => 'secret'];

                $this->assertTrue(LoginGuard::verify_request()['ok']);
        }

        public function test_the_honeypot_field_is_rejected(): void {
                $_POST = ['login' => 'someone', 'password' => 'secret', 'website' => 'http://spam.example'];

                $result = LoginGuard::verify_request();

                $this->assertFalse($result['ok']);
                $this->assertSame('Security check failed.', $result['error']);
        }
}
