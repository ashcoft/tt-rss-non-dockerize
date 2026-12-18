#!/usr/bin/env bash
#
# Release the main branch with semantic-release.
#
# Build before semantic-release so a broken build aborts without creating a tag.
# semantic-release creates the tag and GitHub release; this script then attaches
# tt-rss.tar.gz and tt-rss.zip and keeps the newest release in the latest slot.
#
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ "$(git rev-parse --abbrev-ref HEAD)" != "main" ]]; then
  echo "release: expected branch main, got $(git rev-parse --abbrev-ref HEAD)" >&2
  exit 1
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "release: gh is required to upload release assets" >&2
  exit 1
fi

args=("$@")
if [[ -z "${CI:-}" ]]; then
  args+=(--no-ci)
fi

# Pin pnpm 12 to match CI and the Docker build: 10+ is the first major that reads
# the overrides declared in pnpm-workspace.yaml, which the lockfile records. Node
# 26 no longer bundles corepack, so fall back to the pnpm installed by
# pnpm/action-setup in CI.
if command -v corepack >/dev/null 2>&1; then
  pnpm_cmd=(corepack pnpm@12)
else
  pnpm_cmd=(pnpm)
fi

"${pnpm_cmd[@]}" run build
"${pnpm_cmd[@]}" exec semantic-release "${args[@]}"

tag=$(git describe --tags --abbrev=0 --match '[0-9]*')
if [[ "$(git rev-list -n 1 "$tag")" != "$(git rev-parse HEAD)" ]]; then
  echo "release: no new release; skipping asset upload"
  exit 0
fi

bash scripts/package-release-assets.sh "$tag"
gh release upload "$tag" tt-rss.tar.gz tt-rss.zip --clobber
gh release edit "$tag" --latest >/dev/null 2>&1 || true

echo "release: released $tag with tt-rss.tar.gz and tt-rss.zip"
