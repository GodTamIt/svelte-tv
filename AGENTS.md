# svelte-tv

svelte-tv is a standalone Svelte 5 framework for television apps. It provides reusable scene, rendering, and focus primitives; the gallery is an example app, not part of the framework API.

## Read every `AGENTS.md` on your path

Before changing anything, read the `AGENTS.md` in each directory on the path to it. Put rules in the deepest directory they concern.

- **`AGENTS.md`** holds invariants and conventions that reach across files.
- **Code comments** explain why: the constraint, failure, or measurement behind the code.
- **Commit messages** hold history: what changed and why at the time.

### Writing a code comment

- Say **why**, never what: the constraint, the failure it prevents, the measurement behind a number. If the code already says it, write nothing.
- Be concrete and short: name the engine or device a workaround is for (`// webOS 3's Chrome 38 has no KeyboardEvent.key.`).
- Present tense, about the code as it is. No history ("used to", "switched from"), no names, no TODO prose.

## Layout

- [`src/AGENTS.md`](src/AGENTS.md) — scene, input and reactivity invariants. `package.json` declares the public entry points.
- [`hosts/AGENTS.md`](hosts/AGENTS.md) — platform boot, packaging and native host constraints.
- `examples/gallery/` — a shared app for exercising the framework across hosts.
- `tests/` — framework tests.
- `docs/` — contributor docs, linked from [`CONTRIBUTING.md`](CONTRIBUTING.md).
- `flake.nix`, `.envrc`, `justfile` — the development toolchain and common commands.

## Conventions

- Enter the Nix dev shell with `nix develop` or direnv. It provides Node.js 24 and `just` on Linux and macOS.
- Use `just` for common tasks: `just` lists the recipes; `just install` runs `npm ci` in the current worktree.
- Keep application-specific behavior in the gallery or in consuming apps, not in the framework.
- License project contributions under [BSD-2-Clause](LICENSE). Start new source files with `SPDX-License-Identifier: BSD-2-Clause` in the file type's comment syntax. Preserve upstream licenses and notices on adaptations.
- Match the surrounding code: double-quoted strings, two-space indents.
- No back-compat shims for hypothetical callers. Pre-1.0, breaking changes land cleanly.
- Test behavior that can break in a way that matters, and see a new test fail without the fix. Never test trivial or framework behavior.
- Keep commits small and focused. Use `area: imperative summary` and explain why in a body wrapped at 72 columns.
- Never commit `dist/`, `node_modules/`, host build output or `.env*`. Review your diff before committing.
- **Never credit yourself.** AI agents must not add `Co-Authored-By`, "Generated with", or any other AI attribution or self-reference to commits, pull requests, code, or docs.

## Quality gates

CI runs `just install`, `just check`, and `just build-all` on Linux and macOS. Linux also exercises the browser targets with `just smoke`.

- `just check` runs `npm run check`, which type-checks the project and runs the tests.
- `just build <target>` builds one gallery format. Use `just build-all` after changing the compiler, renderer, build flags or dependencies.
- `just test` runs `npm test` when only the tests are needed.
