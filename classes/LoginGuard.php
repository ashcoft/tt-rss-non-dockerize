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
        /** Bound the throttle file if a lot of addresses fail. */
        private const MAX_TRACKED = 4096;

        private static function throttle_file(): string {
                $dir = rtrim((string) Config::get(Config::CACHE_DIR), '/') . '/login-throttle';

                if (is_dir($dir) === false) {
                        @mkdir($dir, 0777, true);
                }

                // One file holds every address, so the name never carries
                // anything a client can influence: no request can steer the path
                // or grow the directory one file per source address.
                return $dir . '/failures.json';
        }

        private static function client_key(): string {
                $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');

                return hash('sha256', $ip);
        }

        /**
         * @return array<mixed>
         */
        private static function decode(string|false $contents): array {
                if ($contents === false || $contents === '') {
                        return [];
                }

                $decoded = json_decode($contents, true);
                if (is_array($decoded) === false) {
                        return [];
                }

                return $decoded;
        }

        /**
         * @param array<mixed> $data
         * @return array<string, array<int, int>>
         */
        private static function prune(array $data): array {
                $cutoff = time() - self::FAILURE_WINDOW;
                $fresh = [];

                foreach ($data as $key => $stamps) {
                        if (is_array($stamps) === false) {
                                continue;
                        }

                        $kept = [];
                        foreach ($stamps as $ts) {
                                if (is_int($ts) === true && $ts >= $cutoff) {
                                        $kept[] = $ts;
                                }
                        }

                        if ($kept !== []) {
                                $fresh[(string) $key] = $kept;
                        }
                }

                return $fresh;
        }

        /**
         * Rewrite the throttle file under an exclusive lock.
         *
         * @param callable(array<string, array<int, int>>): array<string, array<int, int>> $mutate
         */
        private static function with_lock(callable $mutate): void {
                $fp = @fopen(self::throttle_file(), 'c+');
                if ($fp === false) {
                        return;
                }

                if (flock($fp, LOCK_EX) === false) {
                        fclose($fp);
                        return;
                }

                $data = self::prune(self::decode(stream_get_contents($fp)));
                $data = $mutate($data);

                ftruncate($fp, 0);
                rewind($fp);
                fwrite($fp, (string) json_encode($data));
                fflush($fp);
                flock($fp, LOCK_UN);
                fclose($fp);
        }

        /**
         * @return array<int, int>
         */
        private static function recent_failures(): array {
                $file = self::throttle_file();
                if (is_file($file) === false) {
                        return [];
                }

                $data = self::prune(self::decode(@file_get_contents($file)));

                return $data[self::client_key()] ?? [];
        }

        public static function is_throttled(): bool {
                return count(self::recent_failures()) >= self::MAX_FAILURES;
        }

        public static function record_failure(): void {
                self::with_lock(static function (array $data): array {
                        $data[self::client_key()][] = time();

                        if (count($data) > self::MAX_TRACKED) {
                                $data = array_slice($data, -self::MAX_TRACKED, null, true);
                        }

                        return $data;
                });
        }

        public static function clear_failures(): void {
                self::with_lock(static function (array $data): array {
                        unset($data[self::client_key()]);

                        return $data;
                });
        }

        /**
         * @return array{ok: bool, error?: string}
         */
        public static function verify_request(): array {
                if ((bool) Config::get(Config::SINGLE_USER_MODE) === true) {
                        return ['ok' => true];
                }

                if (self::is_throttled() === true) {
                        return ['ok' => false, 'error' => 'Too many failed login attempts. Try again later.'];
                }

                // Honeypot: real browsers leave this field empty.
                if (empty($_POST['website']) === false) {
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
