# SPDX-License-Identifier: BSD-2-Clause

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
    npm run build -- --mode {{target}}

# Build every browser format and the shared Apple scene bundle.
build-all:
    npm run build:all

# Exercise the built gallery with a remote in Chromium.
smoke *targets:
    npm run smoke -- {{targets}}
