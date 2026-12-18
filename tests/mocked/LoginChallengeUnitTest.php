<?php

use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../classes/LoginChallenge.php';

/**
 * The proof-of-work login challenge is pure session state plus a throttle file
 * under the cache directory, so it can be exercised without a database.
 */
#[Group('mocked')]
final class LoginChallengeUnitTest extends TestCase {

        protected function setUp(): void {
                // PHPUnit has already written to stdout by now, so a cookie-based
                // session would fail to send its headers. Drive the session with
                // no cookies and no cache limiter, and close it in tearDown.
                ini_set('session.use_cookies', '0');
                ini_set('session.cache_limiter', '');
                ini_set('session.use_strict_mode', '1');

                if (session_status() !== PHP_SESSION_ACTIVE) {
                        @session_start();
                }

                $_SESSION = [];
                $_SERVER['REMOTE_ADDR'] = '203.0.113.7';
                LoginChallenge::clear_failures();
        }

        protected function tearDown(): void {
                LoginChallenge::clear_failures();
                @rmdir((string) Config::get(Config::CACHE_DIR) . '/login-throttle');
                $_SESSION = [];

                if (session_status() === PHP_SESSION_ACTIVE) {
                        session_write_close();
                }

                unset($_SERVER['REMOTE_ADDR']);
        }

        public function test_difficulty_is_clamped_to_the_supported_range(): void {
                $default = LoginChallenge::difficulty();
                $this->assertGreaterThanOrEqual(12, $default);
                $this->assertLessThanOrEqual(24, $default);

                putenv('TTRSS_LOGIN_POW_BITS=1');
                $this->assertSame(12, LoginChallenge::difficulty(), 'too low is raised to the minimum');

                putenv('TTRSS_LOGIN_POW_BITS=99');
                $this->assertSame(24, LoginChallenge::difficulty(), 'too high is lowered to the maximum');

                putenv('TTRSS_LOGIN_POW_BITS');
        }

        public function test_issue_returns_a_challenge_and_stores_it_in_the_session(): void {
                $challenge = LoginChallenge::issue();

                $this->assertMatchesRegularExpression('/^[0-9a-f]{48}$/', $challenge['challenge']);
                $this->assertSame('sha256', $challenge['algorithm']);
                $this->assertSame(LoginChallenge::difficulty(), $challenge['difficulty']);
                $this->assertGreaterThan(0, $challenge['expires_in']);
                $this->assertArrayHasKey($challenge['challenge'], $_SESSION['login_challenges']);
        }

        public function test_issue_keeps_at_most_four_active_challenges(): void {
                for ($i = 0; $i < 6; $i++) {
                        LoginChallenge::issue();
                }

                $this->assertLessThanOrEqual(4, count($_SESSION['login_challenges']));
        }

        public function test_verify_accepts_a_solved_nonce_and_consumes_the_challenge(): void {
                putenv('TTRSS_LOGIN_POW_BITS=12');
                $challenge = LoginChallenge::issue();

                $nonce = $this->solve($challenge['challenge'], $challenge['difficulty']);
                $this->assertTrue(LoginChallenge::verify($challenge['challenge'], $nonce));
                $this->assertArrayNotHasKey(
                        $challenge['challenge'],
                        $_SESSION['login_challenges'],
                        'a challenge is single use'
                );

                $this->assertFalse(
                        LoginChallenge::verify($challenge['challenge'], $nonce),
                        'replaying the same nonce fails'
                );

                putenv('TTRSS_LOGIN_POW_BITS');
        }

        public function test_verify_rejects_unknown_and_malformed_nonces(): void {
                $challenge = LoginChallenge::issue();

                $this->assertFalse(LoginChallenge::verify('not-a-challenge', '1'));
                $this->assertFalse(LoginChallenge::verify($challenge['challenge'], 'abc'));
        }

        public function test_leading_zero_bits_counts_hex_nibbles(): void {
                $this->assertSame(0, LoginChallenge::leading_zero_bits('f')); // 1111
                $this->assertSame(0, LoginChallenge::leading_zero_bits('8')); // 1000
                $this->assertSame(1, LoginChallenge::leading_zero_bits('4')); // 0100
                $this->assertSame(2, LoginChallenge::leading_zero_bits('2')); // 0010
                $this->assertSame(3, LoginChallenge::leading_zero_bits('1')); // 0001
                $this->assertSame(4, LoginChallenge::leading_zero_bits('0f'));
                $this->assertSame(8, LoginChallenge::leading_zero_bits('00ff'));
        }

        public function test_failures_accumulate_until_the_account_is_throttled(): void {
                $this->assertFalse(LoginChallenge::is_throttled());

                for ($i = 0; $i < 7; $i++) {
                        LoginChallenge::record_failure();
                }
                $this->assertFalse(LoginChallenge::is_throttled(), 'still below the limit');

                LoginChallenge::record_failure();
                $this->assertTrue(LoginChallenge::is_throttled());

                LoginChallenge::clear_failures();
                $this->assertFalse(LoginChallenge::is_throttled(), 'clearing resets the window');
        }

        public function test_verify_request_reports_throttling(): void {
                for ($i = 0; $i < 8; $i++) {
                        LoginChallenge::record_failure();
                }

                $result = LoginChallenge::verify_request();
                $this->assertFalse($result['ok']);
                $this->assertArrayHasKey('error', $result);
        }

        /** Brute-force the short proof of work the tests ask for. */
        private function solve(string $challenge, int $difficulty): string {
                for ($nonce = 0; $nonce < 5_000_000; $nonce++) {
                        $hash = hash('sha256', $challenge . ':' . $nonce);
                        if (LoginChallenge::leading_zero_bits($hash) >= $difficulty) {
                                return (string) $nonce;
                        }
                }

                $this->fail('could not solve the challenge');
        }
}
