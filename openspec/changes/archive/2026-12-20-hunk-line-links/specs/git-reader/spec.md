## ADDED Requirements

### Requirement: Diff hunk headers link to the file lines

In commit, staged and unstaged diffs, each hunk header SHALL be a link that opens the file viewer in a new tab (`target="_blank"`, `rel="noopener noreferrer"`) on the Code tab with the hunk's line range selected. The header text SHALL be unchanged.

The link SHALL use the new path and the range `new_start` to `new_start + new_lines - 1`. A commit diff SHALL add `ref=<full-sha>`; staged and unstaged diffs SHALL add no `ref`. A one-line range SHALL be written `#L<n>`.

When `new_lines` is 0, a commit diff SHALL link the old path and old range at `ref=<full-sha>^`, and a staged or unstaged diff SHALL render the header as plain text. Hunks of image files SHALL render plain text.

#### Scenario: Commit diff hunk

- **WHEN** a hunk `@@ -3,4 +3,6 @@` of `main.go` in commit `<sha>` is rendered
- **THEN** its header links to `/view/main.go?view=code&ref=<sha>#L3-L8`

#### Scenario: Deleted file

- **WHEN** a commit deletes `old.go` and the hunk is `@@ -1,5 +0,0 @@`
- **THEN** its header links to `/view/old.go?view=code&ref=<sha>%5E#L1-L5`

#### Scenario: Unstaged hunk

- **WHEN** an unstaged hunk with `new_start` 10 and `new_lines` 3 is rendered
- **THEN** its header links to the file with `#L10-L12` and no `ref`
