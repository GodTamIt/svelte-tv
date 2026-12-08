# SPDX-License-Identifier: Apache-2.0

# List every recipe.
default:
    @just --list

# Install dependencies from the npm lockfile.
install:
    npm ci

# Serve the gallery in a browser.
dev:
    npm run dev

# Type-check and run the tests.
check:
    npm run check

# Run the tests without the type-check.
test:
    npm test

# Build the gallery for one host.
build target="browser":
    npm run build -- --mode {{ target }}

# Build every browser format and the shared Apple scene bundle.
build-all:
    npm run build:all

# Exercise the built gallery with a remote in Chromium.
smoke *targets:
    npm run smoke -- {{ targets }}

# Stage the npm package in dist/npm and build a consumer app against it.
package:
    npm run package
    npm run package:check

# Release a version: patch, minor, major, prerelease, or an exact one such as 0.3.0-next.1.
release version:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ "$(git branch --show-current)" != main ]; then echo "Release from main." >&2; exit 1; fi
    if [ -n "$(git status --porcelain)" ]; then echo "Commit or set aside your changes first." >&2; exit 1; fi
    git pull --ff-only
    npm version {{ quote(version) }} --preid next --no-git-tag-version >/dev/null
    version=$(node -p 'require("./package.json").version')
    trap 'git checkout -- package.json package-lock.json' ERR
    npm run check
    just package
    git commit --quiet -am "release: $version" -m "Publish svelte-tv-native $version to npm."
    trap - ERR
    git tag -a "v$version" -m "Svelte TV $version"
    git push --atomic origin main "v$version"
    echo "Pushed v$version; the release workflow publishes it."
