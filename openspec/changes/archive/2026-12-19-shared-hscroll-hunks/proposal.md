## Why

In `wrap=off` mode, each diff hunk and blame chunk owns its own horizontal scroll container, making their positions independent. Users cannot align the same column across hunks in a file — scrolling hunk 2 to inspect a long line leaves hunk 1 stuck at position 0.

## What Changes

- **FileDiffCard**: `filediff-body` becomes the single `overflow-x: auto` scroll container for all `DiffHunk` children in wrap-off mode; per-hunk overflow is removed.
- **DiffHunk**: loses its own horizontal scroll container; exposes gutter width data upward so FileDiffCard can normalise widths across all loaded hunks.
- **BlameView**: `.blame-view` (or `.blame-chunks`) becomes the single `overflow-x: auto` scroll container for all `ChunkRow` children in wrap-off mode; per-chunk overflow is removed.
- Sticky gutters (diff: old/new/marker; blame: line-number gutter) are re-anchored to the new, larger scroll context with corrected `left` offsets.
- On blame desktop layout (≥768px), the meta column's sticky `left: 0` is unchanged; the line-number gutter's sticky offset is updated to follow the meta column width via a CSS variable.
- One scrollbar per file replaces one scrollbar per hunk/chunk.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `web-ui`: The horizontal-scroll behaviour of diff hunks and blame chunks is a specified SPA rendering behaviour — the requirement changes from per-hunk/chunk independent scroll to file-level shared scroll in wrap-off mode.

## Impact

- **SPA source**: `web/src/git/DiffHunk.tsx`, `DiffHunk.css`, `FileDiffCard.tsx`, `FileDiffCard.css`, `BlameView.tsx`, `BlameView.css`
- **No Go server changes** — purely a frontend layout concern.
- **No API type changes**.
- **No new npm dependencies**.
- Existing wrap-toggle behaviour (`localStorage["explorer.wrap"]`) and the shared `useWrap` hook are unchanged; only the scroll container placement changes.
