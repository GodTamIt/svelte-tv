# Contributing

How changes land in Svelte TV. Read [`AGENTS.md`](AGENTS.md) for repository conventions and [Git worktrees](docs/GIT_WORKTREES.md) for the local checkout layout.

## Set up

From a worktree, enter the Nix dev shell on Linux or macOS. Enable flakes in Nix if they are not already enabled.

```sh
nix develop
just install
```

- If you use direnv with `use flake` support (for example, through nix-direnv), run `direnv allow` in each worktree instead of entering the shell by hand.
- `just install` runs `npm ci`. Run it in each worktree and again after `package-lock.json` changes.
- `just dev` runs `npm run dev` to serve the gallery in a browser.

## Workflow

- Keep commits small and focused. Title them `area: imperative summary` (`focus: keep focus on the active row`), and explain why in the body.
- Run `just install`, `just check` and `just build-all` before submitting a change. `just smoke` exercises the resulting gallery builds in Chromium.
- Use `just test` to run just the Vitest suite. `just check` already runs it after the Svelte type-check.
- Commit `package-lock.json` changes alongside changes to dependencies in `package.json`.
- [Releasing](docs/releasing.md) covers publishing a version to npm with `just release`.

## Licensing

Contributions are licensed under [Apache-2.0](LICENSE). Code and tests adapted from SolidTV retain their [Apache-2.0 terms](LICENSES/Apache-2.0.txt).

- Start new source files with `SPDX-License-Identifier: Apache-2.0`, using the file type's comment syntax. Keep the upstream license on adaptations.
- Preserve third-party copyright and license notices and update [`NOTICE`](NOTICE) where required.
