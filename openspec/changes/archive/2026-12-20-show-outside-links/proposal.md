## Why

Symlinks that leave the served root are dropped from listings, so a file that exists on disk silently disappears from the browser. It is also inconsistent: an outward link to an existing target answers `outside_root`, a dangling one answers `not_found`, which reveals whether a path outside the root exists.

## What Changes

- `/api/tree` lists such links with type `outside_link` and no other details.
- The folder view and sidebar show them as links pointing outside; opening one says it cannot be opened and why.
- The target path is never sent to the client.
- Followed symlinks are marked `symlink: true` and share the link icon.
- Outward links answer `outside_root` whether or not the target exists.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `http-api`: listing includes outward links instead of omitting them.
- `path-resolver`: outward links fail the same way whether or not the target exists.
- `web-ui`: how these links appear and what opening one shows.

## Impact

`internal/server/resolver`, `internal/server/api.go`, the folder listing, sidebar and viewer error states, and the embedded SPA.
