#!/usr/bin/env php
<?php
/**
 * CLI worker behind the admin-only web updater.
 *
 * RPC/updatecore starts this detached as the web-server user, so the update
 * survives the HTTP request and the new files are loaded only by the following
 * update.php process. The script is CLI-only; a web request must not execute it.
 */

if (PHP_SAPI !== 'cli') {
        http_response_code(404);
        exit;
}

$root = __DIR__;
$state_dir = $root . '/cache/web-update';
$status_file = $state_dir . '/status.json';
$log_file = $state_dir . '/update.log';
$lock_file = $state_dir . '/update.lock';

@mkdir($state_dir, 0775, true);

$options = getopt('', ['tag:', 'backup:']);
$tag = trim((string) ($options['tag'] ?? ''));
$backup_enabled = !empty($options['backup']);
$backup_file = '';

$status = [
        'state' => 'running',
        'tag' => $tag,
        'backup' => $backup_enabled,
        'backup_file' => '',
        'progress' => 0,
        'message' => 'Preparing update...',
        'log' => '',
        'started_at' => time(),
        'finished_at' => 0,
];

function write_status(): void {
        global $status, $status_file;

        $tmp = $status_file . '.tmp';

        if (@file_put_contents($tmp, json_encode($status, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)) !== false) {
                @rename($tmp, $status_file);
        }
}

function log_line(string $message): void {
        global $log_file;

        @file_put_contents($log_file, '[' . date('c') . '] ' . $message . "\n", FILE_APPEND);
}

function stage(int $progress, string $message): void {
        global $status;

        $status['progress'] = max(0, min(100, $progress));
        $status['message'] = $message;
        write_status();
        log_line($message);
}

function run_command(string $command, string $cwd, ?string &$output = null): int {
        $output = '';

        if (!function_exists('proc_open')) {
                $output = 'proc_open() is disabled';
                return 127;
        }

        $descriptors = [
                1 => ['pipe', 'w'],
                2 => ['pipe', 'w'],
        ];

        $process = proc_open($command, $descriptors, $pipes, $cwd);

        if (!is_resource($process)) {
                $output = 'Could not start process';
                return 127;
        }

        $stdout = stream_get_contents($pipes[1]);
        $stderr = stream_get_contents($pipes[2]);

        fclose($pipes[1]);
        fclose($pipes[2]);

        $code = proc_close($process);
        $output = trim((string) $stdout . "\n" . (string) $stderr);

        return $code;
}

function remove_tree(string $dir): void {
        if (!is_dir($dir)) {
                return;
        }

        $items = new RecursiveIteratorIterator(
                new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS),
                RecursiveIteratorIterator::CHILD_FIRST
        );

        foreach ($items as $item) {
                if ($item->isDir()) {
                        @rmdir($item->getPathname());
                } else {
                        @unlink($item->getPathname());
                }
        }

        @rmdir($dir);
}

function tail_text(string $text, int $limit = 12000): string {
        return strlen($text) > $limit ? substr($text, -$limit) : $text;
}

/** True when the installed code says the DB schema is current. */
function schema_is_current(string $root, ?string &$output = null): ?bool {
        $script = 'define("DISABLE_SESSIONS", true); chdir(' . var_export($root, true) . ');'
                . ' require "include/autoload.php"; exit(Config::is_migration_needed() ? 1 : 0);';

        $code = run_command(
                escapeshellarg(PHP_BINARY) . ' -r ' . escapeshellarg($script) . ' 2>&1',
                $root,
                $output
        );

        if ($code === 0)
                return true;

        if ($code === 1)
                return false;

        return null;
}

/** Remove a stale, unlocked update.lock so update.php can run. */
function clear_stale_update_lock(string $root): void {
        $file = $root . '/lock/update.lock';

        if (!is_file($file)) {
                return;
        }

        $handle = @fopen($file, 'c');

        if ($handle === false) {
                return;
        }

        if (@flock($handle, LOCK_EX | LOCK_NB)) {
                @flock($handle, LOCK_UN);
                @fclose($handle);
                @unlink($file);
                clearstatcache(true, $file);
                return;
        }

        @fclose($handle);
}

function fail_update(string $message): void {
        global $status, $backup_file, $root;

        if ($backup_file !== '' && is_file($backup_file)) {
                $restore_output = '';
                $restore_code = run_command(
                        'tar -xzf ' . escapeshellarg($backup_file) . ' -C ' . escapeshellarg($root),
                        $root,
                        $restore_output
                );

                $message .= $restore_code === 0
                        ? ' Previous files restored from the backup.'
                        : ' Restore the backup manually: ' . $backup_file;
        }

        $status['state'] = 'failed';
        $status['message'] = $message;
        $status['finished_at'] = time();
        $status['log'] = tail_text((string) ($status['log'] ?? ''));
        write_status();
        log_line('ERROR: ' . $message);

        exit(1);
}

if (!preg_match('/^v?\d+\.\d+\.\d+$/', $tag)) {
        fail_update('Unsupported release tag.');
}

$lock_handle = @fopen($lock_file, 'c');

if (!$lock_handle || !flock($lock_handle, LOCK_EX | LOCK_NB)) {
        log_line('Another core update is already running.');
        exit(1);
}

write_status();

foreach (['index.php', 'backend.php', 'classes', 'include'] as $path) {
        if (!is_writable($root . '/' . $path)) {
                fail_update('The web-server user cannot write ' . $path . '. Fix the file ownership before using the web updater.');
        }
}

if (!function_exists('proc_open')) {
        fail_update('The PHP update worker needs proc_open(); it is disabled on this server.');
}

stage(5, 'Checking release archive...');

$archive = $state_dir . '/tt-rss-' . $tag . '.tar.gz';
$url = 'https://github.com/ashcoft/tt-rss-non-dockerize/releases/download/'
        . rawurlencode($tag) . '/tt-rss.tar.gz';

stage(10, 'Downloading ' . $tag . '...');

$curl_check = run_command('command -v curl', $root, $curl_check_output);

if ($curl_check === 0) {
        $code = run_command(
                'curl -fL --retry 3 --connect-timeout 20 --max-time 600 -o '
                . escapeshellarg($archive) . ' ' . escapeshellarg($url),
                $root,
                $download_output
        );

        if ($code !== 0) {
                fail_update('Could not download the release archive. ' . tail_text($download_output, 2000));
        }
} else {
        $context = stream_context_create([
                'http' => [
                        'timeout' => 600,
                        'user_agent' => 'tt-rss-web-updater',
                ],
                'ssl' => [
                        'verify_peer' => true,
                        'verify_peer_name' => true,
                ],
        ]);

        $data = @file_get_contents($url, false, $context);

        if ($data === false || strlen($data) < 1000000) {
                fail_update('Could not download the release archive with PHP.');
        }

        if (@file_put_contents($archive, $data) === false) {
                fail_update('Could not save the downloaded archive.');
        }
}

if (!is_file($archive) || filesize($archive) < 1000000) {
        fail_update('The downloaded archive is empty or incomplete.');
}

stage(25, 'Validating release archive...');

$list_output = '';
$code = run_command('tar -tzf ' . escapeshellarg($archive), $root, $list_output);

if ($code !== 0) {
        fail_update('The release archive is not a valid tar.gz file.');
}

$protected = [
        'config.php', '.env', 'cache', 'lock', 'feed-icons',
        'plugins.local', 'themes.local', 'templates.local',
        'backup', 'export', 'tt-rss.tar.gz', 'tt-rss.zip',
];

$protected_dirs = [
        'cache', 'lock', 'feed-icons', 'plugins.local',
        'themes.local', 'templates.local', 'backup', 'export',
];

foreach (preg_split('/\R/', trim($list_output)) as $entry) {
        if ($entry === '' || $entry === './') {
                continue;
        }

        if (!str_starts_with($entry, './')) {
                fail_update('The release archive contains an absolute or unexpected path.');
        }

        $path = rtrim(substr($entry, 2), '/');
        $parts = explode('/', $path);
        $top = $parts[0];

        if ($path === '' || str_contains($path, '..')) {
                fail_update('The release archive tried to write a protected path.');
        }

        if (in_array($top, $protected, true)) {
                // Empty runtime directories are part of the archive; their
                // contents must never overwrite user data.
                if (in_array($top, $protected_dirs, true) && count($parts) === 1) {
                        continue;
                }

                fail_update('The release archive tried to write a protected path.');
        }
}

$tmp = sys_get_temp_dir() . '/tt-rss-web-update-' . getmypid() . '-' . bin2hex(random_bytes(4));

if (!@mkdir($tmp, 0700, true)) {
        fail_update('Could not create the temporary extraction directory.');
}

$extract_code = run_command(
        'tar -xzf ' . escapeshellarg($archive) . ' -C ' . escapeshellarg($tmp),
        $root,
        $extract_output
);

if ($extract_code !== 0) {
        remove_tree($tmp);
        fail_update('Could not extract the release archive.');
}

$archive_tag = is_readable($tmp . '/version_static.txt')
        ? trim((string) file_get_contents($tmp . '/version_static.txt'))
        : '';

if ($archive_tag !== $tag) {
        remove_tree($tmp);
        fail_update('The release archive version does not match the requested tag.');
}

stage(45, $backup_enabled ? 'Creating a backup...' : 'Skipping backup (disabled).');

if ($backup_enabled) {
        $backup_file = $state_dir . '/backup-' . date('Ymd-His') . '.tar.gz';
        $status['backup_file'] = $backup_file;
        write_status();

        $excludes = [
                './.git', './.github', './cache', './lock', './feed-icons',
                './config.php', './.env', './plugins.local', './themes.local',
                './templates.local', './backup', './export', './tt-rss.tar.gz',
                './tt-rss.zip', './node_modules', './test-results',
                './playwright-report', './.playwright', './.phpunit.cache',
                './.phpstan-tmp', './.rector-tmp',
        ];

        $command = 'tar -czf ' . escapeshellarg($backup_file)
                . ' -C ' . escapeshellarg($root);

        foreach ($excludes as $exclude) {
                $command .= ' --exclude=' . escapeshellarg($exclude);
        }

        $command .= ' .';

        $backup_code = run_command($command, $root, $backup_output);

        if ($backup_code !== 0 || !is_file($backup_file)) {
                $backup_file = '';
                remove_tree($tmp);
                fail_update('Could not create the backup. The update was not started.');
        }
}

stage(55, 'Release extracted. Preparing to install...');

stage(70, 'Installing new files...');

$copy_code = run_command(
        'cp -a ' . escapeshellarg($tmp . '/.') . ' ' . escapeshellarg($root . '/'),
        $root,
        $copy_output
);

if ($copy_code !== 0) {
        remove_tree($tmp);
        fail_update('Could not install the new files.');
}

remove_tree($tmp);
@unlink($archive);

if (@file_put_contents($root . '/version_static.txt', $tag . "\n") === false) {
        fail_update('Could not write version_static.txt.');
}

foreach (glob($root . '/cache/version/latest_release_*.json') ?: [] as $cache_file) {
        @unlink($cache_file);
}

@unlink($root . '/cache/version/stable_releases.json');

stage(85, 'Checking the database schema...');

$schema_output = '';
$schema_current = schema_is_current($root, $schema_output);

if ($schema_current === true) {
        $status['log'] = 'Database schema is already up to date.';
        stage(95, 'Database schema is already up to date.');
} else {
        $migration_output = '';
        $migration_code = 1;

        for ($attempt = 1; $attempt <= 3; $attempt++) {
                // A cron/manual update may hold update.lock; let it finish and
                // retry. An unlocked stale lock is removed before each attempt.
                clear_stale_update_lock($root);

                $migration_code = run_command(
                        escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($root . '/update.php')
                                . ' --update-schema=force-yes 2>&1',
                        $root,
                        $migration_output
                );

                $status['log'] = tail_text($migration_output);

                if ($migration_code === 0) {
                        break;
                }

                $retry_schema = '';
                if (schema_is_current($root, $retry_schema) === true) {
                        $migration_code = 0;
                        break;
                }

                if ($attempt < 3) {
                        sleep(5);
                }
        }

        if ($migration_code !== 0) {
                fail_update(
                        'Database migration failed. ' . tail_text($migration_output, 4000)
                        . ' If it mentions update.lock, check for a running update.php process or'
                        . ' a root-owned lock/update.lock, then retry.'
                );
        }
}

stage(100, 'Update complete.');

$status['state'] = 'success';
$status['message'] = 'Updated to ' . $tag . '. Reload the app to use the new version.';
$status['finished_at'] = time();
write_status();

flock($lock_handle, LOCK_UN);
fclose($lock_handle);

exit(0);
