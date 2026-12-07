Tiny Tiny RSS (tt-rss)
======================

Tiny Tiny RSS (tt-rss) is a free, flexible, open-source, web-based news feed (RSS/Atom/other) reader and aggregator.

[![Docs](https://github.com/ashcoft/tt-rss-non-dockerize/actions/workflows/pages.yml/badge.svg)](https://github.com/ashcoft/tt-rss-non-dockerize/actions/workflows/pages.yml)
[![Container](https://github.com/ashcoft/tt-rss-non-dockerize/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/ashcoft/tt-rss-non-dockerize/actions/workflows/docker-publish.yml)
[![Release](https://img.shields.io/github/v/release/ashcoft/tt-rss-non-dockerize)](https://github.com/ashcoft/tt-rss-non-dockerize/releases)
[![GHCR](https://img.shields.io/badge/ghcr.io-tt--rss--non--dockerize-blue?logo=github)](https://github.com/ashcoft/tt-rss-non-dockerize/pkgs/container/tt-rss-non-dockerize)

**Install guide:** [ashcoft.github.io/tt-rss-non-dockerize](https://ashcoft.github.io/tt-rss-non-dockerize/) ·
**Container:** `ghcr.io/ashcoft/tt-rss-non-dockerize:latest` ·
**Releases:** [tarballs](https://github.com/ashcoft/tt-rss-non-dockerize/releases)

## Getting started

The [install guide](https://ashcoft.github.io/tt-rss-non-dockerize/) covers a native
Debian/Ubuntu setup (nginx, PHP-FPM, PostgreSQL) and the container image. In short, run this
fork straight from a host:

```bash
composer install --no-dev
corepack pnpm install --frozen-lockfile
corepack pnpm run build        # writes dist/, required by index.php
php update.php --update-schema=force-yes
```

or use the published image, which bundles nginx, PHP-FPM and the built frontend:

```bash
docker run -d --name tt-rss -p 8080:8080 \
  -e TTRSS_DB_HOST=db -e TTRSS_DB_NAME=ttrss \
  -e TTRSS_DB_USER=ttrss -e TTRSS_DB_PASS=secret \
  -e TTRSS_UPDATE_SCHEMA=1 \
  ghcr.io/ashcoft/tt-rss-non-dockerize:latest
```

`docker-compose.yml` wires the app to PostgreSQL and adds the feed updater. Configuration is
read from `TTRSS_*` environment variables, so no `config.php` is required.

### Included Theme

This fork includes the [Feedly theme](https://github.com/ashcoft/tt-rss-feedly-theme) as a default theme. The compiled CSS files are in `themes/feedly/dist/`.

## Pinned versions

These are the versions this fork builds and tests with. The last column names the file that
holds each pin, so this table is a quick reference rather than a second source of truth.

| Component | Pin | Where |
| --- | --- | --- |
| PHP | 8.3 (`php:8.3-fpm-alpine`); CI runs 8.3, 8.4, 8.5, 8.6 and 8.7 | `Dockerfile`, `.github/workflows/php-code-quality.yml` |
| Node.js | 24 (`node:24-alpine`, as in the install guide); lint jobs use the current LTS, the release job 26 | `Dockerfile`, `docs/index.html`, `.github/workflows/` |
| pnpm | 9 (lockfile v9) | `.github/workflows/`, `pnpm-lock.yaml` |
| Composer | 2 (`composer:2`) | `Dockerfile` |
| PostgreSQL | 16 (`postgres:16-alpine`) | `docker-compose.yml` |
| Feedly theme | 4.1.0 | `themes/feedly/package.json` |

The frontend is built from `pnpm-lock.yaml` and the backend from `composer.lock`; both are
committed, so a checkout reproduces the dependency set the image was built from. The fork tracks
`tt-rss/tt-rss` `main`, and each sync is a merge commit named `Merge upstream tt-rss main`.

## Some notes about this project

* The original tt-rss project, hosted at https://tt-rss.org/ and its various subdomains, was retired on 2025-11-01.
  * Massive thanks to fox for creating tt-rss, and maintaining it (and absolutely everything else that went along with it) for so many years.
* This project (https://github.com/tt-rss/tt-rss) is a fork of tt-rss as of 2025-10-03, created by one of its long-time contributors (`wn_`/`wn_name` on `tt-rss.org`, `supahgreg` on `github.com`).
  * The goal is (as you might expect) to continue tt-rss development.
  * No major breaking changes are planned.
  * Like the original project:
    * The minimum PHP version supported by tt-rss will match [what's in Debian's current `stable` release](https://packages.debian.org/stable/php).
    * What's on the `main` branch (or `latest` and the most recent `sha-*` tag for the Docker images) is intended to be stable
      and safe for use.  Like all software, however, bugs sometimes slip through; the goal is to address those bugs promptly.
    * Using the latest code/image is strongly encouraged, and may be a prerequisite to getting support in certain situations.
  * Developer note: Due to use of `invalid@email.com` on `supahgreg`'s pre-2025-10-03 commits (which were done on `tt-rss.org`) GitHub incorrectly shows `ivanivanov884`
    (the GitHub user associated with that e-mail address) as the author instead of `wn_`/`supahgreg`.  Apologies for any confusion.  `¯\_(ツ)_/¯`
* Docker images (for `linux/amd64` and `linux/arm64`; drop-in replacements for the old images;
  see [the installation guide](https://tt-rss.org/docs/Installation-Guide.html)) are being built and published
  ([via GitHub Actions](https://github.com/tt-rss/tt-rss/actions/workflows/publish.yml)) to:
  * Docker Hub (as [supahgreg/tt-rss](https://hub.docker.com/r/supahgreg/tt-rss/) and [supahgreg/tt-rss-web-nginx](https://hub.docker.com/r/supahgreg/tt-rss-web-nginx/)).
  * GitHub Container Registry (as [ghcr.io/tt-rss/tt-rss](https://github.com/orgs/tt-rss/packages/container/package/tt-rss)
    and [ghcr.io/tt-rss/tt-rss-web-nginx](https://github.com/orgs/tt-rss/packages/container/package/tt-rss-web-nginx)).
* Documentation from https://tt-rss.org has been recreated in https://github.com/tt-rss/tt-rss.github.io,
  which is the new source for https://tt-rss.org content.
  * The original project's repository that held content for https://tt-rss.org was mirrored to https://github.com/tt-rss/tt-rss-web-static .
    Some content tweaks were made after mirroring (prior to the new repository being set up), and the repository is now archived.
* Plugins that were under https://gitlab.tt-rss.org/tt-rss/plugins have been mirrored to `https://github.com/tt-rss/tt-rss-plugin-*`.
  * Plugin repository names have changed to get a consistent `tt-rss-plugin-*` prefix.

## Development and contributing

Contributions (code, translations, reporting issues, etc.) are welcome. Please see [CONTRIBUTING.md](CONTRIBUTING.md) for more information.

## License

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program.  If not, see <http://www.gnu.org/licenses/>.

Copyright (c) 2005 Andrew Dolgov (unless explicitly stated otherwise).
