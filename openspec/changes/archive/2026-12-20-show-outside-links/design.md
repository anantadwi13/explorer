## Context

`resolver.Resolve` rejects a link only after `EvalSymlinks` succeeds; a dangling link fails earlier as `not_found`.

## Decisions

- **The entry carries only `name` and `type: "outside_link"`.** Size, time, MIME and dir-or-file would each describe something outside the root.
- **No target path.** It can contain user names and folder layout.
- **When resolution fails, the resolver walks the path link by link** to see whether a link leads out of the root. One place, so `/api/tree`, `/api/meta`, `/raw` and the git reader agree. It also covers paths below an outward link.
- **Entries sort with files.** Placing them among folders would reveal the target's type.
- **No new error kind.** `outside_root` already means this.

## Risks / Trade-offs

- Link names, previously hidden, become visible → accepted, the point of the change.
- Git diffs still show the stored target of links tracked in the repository, as git does → unchanged.
