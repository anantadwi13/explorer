## Context

`CodeBlock` and `BlameView` render their own line numbers. `?ref=` already pins the viewer to a commit. The header's "Copy link" copies `window.location.href`, so it carries a hash without changes.

## Goals / Non-Goals

**Goals:** GitHub-style line anchors and pinned permalinks.

**Non-Goals:** line numbers in the rendered markdown preview or in diffs; range selection by touch.

## Decisions

- **Hash `#L10` / `#L10-L20`.** Familiar from GitHub. Any other hash is ignored, so markdown in-page anchors keep working. A line hash with no `view=` opens the Code tab, since the preview has no lines.
- **Selecting replaces the history entry** and keeps path and query. Back does not step through selections.
- **Scroll on arrival only.** The view scrolls when opened on a selection that is off screen, not when the user clicks a number. Blame waits for its data, because chunk heights change when it lands.
- **Gutter links have `tabIndex={-1}`.** One tab stop per line would bury the rest of the page. They stay reachable by screen reader, and the hash can be typed.
- **Permalink target is HEAD**, or the commit that `?ref=` resolves to. The SHA is resolved when the selection appears, not on click, because browsers only allow a clipboard write during the click itself.
- **`ref` ending in `^`** (from a deleted-file hunk link) is resolved through the commit's parents, because the commits endpoint does not accept a caret.
- **Offer it only if the file exists at that commit** (`/api/meta?ref=`). This covers untracked, ignored and newly added files with one check.

## Risks / Trade-offs

- [With local changes the pinned lines may differ] → Warn in the copy message.
- [A line number is about 20px tall, under the 44px touch target] → The whole gutter cell is the link.
