<?php

use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\UriInterface;

class UrlHelper {
	const EXTRA_HREF_SCHEMES = [
		"magnet",
		"mailto",
		"tel"
	];

	const EXTRA_SCHEMES_BY_CONTENT_TYPE = [
		"application/x-bittorrent" => [ "magnet" ],
	];

	static string $fetch_last_error = "";
	static int $fetch_last_error_code = -1;
	static string $fetch_last_error_content = "";
	static string $fetch_last_content_type = "";
	static string $fetch_last_modified = "";
	static string $fetch_effective_url = "";
	static string $fetch_effective_ip_addr = "";

	public static ?GuzzleHttp\ClientInterface $client = null;
	private static ?bool $usingCurl = null;

	/**
	 * Whether Guzzle will use a curl handler (indicating we can add curl options as needed).
	 */
	private static function usingCurl(): bool {
		return self::$usingCurl ??= self::curl_handler_supported(function_exists('curl_version') ? curl_version() : false);
	}

	/**
	 * Mirrors the requirements Guzzle checks before choosing a curl handler (see
	 * GuzzleHttp\Handler\CurlVersion::supportsCurlHandler(), which is internal to Guzzle).
	 * When they aren't met Guzzle falls back to its stream handler, which rejects the 'curl' request option.
	 *
	 * @param array<string, mixed>|false $version_info the result of curl_version()
	 */
	public static function curl_handler_supported(array|false $version_info): bool {
		return (function_exists('curl_exec') || function_exists('curl_multi_exec'))
			&& defined('CURL_VERSION_SSL')
			&& defined('CURL_SSLVERSION_TLSv1_2')
			&& defined('CURLMOPT_MAX_HOST_CONNECTIONS')
			&& defined('CURLMOPT_MAX_TOTAL_CONNECTIONS')
			&& is_array($version_info)
			&& version_compare($version_info['version'] ?? '0', '7.34.0', '>=')
			&& (\CURL_VERSION_SSL & ($version_info['features'] ?? 0)) !== 0;
	}

	private static function get_client(): GuzzleHttp\ClientInterface {
		if (self::$client == null) {
			self::$client = new GuzzleHttp\Client([
				GuzzleHttp\RequestOptions::COOKIES => false,
				GuzzleHttp\RequestOptions::PROXY => Config::get(Config::HTTP_PROXY) ?: null,
			]);
		}

		return self::$client;
	}

	/**
	 * @param array<string, string|int> $parts
	 */
	static function build_url(array $parts): string {
		$tmp = $parts['scheme'] . '://' . $parts['host'];

		if (isset($parts['port'])) $tmp .= ':' . $parts['port'];
		if (isset($parts['path'])) $tmp .= $parts['path'];
		if (isset($parts['query'])) $tmp .= '?' . $parts['query'];
		if (isset($parts['fragment'])) $tmp .= '#' . $parts['fragment'];

		return $tmp;
	}

	/**
	 * Guess an enclosure content type from the URL path extension.
	 *
	 * Feeds often omit the enclosure type. Without one, image enclosures are
	 * invisible to the article preview and skipped by enclosure caching.
	 */
	public static function guessContentTypeFromUrl(string $url): string {
		$path = parse_url($url, PHP_URL_PATH);

		if (!is_string($path) || $path === '') {
			return '';
		}

		return match (strtolower(pathinfo($path, PATHINFO_EXTENSION))) {
			'jpg', 'jpeg' => 'image/jpeg',
			'png' => 'image/png',
			'gif' => 'image/gif',
			'webp' => 'image/webp',
			'avif' => 'image/avif',
			'svg' => 'image/svg+xml',
			'bmp' => 'image/bmp',
			'tif', 'tiff' => 'image/tiff',
			'ico' => 'image/x-icon',
			'mp3' => 'audio/mpeg',
			'm4a' => 'audio/mp4',
			'oga', 'ogg' => 'audio/ogg',
			'opus' => 'audio/opus',
			'wav' => 'audio/wav',
			'flac' => 'audio/flac',
			'm4v', 'mp4' => 'video/mp4',
			'webm' => 'video/webm',
			'mov' => 'video/quicktime',
			'ogv' => 'video/ogg',
			default => '',
		};
	}


	/**
	 * Converts a (possibly) relative URL to a absolute one, using provided base URL.
	 * Provides some exceptions for additional schemes like data: if called with owning element/attribute.
	 *
	 * @param string $base_url     Base URL (i.e. from where the document is)
	 * @param string $rel_url Possibly relative URL in the document
	 * @param string $owner_element Owner element tag name (i.e. "a") (optional)
	 * @param string $owner_attribute Owner attribute (i.e. "href") (optional)
	 * @param string $content_type URL content type as specified by enclosures, etc.
	 *
	 * @return false|string Absolute URL or false on failure (either during URL parsing or validation)
	 */
	public static function rewrite_relative($base_url,
				$rel_url,
				string $owner_element = "",
				string $owner_attribute = "",
				string $content_type = ""): false|string {

		$rel_parts = parse_url($rel_url);

		if ((string) $rel_url === '') return $base_url;

		/**
		 * If parse_url failed to parse $rel_url return false to match the current "invalid thing" behavior
		 * of UrlHelper::validate().
		 *
		 * TODO: There are many places where a string return value is assumed.  We should either update those
		 * to account for the possibility of failure, or look into updating this function's return values.
		 */
		if ($rel_parts === false) {
			return false;
		}

		if (!empty($rel_parts['host']) && !empty($rel_parts['scheme'])) {
			return self::validate($rel_url);

		// protocol-relative URL (rare but they exist)
		} else if (str_starts_with($rel_url, "//")) {
			return self::validate("https:" . $rel_url);
		// allow some extra schemes for A href
		} else if (in_array($rel_parts["scheme"] ?? "", self::EXTRA_HREF_SCHEMES, true) &&
				$owner_element == "a" &&
				$owner_attribute == "href") {
			return $rel_url;
		// allow some extra schemes for links with feed-specified content type i.e. enclosures
		} else if ($content_type &&
				isset(self::EXTRA_SCHEMES_BY_CONTENT_TYPE[$content_type]) &&
				in_array($rel_parts["scheme"], self::EXTRA_SCHEMES_BY_CONTENT_TYPE[$content_type])) {
			return $rel_url;
		// allow limited subset of inline base64-encoded images for IMG elements
		} else if (($rel_parts["scheme"] ?? "") == "data" &&
				preg_match('%^image/(webp|gif|jpg|png|svg);base64,%', $rel_parts["path"]) &&
				$owner_element == "img" &&
				$owner_attribute == "src") {
			return $rel_url;
		} else {
			$base_parts = parse_url($base_url);

			$rel_parts['scheme'] = $base_parts['scheme'] ?? '';
			$rel_parts['host'] = $base_parts['host'] ?? '';
			$rel_parts['port'] = $base_parts['port'] ?? '';

			if (($rel_parts['path'] ?? "") !== "") {

				// we append dirname() of base path to relative URL path as per RFC 3986 section 5.2.2
				// if base path ends with / use it directly
				$base_path = $base_parts['path'] ?? '';
				$base_path = str_ends_with($base_path, '/') ? $base_path : with_trailing_slash(dirname($base_path));

				// 1. absolute relative path (/test.html) = no-op, proceed as is

				// 2. dotslash relative URI (./test.html) - strip "./", append base path
				if (str_starts_with($rel_parts['path'], './')) {
					$rel_parts['path'] = $base_path . substr($rel_parts['path'], 2);
				// 3. anything else relative (test.html) - append dirname() of base path
				} else if (!str_starts_with($rel_parts['path'], '/')) {
					$rel_parts['path'] = $base_path . $rel_parts['path'];
				}

				//$rel_parts['path'] = str_replace("/./", "/", $rel_parts['path']);
				//$rel_parts['path'] = str_replace("//", "/", $rel_parts['path']);
			} else {
				// no path of its own ("#footnote" or "?page=2"), so it refers to the base document as per RFC 3986 section 5.2.2
				$rel_parts['path'] = $base_parts['path'] ?? '';

				if (isset($rel_parts['query']) === false && isset($base_parts['query']) === true)
					$rel_parts['query'] = $base_parts['query'];
			}

			return self::validate(self::build_url($rel_parts));
		}
	}

	/**
	 * Base URL a link should be resolved against: a fragment ("#notes") or a query
	 * ("?page=2") belongs to the article document rather than the site, but only
	 * when the article URL can serve as a base - a non-HTTP one (a mailto:, say)
	 * has no host to resolve against.
	 */
	public static function link_base(?string $article_url, string $href, string $site_url): string {
		$document_relative = str_starts_with($href, '#') || str_starts_with($href, '?');

		if ($document_relative === false || $article_url === null || $article_url === '')
			return $site_url;

		return (string) parse_url($article_url, PHP_URL_HOST) !== '' ? $article_url : $site_url;
	}

	/** extended filtering involves validation for safe ports and loopback
	 * @param ?string $error set to why the URL was rejected
	 * @return false|string false if something went wrong, otherwise the URL string
	 */
	public static function validate(string $url, bool $extended_filtering = false, ?string &$error = null): false|string {
		$error = null;

		$url = clean($url);

		# fix protocol-relative URLs
		if (str_starts_with($url, "//"))
			$url = "https:" . $url;

		$tokens = parse_url($url);

		// this isn't really necessary because filter_var(... FILTER_VALIDATE_URL) requires host and scheme
		// as per https://php.watch/versions/7.3/filter-var-flag-deprecation but it might save time
		if (empty($tokens['host']) === true) {
			$error = $tokens === false ? 'malformed URL' : 'no host name in URL';
			return false;
		}

		if (in_array(strtolower($tokens['scheme']), ['http', 'https']) === false) {
			$error = 'scheme is not http or https';
			return false;
		}

		$host = self::normalize_host($tokens['host'], $error);

		if ($host === null)
			return false;

		$tokens['host'] = $host;

		// separate set of tokens with urlencoded 'path' because filter_var() rightfully fails on non-latin characters
		// (used for validation only, we actually request the original URL, in case of urlencode breaking it)
		$tokens_filter_var = $tokens;

		if ($tokens['path'] ?? false) {
			$tokens_filter_var['path'] = implode('/',
										array_map(rawurlencode(...),
											array_map(rawurldecode(...),
												explode('/', $tokens['path']))));
		}

		$url = self::build_url($tokens);
		$url_filter_var = self::build_url($tokens_filter_var);

		if (filter_var($url_filter_var, FILTER_VALIDATE_URL) === false) {
			$error = 'malformed URL';
			return false;
		}

		if ($extended_filtering === true && self::passes_extended_filters($tokens, $error) === false)
			return false;

		return $url;
	}

	/**
	 * Convert an IDNA hostname to punycode if possible.
	 *
	 * @param string $host hostname to convert
	 * @param ?string $error set to why the host was rejected
	 * @return ?string the host to use, or null when it cannot be converted
	 */
	private static function normalize_host(string $host, ?string &$error): ?string {
		if (function_exists("idn_to_ascii") === false || mb_detect_encoding($host) === 'ASCII')
			return $host;

		$punycode = defined('IDNA_NONTRANSITIONAL_TO_ASCII') === true && defined('INTL_IDNA_VARIANT_UTS46') === true
			? idn_to_ascii($host, IDNA_NONTRANSITIONAL_TO_ASCII, INTL_IDNA_VARIANT_UTS46)
			: idn_to_ascii($host);

		// if `idn_to_ascii` failed
		if ($punycode === false) {
			$error = 'invalid internationalized host name';
			return null;
		}

		return $punycode;
	}

	/**
	 * A redirect target has to pass the same checks as the requested URL.
	 *
	 * @param ?string $error set to why the URL was rejected
	 */
	private static function redirect_target_allowed(UriInterface $uri, bool $strict_private_ip, ?string &$error): bool {
		if (self::validate($uri, true, $error) === false)
			return false;

		return $strict_private_ip === false || self::has_disallowed_ip((string) $uri, true, false) === false;
	}

	private static function validation_error_text(?string $error): string {
		return $error === null || $error === '' ? 'the redirect target is not allowed' : $error;
	}

	/**
	 * @param array<string, int|string> $tokens
	 */
	private static function passes_extended_filters(array $tokens, ?string &$error): bool {
		if (filter_var(getenv('IS_INTEGRATION_TESTING'), FILTER_VALIDATE_BOOLEAN) === true)
			return true;

		if (in_array($tokens['port'] ?? '', [80, 443, '']) === false) {
			$error = 'port is not 80 or 443';
			return false;
		}

		if (self::has_disallowed_ip($tokens, true) === true) {
			$error = 'host could not be resolved or resolves to a disallowed IP address';
			return false;
		}

		return true;
	}

	/**
	 * Normalize dotted IPv4 literals that may use octal, hexadecimal, or decimal syntax
	 * into a canonical dotted-quad string.
	 *
	 * e.g. "0177.0.0.1", "0x7f.0.0.1", and "127.0.0.1" all normalize to "127.0.0.1"
	 *
	 * @param string $host hostname or IPv4 literal to normalize
	 * @return ?string canonical dotted-quad IPv4 string, or null if the input is not a valid dotted IPv4 literal
	 */
	public static function canonicalizeIpv4Literal(string $host): ?string {
		if (self::isDottedIpv4Literal($host) === false)
			return null;

		$parts = explode('.', $host);
		$parts_count = count($parts);
		$val = 0;

		foreach ($parts as $i => $part) {
			$octet = intval($part, 0);

			if (self::isValidIpv4Octet($octet, $i, $parts_count) === false)
				return null;

			$val = self::mergeIpv4Octet($val, $octet, $i, $parts_count);
		}

		return long2ip($val);
	}

	/**
	 * Check whether the host looks like a dotted IPv4 literal using octal, hex, or decimal parts.
	 */
	private static function isDottedIpv4Literal(string $host): bool {
		// 1 to 4 dot-separated octal, hexadecimal, or decimal integers
		return preg_match('/^(0x[0-9a-f]+|\d+)(\.(0x[0-9a-f]+|\d+)){0,3}$/iD', $host) === 1;
	}

	/**
	 * Check that a single dotted IPv4 part fits the range allowed for its position.
	 */
	private static function isValidIpv4Octet(int $octet, int $index, int $parts_count): bool {
		// the final (least significant) part allows a larger value as there are fewer octets
		$max = ($index === $parts_count - 1) ? (1 << (8 * (5 - $parts_count))) - 1 : 255;

		return $octet >= 0 && $octet <= $max;
	}

	/**
	 * Merge a dotted IPv4 part into the accumulated integer value.
	 */
	private static function mergeIpv4Octet(int $value, int $octet, int $index, int $parts_count): int {
		if ($index === $parts_count - 1)
			return ($value << (8 * (5 - $parts_count))) | $octet;

		return ($value << 8) | $octet;
	}

	/**
	 * Check if a URL targets a disallowed IP (localhost, loopback, or private IPs on non-standard ports).
	 *
	 * Traffic to private IPs on standard ports (80 and 443) is allowed to mimic the original behavior of
	 * tt-rss, which (by omitting the port number in URLs) effectively only allowed the default ports.
	 *
	 * By default there will not be resolution of a host to IP, and validation of that IP, as it can introduce
	 * noticeable slowness when DNS is slow (or times out, etc.).  'UrlHelper::fetch()', at minimum, will have
	 * this additional validation enabled.
	 *
	 * @param string|array{scheme?: string, host?: string, port?: int} $url_or_tokens URL or pre-parsed URL tokens array
	 * @param bool $validate_resolved_ip whether to perform additional validation by resolving the host to an IP and validating that IP
	 * @param bool $allow_private_on_standard_ports when false, RFC1918/ULA addresses are rejected on every port, not only
	 *   on nonstandard ones. Callers handing the URL to the browser for a feed-controlled resource pass false: a private
	 *   target on port 80/443 is still a probe of the reader's local network.
	 * @return bool true if the URL should be rejected, false otherwise
	 */
	public static function has_disallowed_ip(string|array $url_or_tokens, bool $validate_resolved_ip = false,
			bool $allow_private_on_standard_ports = true): bool {
		$tokens = is_array($url_or_tokens) ? $url_or_tokens : parse_url($url_or_tokens);

		if (empty($tokens['host']))
			return false;

		$host = trim(strtolower($tokens['host']), '[].');
		$port = $tokens['port'] ?? null;
		$is_standard_port = $allow_private_on_standard_ports && ($port === null || $port === 80 || $port === 443);

		if ($host === '' || $host === 'localhost')
			return true;

		$ips = self::collectHostIps($host, $validate_resolved_ip);

		// Fail if we need to validate IPs but couldn't determine any.
		if (count($ips) === 0)
			return $validate_resolved_ip;

		foreach ($ips as $ip) {
			if (self::isDisallowedIp($ip, $is_standard_port) === true)
				return true;
		}

		return false;
	}

	/**
	 * @return array<int, string>
	 */
	private static function collectHostIps(string $host, bool $validate_resolved_ip): array {
		// literal IPv4/IPv6 (as-is) or a dotted IPv4 literal in octal/hex/decimal form
		if (filter_var($host, FILTER_VALIDATE_IP) !== false)
			return [ $host ];

		$canon_ipv4 = self::canonicalizeIpv4Literal($host);

		if ($canon_ipv4 !== null)
			return [ $canon_ipv4 ];

		if ($validate_resolved_ip === false)
			return [];

		return self::resolveHostIps($host);
	}

	/**
	 * @return array<int, string>
	 */
	private static function resolveHostIps(string $host): array {
		$ips = [];

		// A temporary resolver failure is expected for offline or blocked
		// hosts. Handle it as an empty result instead of letting the global
		// error handler log an E_WARNING on every feed update.
		$records = @dns_get_record($host, DNS_A | DNS_AAAA);

		if (is_array($records) === true) {
			foreach ($records as $r) {
				if (isset($r['ip']) === true)
					$ips[] = $r['ip'];

				if (isset($r['ipv6']) === true)
					$ips[] = $r['ipv6'];
			}
		}

		// Also include OS resolver results (e.g. '/etc/hosts', local container hostnames)
		$sys_ips = @gethostbynamel($host);

		if ($sys_ips !== false)
			return array_unique([ ...$ips, ...$sys_ips ]);

		return $ips;
	}

	/**
	 * Check whether a single (canonicalized) IP address is disallowed for fetching.
	 */
	private static function isDisallowedIp(string $ip, bool $is_standard_port): bool {
		// Canonicalize IPv6 and unwrap IPv4-mapped IPv6 (e.g., ::ffff:127.0.0.1 -> 127.0.0.1)
		$bin = inet_pton($ip);

		if ($bin !== false) {
			$ip = inet_ntop($bin);

			if (str_starts_with($ip, '::ffff:') === true && str_contains($ip, '.') === true) {
				$ip = substr($ip, 7);
				$bin = inet_pton($ip);
			}
		}

		// Reject loopback, link-local, and reserved ranges (127.0.0.0/8, 169.254.0.0/16, ::1, fe80::/10)
		if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_RES_RANGE) === false)
			return true;

		// Explicit check for IPv6 Unique Local Addresses (fc00::/7) on non-standard ports
		if ($is_standard_port === false && self::isUniqueLocalIpv6($bin) === true)
			return true;

		// Reject RFC1918 / private ranges on non-standard ports
		if ($is_standard_port === false && filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE) === false)
			return true;

		return false;
	}

	/**
	 * Check whether a packed address falls in the IPv6 Unique Local Address range (fc00::/7).
	 */
	private static function isUniqueLocalIpv6(string|false $bin): bool {
		return $bin !== false && strlen($bin) === 16 && (ord($bin[0]) & 0xfe) === 0xfc;
	}

	static function resolve_redirects(string $url, int $timeout): false|string {
		$client = self::get_client();

		try {
			$response = $client->request('HEAD', $url, [
				GuzzleHttp\RequestOptions::CONNECT_TIMEOUT => $timeout ?: Config::get(Config::FILE_FETCH_CONNECT_TIMEOUT),
				GuzzleHttp\RequestOptions::TIMEOUT => $timeout ?: Config::get(Config::FILE_FETCH_TIMEOUT),
				GuzzleHttp\RequestOptions::ALLOW_REDIRECTS => ['max' => 10, 'track_redirects' => true],
				GuzzleHttp\RequestOptions::HTTP_ERRORS => false,
				GuzzleHttp\RequestOptions::HEADERS => [
					'User-Agent' => Config::get_user_agent(),
					'Connection' => 'close',
				],
			]);
		} catch (Exception) {
			return false;
		}

		// If a history header value doesn't exist there was no redirection and the original URL is fine.
		$history_header = $response->getHeader(GuzzleHttp\RedirectMiddleware::HISTORY_HEADER);
		return ($history_header ? end($history_header) : $url);
	}

	/**
	 * @todo the multiple-argument approach has been deprecated for a long time, and should be removed
	 * @todo validate options
	 *
	 * @param array<string, bool|int|string>|string $options
	 * @return false|string false if something went wrong, otherwise string contents
	 */
	public static function fetch(array|string $options /* previously: 0: $url , 1: $type = false, 2: $login = false, 3: $pass = false,
				4: $post_query = false, 5: $timeout = false, 6: $timestamp = 0, 7: $useragent = false, 8: $encoding = false,
				9: $auth_type = "basic" */): false|string {

		self::$fetch_last_error = "";
		self::$fetch_last_error_code = -1;
		self::$fetch_last_error_content = "";
		self::$fetch_last_content_type = "";
		self::$fetch_last_modified = "";
		self::$fetch_effective_url = "";
		self::$fetch_effective_ip_addr = "";

		if (!is_array($options)) {

			// falling back on compatibility shim
			$option_names = [ "url", "type", "login", "pass", "post_query", "timeout", "last_modified", "useragent", "encoding", "auth_type" ];
			$tmp = [];

			for ($i = 0; $i < func_num_args(); $i++) {
				$tmp[$option_names[$i]] = func_get_arg($i);
			}

			$options = $tmp;

			/*$options = array(
					"url" => func_get_arg(0),
					"type" => @func_get_arg(1),
					"login" => @func_get_arg(2),
					"pass" => @func_get_arg(3),
					"post_query" => @func_get_arg(4),
					"timeout" => @func_get_arg(5),
					"timestamp" => @func_get_arg(6),
					"useragent" => @func_get_arg(7),
					"encoding" => @func_get_arg(8),
					"auth_type" => @func_get_arg(9),
			); */
		}

		$url = $options["url"];
		$type = $options["type"] ?? false;
		$login = $options["login"] ?? false;
		$pass = $options["pass"] ?? false;
		$auth_type = $options["auth_type"] ?? "basic";
		$post_query = $options["post_query"] ?? false;
		$timeout = $options["timeout"] ?? false;
		$last_modified = $options["last_modified"] ?? "";
		$useragent = $options["useragent"] ?? false;
		$followlocation = $options["followlocation"] ?? true;
		$max_size = $options["max_size"] ?? Config::get(Config::MAX_DOWNLOAD_FILE_SIZE); // in bytes
		$http_accept = $options["http_accept"] ?? false;
		$http_referrer = $options["http_referrer"] ?? false;
		$encoding = $options["encoding"] ?? false;
		$strict_private_ip = $options["strict_private_ip"] ?? false;

		$url = str_replace(' ', '%20', ltrim($url ?? '', ' '));

		Debug::log("[UrlHelper] handling URL: $url", Debug::LOG_EXTENDED);

		$validation_error = null;
		$url = self::validate($url, true, $validation_error);

		if (!$url) {
			self::$fetch_last_error = "Requested URL failed extended validation: $validation_error.";
			return false;
		}

		// this skip is needed for integration tests, please don't enable in production
		/* if (!getenv('__URLHELPER_ALLOW_LOOPBACK')) {
			$url_host = parse_url($url, PHP_URL_HOST);
			$ip_addr = gethostbyname($url_host);

			if (!$ip_addr || str_starts_with($ip_addr, '127.')) {
				self::$fetch_last_error = "URL hostname failed to resolve or resolved to a loopback address ($ip_addr)";
				return false;
			}
		} */

		$req_options = [
			GuzzleHttp\RequestOptions::CONNECT_TIMEOUT => $timeout ?: Config::get(Config::FILE_FETCH_CONNECT_TIMEOUT),
			GuzzleHttp\RequestOptions::TIMEOUT => $timeout ?: Config::get(Config::FILE_FETCH_TIMEOUT),
			GuzzleHttp\RequestOptions::HEADERS => [
				'User-Agent' => $useragent ?: Config::get_user_agent(),
			],
			'curl' => [],
		];

		if ($followlocation) {
			$req_options[GuzzleHttp\RequestOptions::ALLOW_REDIRECTS] = [
				'max' => 20,
				'track_redirects' => true,
				'on_redirect' => function(RequestInterface $request, ResponseInterface $response, UriInterface $uri) use ($strict_private_ip, &$validation_error) {
					if (self::redirect_target_allowed($uri, $strict_private_ip, $validation_error) === false) {
						self::$fetch_effective_url = (string) $uri;
						throw new GuzzleHttp\Exception\ResponseException("URL received during redirection failed extended validation: " .
								self::validation_error_text($validation_error) . '.',
							$request, $response);
					}
				},
			];
		} else {
			$req_options[GuzzleHttp\RequestOptions::ALLOW_REDIRECTS] = false;
		}

		if ($last_modified && !$post_query)
			$req_options[GuzzleHttp\RequestOptions::HEADERS]['If-Modified-Since'] = $last_modified;

		if ($http_accept)
			$req_options[GuzzleHttp\RequestOptions::HEADERS]['Accept'] = $http_accept;

		if ($encoding)
			$req_options[GuzzleHttp\RequestOptions::HEADERS]['Accept-Encoding'] = $encoding;
		elseif (self::usingCurl())
			$req_options['curl'][\CURLOPT_ENCODING] = '';

		if  ($http_referrer)
			$req_options[GuzzleHttp\RequestOptions::HEADERS]['Referer'] = $http_referrer;

		if (in_array($auth_type, ['basic', 'digest']) && $login && $pass) {
			// Let Guzzle handle the details for auth types it supports
			$req_options[GuzzleHttp\RequestOptions::AUTH] = [$login, $pass, $auth_type];
		} elseif ($auth_type === 'any' && self::usingCurl()) {
			$req_options['curl'][\CURLOPT_HTTPAUTH] = \CURLAUTH_ANY;
			if ($login && $pass)
				$req_options['curl'][\CURLOPT_USERPWD] = "$login:$pass";
		}

		if ($post_query)
			$req_options[GuzzleHttp\RequestOptions::FORM_PARAMS] = $post_query;

		if ($max_size) {
			$req_options[GuzzleHttp\RequestOptions::PROGRESS] = function($download_size, $downloaded, $upload_size, $uploaded) use(&$max_size, $url) {
				//Debug::log("[curl progressfunction] $downloaded $max_size", Debug::$LOG_EXTENDED);

				if ($downloaded > $max_size) {
					Debug::log("[UrlHelper] fetch error: max size of $max_size bytes exceeded when downloading $url .  Aborting.", Debug::LOG_VERBOSE);
					throw new \LengthException("Download exceeded size limit");
				}
			};

			# Alternative/supplement to `progress` checking
			$req_options[GuzzleHttp\RequestOptions::ON_HEADERS] = function(ResponseInterface $response) use(&$max_size, $url) {
				$content_length = $response->getHeaderLine('Content-Length');
				if ($content_length > $max_size) {
					Debug::log("[UrlHelper] fetch error: server indicated (via 'Content-Length: {$content_length}') max size of $max_size bytes " .
							"would be exceeded when downloading $url .  Aborting.", Debug::LOG_VERBOSE);
						throw new \LengthException("Server sent 'Content-Length' exceeding download limit");
				}
			};
		}

		$client = self::get_client();

		try {
			$response = $client->request($post_query ? 'POST' : 'GET', $url, $req_options);
		} catch (\LengthException $ex) {
			// Either 'Content-Length' indicated the download limit would be exceeded, or the transfer actually exceeded the download limit.
			self::$fetch_last_error = $ex->getMessage();
			return false;
		} catch (GuzzleHttp\Exception\GuzzleException $ex) {
			self::$fetch_last_error = $ex->getMessage();

			if ($ex instanceof GuzzleHttp\Exception\ResponseException) {
				if ($ex instanceof GuzzleHttp\Exception\BadResponseException) {
					// 4xx or 5xx
					self::$fetch_last_error_code = $ex->getResponse()->getStatusCode();

					// If credentials were provided and we got a 403 back, retry once with auth type 'any'
					// to attempt compatibility with unusual configurations.
					if ($login && $pass && self::$fetch_last_error_code === 403 && $auth_type !== 'any') {
						$options['auth_type'] = 'any';
						return self::fetch($options);
					}

					self::$fetch_last_content_type = $ex->getResponse()->getHeaderLine('content-type');

					if ($type && !str_contains(self::$fetch_last_content_type, "$type"))
						self::$fetch_last_error_content = (string) $ex->getResponse()->getBody();
				} elseif ($ex instanceof GuzzleHttp\Exception\ResponseTransferException) {
					// By default, all supported encoding types are sent via `Accept-Encoding` and decoding of
					// responses with `Content-Encoding` is automatically attempted.  If this fails, we do a
					// single retry with `Accept-Encoding: none` (intentionally invalid) to try and force an
					// unencoded response.
					if ($ex->getRequest()->getHeaderLine('accept-encoding') !== 'none') {
						$options['encoding'] = 'none';
						return self::fetch($options);
					}
				}
			}

			return false;
		}

		// Keep setting expected 'fetch_last_error_code' and 'fetch_last_error' values
		self::$fetch_last_error_code = $response->getStatusCode();
		self::$fetch_last_error = "HTTP/{$response->getProtocolVersion()} {$response->getStatusCode()} {$response->getReasonPhrase()}";
		self::$fetch_last_modified = $response->getHeaderLine('last-modified');
		self::$fetch_last_content_type = $response->getHeaderLine('content-type');

		// If a history header value doesn't exist there was no redirection and the original URL is fine.
		$history_header = $response->getHeader(GuzzleHttp\RedirectMiddleware::HISTORY_HEADER);
		self::$fetch_effective_url = $history_header ? end($history_header) : $url;

		// This shouldn't be necessary given the checks that occur during potential redirects, but we'll do it anyway.
		if (self::validate(self::$fetch_effective_url, true, $validation_error) === false) {
			self::$fetch_last_error = "URL received after redirection failed extended validation: $validation_error.";
			return false;
		}

		self::$fetch_effective_ip_addr = gethostbyname(parse_url(self::$fetch_effective_url, PHP_URL_HOST));

		// this skip is needed for integration tests, please don't enable in production
		/* if (!getenv('__URLHELPER_ALLOW_LOOPBACK')) {
			if (!self::$fetch_effective_ip_addr || str_starts_with(self::$fetch_effective_ip_addr, '127.')) {
				self::$fetch_last_error = 'URL hostname received after redirection failed to resolve or resolved to a loopback address (' .
					self::$fetch_effective_ip_addr . ')';
				return false;
			}
		} */

		$body = (string) $response->getBody();

		if (!$body) {
			self::$fetch_last_error = 'Successful response, but no content was received.';
			return false;
		}

		return $body;
	}

	/**
	 * Run a fetch without leaking its result statics into the caller's state.
	 *
	 * @param array<string, mixed> $options
	 * @return array{0: false|string, 1: string, 2: string}
	 */
	public static function fetchWithState(array $options): array {
		$state = [
			self::$fetch_last_error,
			self::$fetch_last_error_code,
			self::$fetch_last_error_content,
			self::$fetch_last_content_type,
			self::$fetch_last_modified,
			self::$fetch_effective_url,
			self::$fetch_effective_ip_addr,
		];

		try {
			$body = self::fetch($options);
			return [$body, self::$fetch_last_content_type, self::$fetch_effective_url];
		} finally {
			[
				self::$fetch_last_error,
				self::$fetch_last_error_code,
				self::$fetch_last_error_content,
				self::$fetch_last_content_type,
				self::$fetch_last_modified,
				self::$fetch_effective_url,
				self::$fetch_effective_ip_addr,
			] = $state;
		}
	}

	/**
	 * @return false|string false if the provided URL didn't match expected patterns, otherwise the video ID string
	 */
	public static function url_to_youtube_vid(string $url): false|string {
		$url = str_replace("youtube.com", "youtube-nocookie.com", $url);

		$regexps = [
			"/\/\/www\.youtube-nocookie\.com\/v\/([\w-]+)/",
			"/\/\/www\.youtube-nocookie\.com\/embed\/([\w-]+)/",
			"/\/\/www\.youtube-nocookie\.com\/watch\?v=([\w-]+)/",
			"/\/\/youtu.be\/([\w-]+)/",
		];

		foreach ($regexps as $re) {
			$matches = [];

			if (preg_match($re, $url, $matches)) {
				return $matches[1];
			}
		}

		return false;
	}


}
