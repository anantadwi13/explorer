## Why

From a diff, a user cannot jump to the changed lines in the full file.

## What Changes

- Each hunk header in a diff becomes a link that opens the file in a new tab with the hunk's lines selected.
- Commit diffs pin the link to the commit. Hunks with no lines on the new side open the parent commit.
- Staged and unstaged diffs open the current file.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `git-reader`: adds links on diff hunk headers.

## Impact

- `web/src/git/`: `DiffHunk`, `FileDiffCard`.
- `internal/server/ui/dist/` rebuilt. No server, API or dependency changes.
- Depends on `line-permalinks` for the `#L` selection.
