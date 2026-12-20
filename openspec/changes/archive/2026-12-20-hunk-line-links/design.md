## Context

`FileDiffCard` already builds `/view/…?ref=` links for file names. Each hunk carries `old_start`, `old_lines`, `new_start`, `new_lines`.

## Goals / Non-Goals

**Goals:** one click from a hunk to the same lines in the file.

**Non-Goals:** links on individual diff lines.

## Decisions

- **Range is the whole hunk, context lines included**, so it matches the header text.
- **New side by default.** When `new_lines` is 0, commit diffs use the old side at `<sha>^`; staged and unstaged diffs have no such file state to show, so the header stays plain text.
- **Always `view=code`**, because markdown defaults to the preview. Images get no link.
- **Encode each path segment**, so a `#` or `?` in a filename is not read as the hash or query.
- **New tab**, like the file name links.

## Risks / Trade-offs

- [A staged hunk's line numbers can be off when the file also has unstaged edits] → Accepted; there is no URL for the index.
