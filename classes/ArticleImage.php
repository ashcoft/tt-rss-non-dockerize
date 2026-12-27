<?php
class ArticleImage {
        /** Script-driven pages keep their metadata deep in the document (a Google
         *  News article page puts og:image at ~590 KB), so the document is parsed
         *  up to the size the fetcher is willing to download. */
        private const MAX_PARSE_CHARS = 2097152;

        /** The content-image guess stays on the start of the page: a header logo is
         *  a better answer than whatever a script blob at the end references. */
        private const CONTENT_SCAN_CHARS = 524288;

        /**
         * Extract the social preview image from an article page.
         *
         * Checks Open Graph, Twitter card, schema.org and image_src metadata before
         * falling back to the first content image.
         */
        public static function extract(string $html, string $base_url): string {
                if (trim($html) === "") {
                        return "";
                }

                $doc = self::loadHtmlDocument(self::clamp($html, self::MAX_PARSE_CHARS));

                if ($doc === null) {
                        return "";
                }

                $image = self::findMetadataImage($doc, $base_url);

                if ($image !== "") {
                        return $image;
                }

                $start = self::clamp($html, self::CONTENT_SCAN_CHARS);

                if ($start !== $html) {
                        $doc = self::loadHtmlDocument($start);
                }

                return $doc !== null ? self::findContentImage($doc, $base_url) : "";
        }

        private static function clamp(string $html, int $chars): string {
                return mb_strlen($html) > $chars ? mb_substr($html, 0, $chars) : $html;
        }

        /**
         * Whether the URL is a Google News item page rather than an article.
         *
         * Those pages describe the aggregator: their preview image is one brand tile
         * shared by every item, so the publisher page has to be resolved first.
         */
        public static function isGoogleNewsArticleUrl(string $url): bool {
                $parts = parse_url($url);

                if (is_array($parts) === false) {
                        return false;
                }

                $host = strtolower((string)($parts["host"] ?? ""));
                $path = (string)($parts["path"] ?? "");

                return $host === "news.google.com" && str_starts_with($path, "/rss/articles/");
        }

        /**
         * Article id in a Google News item link, empty when the link has none.
         */
        public static function googleNewsArticleId(string $url): string {
                if (self::isGoogleNewsArticleUrl($url) === false) {
                        return "";
                }

                $path = (string)parse_url($url, PHP_URL_PATH);
                $id = basename(rtrim($path, "/"));

                return $id === "." || $id === "" ? "" : $id;
        }

        /**
         * Slugs a WordPress permalink might use in the REST API.
         *
         * Some permalinks append the post ID (slug-12345) while the REST API
         * expects the bare slug, so both variants are worth trying.
         *
         * @param string $url Article permalink.
         *
         * @return array<int, string>
         */
        public static function wordpressSlugCandidates(string $url): array {
                $path = (string)parse_url($url, PHP_URL_PATH);
                $segment = rawurldecode(basename(rtrim($path, "/")));

                // Some permalink formats append a suffix that is not part of the slug.
                $segment = (string)preg_replace('/\.html?$/i', "", $segment);

                if ($segment === "") {
                        return [];
                }

                $stripped = preg_replace('/-\d+$/', "", $segment);

                // Prefer the bare slug: permalinks with an ID suffix are the common
                // case that needs the fallback, and it saves a lookup for the rest.
                if (is_string($stripped) === true && $stripped !== "" && $stripped !== $segment) {
                        return [$segment, $stripped];
                }

                return [$segment];
        }

        /**
         * Take the first image out of a WordPress REST API posts response.
         *
         * @param string $json WordPress REST response body.
         * @param string $base_url URL relative images are resolved against.
         * @param string $article_url URL the post has to match, empty to skip the check.
         *
         * @return string
         */
        /**
         * Normalize two URLs enough to tell whether they point at the same page.
         *
         * @param string $a First URL.
         * @param string $b Second URL.
         *
         * @return bool
         */
        public static function sameUrl(string $a, string $b): bool {
                $left = self::urlKey($a);
                $right = self::urlKey($b);

                return $left !== "" && $left === $right;
        }

        private static function urlKey(string $url): string {
                $parts = parse_url($url);

                if (is_array($parts) === false) {
                        return "";
                }

                $host = strtolower((string)($parts["host"] ?? ""));
                $path = rtrim((string)($parts["path"] ?? ""), "/");

                return $host === "" ? "" : $host . $path;
        }

        /**
         * Return the post a WordPress REST response describes, when it is the one
         * the article URL points at.
         *
         * @param string $json WordPress REST response body.
         * @param string $article_url URL the post has to match, empty to skip the check.
         *
         * @return array<string, mixed>|null
         */
        public static function matchingWordpressPost(string $json, string $article_url): ?array {
                $data = json_decode($json, true);

                if (is_array($data) === false) {
                        return null;
                }

                $post = $data[0] ?? null;

                if (is_array($post) === false) {
                        return null;
                }

                if ($article_url !== "" && self::sameUrl((string)($post["link"] ?? ""), $article_url) === false) {
                        return null;
                }

                return $post;
        }

        /**
         * Take the first image out of a WordPress REST API posts response.
         *
         * @param string $json WordPress REST response body.
         * @param string $base_url URL relative images are resolved against.
         * @param string $article_url URL the post has to match, empty to skip the check.
         *
         * @return string
         */
        public static function extractFromWordpressJson(string $json, string $base_url,
                        string $article_url = ""): string {
                $post = self::matchingWordpressPost($json, $article_url);

                if ($post === null) {
                        return "";
                }

                $content = $post["content"]["rendered"] ?? "";

                if (is_string($content) === true && $content !== "") {
                        $image = self::extract($content, $base_url);

                        if ($image !== "") {
                                return $image;
                        }
                }

                $featured = $post["jetpack_featured_media_url"] ?? "";

                if (is_string($featured) === true && $featured !== "") {
                        return self::resolveImageCandidate($featured, $base_url);
                }

                return "";
        }

        private static function loadHtmlDocument(string $html): ?DOMDocument {
                $doc = new DOMDocument();
                $previous = libxml_use_internal_errors(true);
                $loaded = $doc->loadHTML('<?xml encoding="UTF-8">' . $html,
                        LIBXML_NOWARNING | LIBXML_NOERROR);
                libxml_clear_errors();
                libxml_use_internal_errors($previous);

                return $loaded !== false ? $doc : null;
        }

        private static function findMetadataImage(DOMDocument $doc, string $base_url): string {
                return self::firstCandidate($doc, $base_url, [
                        "//meta[translate(@property, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'og:image']/@content",
                        "//meta[translate(@property, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'og:image:url']/@content",
                        "//meta[translate(@property, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'og:image:secure_url']/@content",
                        "//meta[translate(@name, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'twitter:image']/@content",
                        "//meta[translate(@name, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'twitter:image:src']/@content",
                        "//meta[translate(@itemprop, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'image']/@content",
                        "//link[translate(@rel, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'image_src']/@href",
                ]);
        }

        private static function findContentImage(DOMDocument $doc, string $base_url): string {
                return self::firstCandidate($doc, $base_url, ["//img[@src]/@src"]);
        }

        /**
         * First candidate of the given XPath queries that resolves to a usable URL.
         *
         * @param array<int, string> $queries
         */
        private static function firstCandidate(DOMDocument $doc, string $base_url, array $queries): string {
                $image = "";
                $xpath = new DOMXPath($doc);
                $baseNode = $xpath->query("//base[@href]/@href")->item(0);

                if ($baseNode !== null) {
                        $resolvedBase = UrlHelper::rewrite_relative($base_url, trim((string)$baseNode->nodeValue), "base", "href");

                        if ($resolvedBase !== false && $resolvedBase !== "") {
                                $base_url = $resolvedBase;
                        }
                }

                foreach ($queries as $query) {
                        foreach ($xpath->query($query) as $node) {
                                $image = self::resolveImageCandidate(trim((string)$node->nodeValue), $base_url);

                                if ($image !== "") {
                                        break 2;
                                }
                        }
                }

                return $image;
        }

        private static function resolveImageCandidate(string $src, string $base_url): string {
                $image = "";

                if ($src !== "" && str_starts_with($src, "data:") === false) {
                        $candidate = UrlHelper::rewrite_relative($base_url, $src, "img", "src");

                        if ($candidate !== false && UrlHelper::has_disallowed_ip($candidate, true, false) === false) {
                                $image = $candidate;
                        }
                }

                return $image;
        }
}
