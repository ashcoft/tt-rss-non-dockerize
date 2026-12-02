## This plugin filters duplicate images using perceptual image hashing

* Hashing library: https://github.com/jenssegers/imagehash
* Requires PostgreSQL 14+ (uses native `bit_count()`)

### Installation

- Git clone to ``plugins.local/af_img_phash``
- Run `composer install --working-dir=plugins.local/af_img_phash --no-dev` (required; the hashing library is loaded from `vendor/`)
- Enable in feed editor for specific feeds (after enabling the plugin)
