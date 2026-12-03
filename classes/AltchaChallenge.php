<?php
/**
 * Altcha proof-of-work challenge support.
 *
 * The browser renders the official Altcha widget, which fetches a challenge
 * from `public.php?op=loginchallenge` and posts a signed solution. The server
 * verifies the HMAC signature, the hash, expiry and replay state.
 */
class AltchaChallenge {
        private const MAX_NUMBER = 100000;
        private const TTL = 300;

        private static function challenge_dir(): string {
                $dir = rtrim((string) Config::get(Config::CACHE_DIR), "/") . "/altcha/issued";
                if (is_dir($dir) === false) {
                        @mkdir($dir, 0777, true);
                }
                return $dir;
        }

        private static function hmac_key(): string {
                $env = getenv('TTRSS_ALTCHA_HMAC_KEY');
                if ($env) {
                        return $env;
                }

                $dir = rtrim((string) Config::get(Config::CACHE_DIR), '/') . '/altcha';
                if (is_dir($dir) === false) {
                        @mkdir($dir, 0777, true);
                }
                $file = $dir . '/hmac.key';
                if (is_file($file)) {
                        $key = trim((string) file_get_contents($file));
                        if ($key !== '') {
                                return $key;
                        }
                }

                $key = bin2hex(random_bytes(32));
                $handle = @fopen($file, "x");

                if ($handle !== false) {
                        fwrite($handle, $key);
                        fflush($handle);
                        fclose($handle);
                        @chmod($file, 0600);
                        return $key;
                }

                for ($i = 0; $i < 50; $i++) {
                        usleep(10000);
                        $key = trim((string) @file_get_contents($file));

                        if ($key !== "") {
                                return $key;
                        }
                }

                $key = bin2hex(random_bytes(32));
                @file_put_contents($file, $key, LOCK_EX);
                @chmod($file, 0600);
                return $key;
        }

        /** @return array{algorithm: string, challenge: string, salt: string, signature: string, maxnumber: int, expires: int} */
        static function create(): array {
                if (session_status() !== PHP_SESSION_ACTIVE) {
                        session_start();
                }

                $salt = bin2hex(random_bytes(16));
                $number = random_int(1000, self::MAX_NUMBER);
                $challenge = hash('sha256', $salt . $number);
                $now = time();
                $dir = self::challenge_dir();
                foreach (glob($dir . "/issued-*") ?: [] as $file) {
                        if (@filemtime($file) < $now - self::TTL) {
                                @unlink($file);
                        }
                }
                @file_put_contents($dir . "/issued-" . $challenge, session_id(), LOCK_EX);

                return [
                        'algorithm' => 'SHA-256',
                        'challenge' => $challenge,
                        'salt' => $salt,
                        'signature' => hash_hmac('sha256', $challenge, self::hmac_key()),
                        'maxnumber' => self::MAX_NUMBER,
                        'expires' => time() + self::TTL,
                ];
        }

        static function verify(string $payload): bool {
                if (session_status() !== PHP_SESSION_ACTIVE) {
                        session_start();
                }

                $decoded = base64_decode(strtr($payload, '-_', '+/'), true);
                if ($decoded === false) {
                        return false;
                }

                $data = json_decode($decoded, true);
                if (!is_array($data)) {
                        return false;
                }

                $challenge = (string) ($data['challenge'] ?? '');
                $salt = (string) ($data['salt'] ?? '');
                $signature = (string) ($data['signature'] ?? '');
                $number = $data['number'] ?? null;

                if ($challenge === '' || $salt === '' || $signature === '' || !is_numeric($number)) {
                        return false;
                }

                $expected = hash_hmac('sha256', $challenge, self::hmac_key());
                if (!hash_equals($expected, $signature)) {
                        return false;
                }

                if (isset($data['expires']) && is_numeric($data['expires']) && (int) $data['expires'] < time()) {
                        return false;
                }

                if (!hash_equals($challenge, hash('sha256', $salt . (int) $number))) {
                        return false;
                }

                $file = self::challenge_dir() . "/issued-" . $challenge;
                if (is_file($file) === false) {
                        return false;
                }
                $issuedSession = trim((string) @file_get_contents($file));
                if (hash_equals($issuedSession, session_id()) === false) {
                        return false;
                }
                if (@filemtime($file) < time() - self::TTL) {
                        @unlink($file);
                        return false;
                }
                @unlink($file);
                return true;
        }
}
