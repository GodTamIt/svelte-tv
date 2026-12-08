# Releasing

`svelte-tv-native` is published to npm from GitHub Actions. You run one command; the [release workflow](../.github/workflows/release.yml) checks the tagged commit again and publishes it.

```sh
just release patch        # 0.1.0 → 0.1.1
just release minor        # 0.1.1 → 0.2.0
just release prerelease   # 0.2.0 → 0.2.1-next.0, published under the `next` dist-tag
just release 1.0.0        # an exact version
```

`just release` works on a clean `main` that is up to date with `origin`. It does the following:

- Bumps `package.json` and the lockfile.
- Runs `just check` and `just package`, which stages the package in `dist/npm` and builds a throwaway app against it.
- Commits `release: <version>`, tags `v<version>`, and pushes both in one atomic push.

If a check fails, it puts `package.json` back and pushes nothing.

When the tag arrives, the workflow:

- Confirms that the tag matches `package.json`.
- Runs the checks, gallery builds, smoke tests and package check in the Nix shell.
- Publishes `dist/npm` with provenance. A version with a prerelease part, such as `0.2.1-next.0`, goes out under the `next` dist-tag rather than `latest`.
- Opens a GitHub release listing the commit subjects since the previous tag.

## What gets published

The root npm manifest is `private`, so `npm publish` from the repository root fails. [`scripts/package.mjs`](../scripts/package.mjs) builds the publishable package in `dist/npm`:

- `svelte-package` compiles `src/` to JavaScript with declarations, and leaves the components as `.svelte` files.
- The manifest maps the repository's source exports onto that output, with `types` and `svelte` conditions.

[`scripts/package-check.mjs`](../scripts/package-check.mjs) installs `dist/npm` into an app outside the repository and runs `svelte-check` and `vite build` there. Run `just package` to see what a release would ship.

## Before the first release

Do these once:

1. Push the repository to GitHub. The package's `repository`, `homepage` and `bugs` fields come from the repository the release workflow runs in.
2. Publish the first version by hand, because npm only lets you configure trusted publishing for a package that already exists:

   ```sh
   npm login
   GITHUB_REPOSITORY=OWNER/REPO just package
   npm publish ./dist/npm --access public
   ```

3. On npmjs.com, open the package's settings and add a trusted publisher:
   - **Publisher:** GitHub Actions.
   - **Repository:** the GitHub repository.
   - **Workflow:** `release.yml`.

   From then on, releases need no npm token, and each version carries a provenance statement.
4. Optionally, turn off token publishing for the package in the same settings, so trusted publishing is the only way in.

## Dependencies

Dependabot opens one grouped pull request a month for each of these: npm (the framework and the NativeScript host), GitHub Actions, the Nix flake inputs, and the Android host's Gradle plugins.

Svelte is pinned to one version because the custom renderer protocol and scene transitions depend on its internals. Merge a Svelte update only when CI passes, including `tests/transition/` and `tests/renderer/`.
