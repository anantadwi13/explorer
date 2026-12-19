## 1. DiffHunk — remove per-hunk scroll, accept normalised gutter widths

- [x] 1.1 Add optional `gutterStyle` prop to `DiffHunk` (type `CSSProperties | undefined`); when provided it overrides the locally-computed `gutterWidthStyle` result
- [x] 1.2 Remove `overflow-x: auto` from `.diff-hunk-body.wrap-off` in `DiffHunk.css`
- [x] 1.3 Keep `.diff-hunk-body.wrap-off .diff-hunk-lines` as `width: max-content; min-width: 100%` — this is now relative to the parent scroll container

## 2. FileDiffCard — become the scroll container, normalise gutter widths

- [x] 2.1 Add state to `FileDiffCard` tracking the maximum old and new line numbers seen across all loaded hunks; update this state whenever `hunks` changes
- [x] 2.2 Derive normalised `gutterStyle` from those max line numbers using the same `gutterWidthStyle` logic currently in `DiffHunk`; pass it as a prop to every `<DiffHunk>`
- [x] 2.3 In `FileDiffCard.css`, add `.filediff-body.wrap-off { overflow-x: auto; }` so the body div becomes the scroll container when wrap is off
- [x] 2.4 Verify sticky gutters (`diff-gutter-old`, `diff-gutter-new`, `diff-line-marker`) remain correctly pinned: their `position: sticky` now anchors to `.filediff-body` — check that no ancestor between `.filediff-body` and the gutter cells has `overflow: hidden` that would break sticky

## 3. BlameView — remove per-chunk scroll, make `.blame-view` the scroll container

- [x] 3.1 Remove `overflow-x: auto` from `.blame-view.wrap-off .blame-chunk-body` in `BlameView.css`
- [x] 3.2 Add `overflow-x: auto` to `.blame-view.wrap-off` in `BlameView.css`
- [x] 3.3 Keep `.blame-view.wrap-off .blame-chunk-lines` as `width: max-content; min-width: 100%`
- [x] 3.4 Update `.blame-view.wrap-off .blame-gutter` sticky `left` from `0` to `var(--blame-meta-w, 240px)` (desktop only, inside the `@media (min-width: 768px)` block) so the gutter clears the meta column in the new wider scroll context
- [x] 3.5 Verify `.blame-view.wrap-off .blame-chunk-meta` sticky `left: 0` (desktop) still works — it is already anchored to `.blame-view` via the existing rule
- [x] 3.6 Make `.blame-chunks` as wide as the longest line in wrap-off and share `--blame-meta-w` between column and gutter offset, so sticky elements stay pinned at any scroll position

## 4. Verification

- [x] 4.1 Run `cd web && npm run lint` — no new type or lint errors
- [x] 4.2 Build the full binary with `make build` and smoke-test in a browser: open a file with multiple diff hunks, toggle wrap off, scroll horizontally — all hunks move together; sticky gutters stay pinned
- [x] 4.3 Smoke-test blame: open the Blame tab, toggle wrap off, scroll horizontally — all chunks move together; on desktop the meta column and gutter stay pinned; on mobile (≤767px) no horizontal scroll regression
- [x] 4.4 Verify wrap-on mode is unaffected: hunks and blame chunks still wrap normally with no horizontal scrollbar
- [x] 4.5 Run `make test` — all Go tests pass (no server-side changes expected, but confirm)

- [x] Diff, wrap-off: size all hunks to the longest line, pin header text, drop the body's side padding
