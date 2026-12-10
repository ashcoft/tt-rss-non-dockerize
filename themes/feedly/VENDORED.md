# Vendored Feedly theme

`themes/feedly` is a copy of [ashcoft/tt-rss-feedly-theme](https://github.com/ashcoft/tt-rss-feedly-theme),
tracking **v4.7.9**.

The app loads the built CSS from `dist/` (`feedly/dist/feedly.css`,
`feedly/dist/feedly_night.css`, …), so `src/` and `dist/` have to move together.

## Local additions, not upstream

- `feedly_auto.css`, `feedly-sepia_auto.css`, `feedly-sepia-contrast_auto.css`,
  `feedly-high-contrast_auto.css` and their `dist/` copies: `prefers-color-scheme`
  shims, so a single theme entry can follow the system theme.
- `scripts/foreach.cjs`: replaces `@goenning/foreach-cli`, which pinned a glob
  range covered by GHSA-g3hv-75wg-m249.
- The `overrides` block in `package.json`, pinning `cross-spawn` and `minimatch`.
- The `lib -> ../../lib` and `vendor -> ../../vendor` symlinks into this tree.

## Updating

1. Copy `src/` from the new release over `themes/feedly/src/`.
2. Rebuild `dist/` for every non-underscore source: compile with
   `lessc --source-map-inline`, then minify with
   `lightningcss --browserslist -m`. Leave the `*_auto.css` shims alone — they
   are local.
3. Bump the version in `package.json` and `package-lock.json`, and the release
   badge in `README.md`.

Do not copy the theme repository's `dist` branch: it is frozen at 4.1.0 and
predates the current release workflow, which is why this copy previously
reported v1.0.0.
