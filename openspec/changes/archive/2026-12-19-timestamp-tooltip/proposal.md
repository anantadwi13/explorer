## Why

The SPA shows times only in a coarse form (`3mo ago`, or a date without a time), so a user cannot tell exactly when something was modified or committed. The git views carry the raw timestamp in a native `title`, which does not work on touch screens and shows the server's or author's offset, not the reader's.

## What Changes

- Every displayed date or relative time gets a tooltip with the full RFC 3339 timestamp in the browser's local timezone, including the offset.
- The tooltip opens on mouse hover, keyboard focus, and touch tap, except in folder listing rows, where it is hover only.
- Covered places: commits list, commit detail, blame chunk metadata, per-file last-commit strip, folder listing modified column, file viewer header.
- A tap or click anywhere on a folder listing row, including the date, still opens the entry.
- The native `title` attributes on the four git timestamps are replaced.
- Visible labels do not change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `web-ui`: adds a requirement for the timestamp tooltip on every surface that shows a date, including the git surfaces.

## Impact

- `web/src/`: a new shared timestamp component and formatter, used by `CommitsListPage`, `CommitDetailPage`, `BlameView`, `FileLastCommitStrip`, `FolderListing`, `FileViewer`.
- `internal/server/ui/dist/` rebuilt. Demo GIFs unchanged: the visible labels stay the same.
- No server, API, or dependency changes.
