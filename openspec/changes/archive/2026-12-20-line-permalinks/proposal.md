## Why

Users cannot point someone at a specific line. There is no line anchor in the URL, and no way to make a link that keeps showing the same code after the file changes.

## What Changes

- Line numbers in the Code and Blame views are links. Selecting one puts `#L10` in the URL; shift-clicking a second gives `#L10-L20`.
- Opening such a URL scrolls to the lines and highlights them.
- When lines are selected in a git repository, the file header offers "Copy permalink", a link pinned to a full commit SHA.
- If the file has local changes, the copy message warns that the lines may differ.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `web-ui`: adds line selection and permalinks; line numbers are no longer hidden from assistive technology in the file viewer.

## Impact

- `web/src/`: `CodeBlock`, `BlameView`, `FileViewer`, a new line-selection hook.
- `internal/server/ui/dist/` rebuilt. No server, API or dependency changes.
- Demo GIFs unchanged: nothing looks different until a line is selected.
