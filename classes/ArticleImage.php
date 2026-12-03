<?php
class ArticleImage {
        /**
         * Extract the social preview image from an article page.
         *
         * Checks Open Graph, Twitter card, schema.org and image_src metadata before
         * falling back to the first content image.
         */
        public static function extract(string $html, string $base_url): string {
                $image = "";

                if (trim($html) !== "") {
                        $doc = self::loadHtmlDocument($html);

                        if ($doc !== null) {
                                $image = self::findOgImage($doc, $base_url);
                        }
                }

                return $image;
        }

        private static function loadHtmlDocument(string $html): ?DOMDocument {
                $doc = new DOMDocument();
                $previous = libxml_use_internal_errors(true);
                $loaded = $doc->loadHTML('<?xml encoding="UTF-8">' . mb_substr($html, 0, 524288),
                        LIBXML_NOWARNING | LIBXML_NOERROR);
                libxml_clear_errors();
                libxml_use_internal_errors($previous);

                return $loaded !== false ? $doc : null;
        }

        private static function findOgImage(DOMDocument $doc, string $base_url): string {
                $image = "";
                $xpath = new DOMXPath($doc);
                $baseNode = $xpath->query("//base[@href]/@href")->item(0);

                if ($baseNode !== null) {
                        $resolvedBase = UrlHelper::rewrite_relative($base_url, trim((string)$baseNode->nodeValue), "base", "href");

                        if ($resolvedBase !== false && $resolvedBase !== "") {
                                $base_url = $resolvedBase;
                        }
                }

                $queries = [
                        "//meta[translate(@property, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'og:image']/@content",
                        "//meta[translate(@property, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'og:image:url']/@content",
                        "//meta[translate(@property, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'og:image:secure_url']/@content",
                        "//meta[translate(@name, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'twitter:image']/@content",
                        "//meta[translate(@name, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'twitter:image:src']/@content",
                        "//meta[translate(@itemprop, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'image']/@content",
                        "//link[translate(@rel, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'image_src']/@href",
                        "//img[@src]/@src",
                ];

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
