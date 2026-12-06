# Git worktrees

Run svelte-tv as linked worktrees of one bare repo. Each branch gets its own working directory, and the worktrees share one Git object store and repository config.

## Layout

```text
svelte-tv/
├── .bare/      # bare repo: objects, refs, and config
├── .git        # file pointing at .bare
├── main/       # linked worktree for the main branch
└── feature-a/  # linked worktree for another branch
```

- The parent's `.git` points at `.bare`, so `git worktree add` run from `svelte-tv/` puts new worktrees beside `main/`.
- Each worktree's own `.git` points at `.bare/worktrees/<name>`.

## Set up

The local repository already has `.bare/`, the parent's `.git` pointer, and the `main/` linked worktree. No published remote is configured. To reproduce the layout elsewhere, clone from an existing local checkout with a `main` branch; replace the example path with its absolute path.

```sh
mkdir svelte-tv && cd svelte-tv
git clone --bare /path/to/existing/svelte-tv/main .bare
printf 'gitdir: .bare\n' > .git
git worktree add main main
```

A bare clone copies committed history, not uncommitted worktree changes.

## Add and remove worktrees

From `svelte-tv/`:

```sh
git worktree add -b feature-a feature-a main
git worktree list
```

- `node_modules/` is per worktree. Enter the new worktree, run `nix develop`, then `just install`.
- If you use direnv, run `direnv allow` in each new worktree.
- Remove a worktree with `git worktree remove feature-a` after saving any changes. Delete its branch separately with `git branch -d feature-a` once merged.
