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
        private const MAX_ISSUED = 20;

        private static function cacheDir(): string {
                $dir = rtrim((string) Config::get(Config::CACHE_DIR), "/") . "/altcha";

                if (is_dir($dir) === false) {
                        @mkdir($dir, 0700, true);
                }

                return $dir;
        }

        private static function sessionStoreDir(): string {
                $dir = self::cacheDir() . "/sessions";

                if (is_dir($dir) === false) {
                        @mkdir($dir, 0700, true);
                }

                return $dir;
        }

        private static function hmacKey(): string {
                $env = getenv('TTRSS_ALTCHA_HMAC_KEY');
                if ($env) {
                        return $env;
                }

                $file = self::cacheDir() . '/hmac.key';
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
                $file = self::sessionStoreDir() . '/' . hash('sha256', session_id());
                $handle = @fopen($file, 'c+');

                if ($handle === false || flock($handle, LOCK_EX) === false) {
                        if ($handle !== false) {
                                fclose($handle);
                        }

                        throw new RuntimeException('Could not open the Altcha challenge store.');
                }

                $issued = json_decode((string) stream_get_contents($handle), true);
                $issued = is_array($issued) ? $issued : [];
                $issued = array_filter($issued, static fn($expires) => is_int($expires) && $expires >= $now);

                if (count($issued) >= self::MAX_ISSUED) {
                        $issued = array_slice($issued, -(self::MAX_ISSUED - 1), null, true);
                }

                $issued[$challenge] = $now + self::TTL;

                rewind($handle);
                ftruncate($handle, 0);
                fwrite($handle, (string) json_encode($issued));
                fflush($handle);
                flock($handle, LOCK_UN);
                fclose($handle);
                @chmod($file, 0600);

                if (random_int(1, 100) === 1) {
                        self::cleanupSessions($now);
                }

                return [
                        'algorithm' => 'SHA-256',
                        'challenge' => $challenge,
                        'salt' => $salt,
                        'signature' => hash_hmac('sha256', $challenge, self::hmacKey()),
                        'maxnumber' => self::MAX_NUMBER,
                        'expires' => $now + self::TTL,
                ];
        }

        private static function cleanupSessions(int $now): void {
                foreach (glob(self::sessionStoreDir() . '/*') ?: [] as $file) {
                        if (@filemtime($file) < $now - self::TTL) {
                                @unlink($file);
                        }
                }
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

                $expected = hash_hmac('sha256', $challenge, self::hmacKey());
                if (!hash_equals($expected, $signature)) {
                        return false;
                }

                if (isset($data['expires']) && is_numeric($data['expires']) && (int) $data['expires'] < time()) {
                        return false;
                }

                if (!hash_equals($challenge, hash('sha256', $salt . (int) $number))) {
                        return false;
                }

                $file = self::sessionStoreDir() . '/' . hash('sha256', session_id());
                $handle = @fopen($file, 'r+');

                if ($handle === false || flock($handle, LOCK_EX) === false) {
                        if ($handle !== false) {
                                fclose($handle);
                        }

                        return false;
                }

                $issued = json_decode((string) stream_get_contents($handle), true);
                $issued = is_array($issued) ? $issued : [];

                if (!isset($issued[$challenge]) || (int) $issued[$challenge] < time()) {
                        flock($handle, LOCK_UN);
                        fclose($handle);
                        return false;
                }

                unset($issued[$challenge]);

                rewind($handle);
                ftruncate($handle, 0);
                fwrite($handle, (string) json_encode($issued));
                fflush($handle);
                flock($handle, LOCK_UN);
                fclose($handle);

                return true;
        }
}
