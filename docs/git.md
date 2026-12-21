# Git browsing

When `explorer` is pointed at a directory whose top level contains a `.git` entry (either a directory or a worktree pointer file), it exposes a small read-only git surface alongside the file browser:

- **Branch picker** in the toolbar (desktop) or drawer header (mobile) — switch between branches and tags, jump to local changes.
- **Commits list** at `/git/commits` (or `/git/commits?ref=<branch-or-tag>`) — paginated by cursor, newest first.
- **Commit detail** at `/git/commits/<sha>` — header, parents, file list (paginated 50 at a time), per-file diffs lazily loaded in 3-hunk batches.
- **Working-tree status** at `/git/status` — staged / unstaged / untracked files; first three diffs auto-expand.
- **Per-file last-commit strip** above every file viewer when the served root is a repo — `short_sha · subject · author · time`, with a `Modified locally` pill when the file is dirty, an `Untracked` pill when it isn't tracked, and a `History` link to the path-filtered commits list.
- **Code | Blame tabs** on text files — switch the file view to `?view=blame` to see per-line authorship grouped into commit chunks. Locally-modified lines are marked as `Working tree · uncommitted` and styled distinctly so the dirty overlay is unambiguous.
- **Path-filtered commits** at `/git/commits?path=<file>` — sticky banner naming the filter with a `[× clear]` affordance; the same `Modified locally` / `Untracked` pill from the file viewer appears as a status row.

The capability is **strictly gated** on a `.git` entry at the served root itself — ancestor `.git` directories are not walked. When the gate is not satisfied, every `/api/git/*` endpoint returns `not_a_repo` and the SPA hides all git affordances, so users of non-repo directories see exactly no change.

The git surface is **read-only**: no `checkout`, `commit`, `stage`, `fetch`, `push`, or any other write operation exists. The implementation uses [go-git](https://github.com/go-git/go-git), so the binary still has no runtime dependency on the `git` CLI.
