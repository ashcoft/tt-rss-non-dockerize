<?php
/**
 * Brute-force protection for the login and registration forms.
 *
 * A per-IP failure throttle and a honeypot field keep scripted password
 * spraying expensive. Neither needs a client-side puzzle, a CAPTCHA provider
 * or anything installed beside the web server itself.
 */
class LoginGuard {
        private const MAX_FAILURES = 8;
        private const FAILURE_WINDOW = 600;

        private static function throttle_file(): string {
                $dir = rtrim((string) Config::get(Config::CACHE_DIR), '/') . '/login-throttle';

                if (!is_dir($dir)) {
                        @mkdir($dir, 0777, true);
                }

                $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
                return $dir . '/' . hash('sha256', $ip) . '.json';
        }

        /** @return array<int, int> */
        private static function recent_failures(): array {
                $file = self::throttle_file();
                if (!is_file($file)) {
                        return [];
                }

                $data = json_decode((string) @file_get_contents($file), true);
                if (!is_array($data)) {
                        return [];
                }

                $cutoff = time() - self::FAILURE_WINDOW;
                return array_values(array_filter($data, static fn($ts) => is_int($ts) && $ts >= $cutoff));
        }

        public static function is_throttled(): bool {
                return count(self::recent_failures()) >= self::MAX_FAILURES;
        }

        public static function record_failure(): void {
                $file = self::throttle_file();
                $fp = @fopen($file, 'c+');
                if ($fp === false) {
                        return;
                }
                if (!flock($fp, LOCK_EX)) {
                        fclose($fp);
                        return;
                }
                $data = [];
                $contents = fread($fp, 8192);
                if ($contents !== false && $contents !== '') {
                        $decoded = json_decode($contents, true);
                        if (is_array($decoded)) {
                                $data = $decoded;
                        }
                }
                $cutoff = time() - self::FAILURE_WINDOW;
                $data = array_values(array_filter($data, static fn($ts) => is_int($ts) && $ts >= $cutoff));
                $data[] = time();
                ftruncate($fp, 0);
                rewind($fp);
                fwrite($fp, json_encode($data));
                fflush($fp);
                flock($fp, LOCK_UN);
                fclose($fp);
        }

        public static function clear_failures(): void {
                @unlink(self::throttle_file());
        }

        /**
         * @return array{ok: bool, error?: string}
         */
        public static function verify_request(): array {
                if (Config::get(Config::SINGLE_USER_MODE)) {
                        return ['ok' => true];
                }

                if (self::is_throttled()) {
                        return ['ok' => false, 'error' => 'Too many failed login attempts. Try again later.'];
                }

                // Honeypot: real browsers leave this field empty.
                if (!empty($_POST['website'])) {
                        self::record_failure();
                        return ['ok' => false, 'error' => 'Security check failed.'];
                }

                // Progressive delay to increase cost per guess across rotating IPs.
                $failures = count(self::recent_failures());
                if ($failures > 0) {
                        $delay = min(2, $failures * 0.25);
                        usleep((int) ($delay * 1_000_000));
                }

                return ['ok' => true];
        }
}
