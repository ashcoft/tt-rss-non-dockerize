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

        /**
         * @template T
         * @param callable(): T $callback
         * @return T
         */
        private static function withStoreLock(callable $callback): mixed {
                $handle = @fopen(self::cacheDir() . '/.lock', 'c');

                if ($handle === false || flock($handle, LOCK_EX) === false) {
                        if ($handle !== false) {
                                fclose($handle);
                        }

                        throw new RuntimeException('Could not lock the Altcha challenge store.');
                }

                try {
                        return $callback();
                } finally {
                        flock($handle, LOCK_UN);
                        fclose($handle);
                }
        }

        /** @return array{algorithm: string, challenge: string, salt: string, signature: string, maxnumber: int, expires: int} */
        public static function create(): array {
                if (session_status() !== PHP_SESSION_ACTIVE) {
                        session_start();
                }

                return self::withStoreLock(static fn() => self::createLocked());
        }

        /**
         * @param resource $handle
         * @param array<string, int> $issued
         */
        private static function writeIssued($handle, array $issued): void {
                $json = json_encode($issued);

                if ($json === false || rewind($handle) === false || ftruncate($handle, 0) === false
                                || fwrite($handle, $json) === false || fflush($handle) === false) {
                        throw new RuntimeException('Could not write the Altcha challenge store.');
                }
        }

        /** @return array{algorithm: string, challenge: string, salt: string, signature: string, maxnumber: int, expires: int} */
        private static function createLocked(): array {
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
                $issued = is_array($issued) === true ? $issued : [];
                $issued = array_filter($issued, static fn($expires) => is_int($expires) && $expires >= $now);
                /** @var array<string, int> $issued */
                if (count($issued) >= self::MAX_ISSUED) {
                        $issued = array_slice($issued, -(self::MAX_ISSUED - 1), null, true);
                }

                $issued[$challenge] = $now + self::TTL;

                self::writeIssued($handle, $issued);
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
                $files = glob(self::sessionStoreDir() . '/*');

                if (is_array($files) === false) {
                        $files = [];
                }

                foreach ($files as $file) {
                        if (@filemtime($file) < $now - self::TTL) {
                                @unlink($file);
                        }
                }
        }

        /** @return array{challenge: string, salt: string, signature: string, number: int|float|string}|null */
        private static function decodePayload(string $payload): ?array {
                $decoded = base64_decode(strtr($payload, '-_', '+/'), true);

                if ($decoded === false) {
                        return null;
                }

                $data = json_decode($decoded, true);

                if (!is_array($data)) {
                        return null;
                }

                $challenge = (string) ($data['challenge'] ?? '');
                $salt = (string) ($data['salt'] ?? '');
                $signature = (string) ($data['signature'] ?? '');
                $number = $data['number'] ?? null;

                if ($challenge === '' || $salt === '' || $signature === '' || is_numeric($number) === false) {
                        return null;
                }

                $result = [
                        'challenge' => $challenge,
                        'salt' => $salt,
                        'signature' => $signature,
                        'number' => $number,
                ];

                if (isset($data['expires']) === true) {
                        $result['expires'] = $data['expires'];
                }

                return $result;
        }

        /** @param array{challenge: string, salt: string, signature: string, number: int|float|string, expires?: int|string} $data */
        private static function verifySignature(array $data): bool {
                $expected = hash_hmac('sha256', $data['challenge'], self::hmacKey());

                if (hash_equals($expected, $data['signature']) === false) {
                        return false;
                }

                if (isset($data['expires']) && is_numeric($data['expires']) && (int) $data['expires'] < time()) {
                        return false;
                }

                return hash_equals($data['challenge'], hash('sha256', $data['salt'] . (int) $data['number']));
        }

        private static function consumeIssuedChallenge(string $challenge): bool {
                $file = self::sessionStoreDir() . '/' . hash('sha256', session_id());
                $handle = @fopen($file, 'r+');

                if ($handle === false || flock($handle, LOCK_EX) === false) {
                        if ($handle !== false) {
                                fclose($handle);
                        }

                        return false;
                }

                $issued = json_decode((string) stream_get_contents($handle), true);
                $issued = is_array($issued) === true ? $issued : [];
                $issued = array_filter($issued, static fn($expires) => is_int($expires));
                /** @var array<string, int> $issued */
                if (isset($issued[$challenge]) === false || (int) $issued[$challenge] < time()) {
                        flock($handle, LOCK_UN);
                        fclose($handle);
                        return false;
                }

                unset($issued[$challenge]);

                self::writeIssued($handle, $issued);
                flock($handle, LOCK_UN);
                fclose($handle);

                return true;
        }

        public static function verify(string $payload): bool {
                if (session_status() !== PHP_SESSION_ACTIVE) {
                        session_start();
                }

                $data = self::decodePayload($payload);

                if ($data === null) {
                        return false;
                }

                if (self::verifySignature($data) === false) {
                        return false;
                }

                try {
                        return self::withStoreLock(static fn() => self::consumeIssuedChallenge($data['challenge']));
                } catch (RuntimeException $e) {
                        return false;
                }
        }

}
