## MODIFIED Requirements

### Requirement: Diff rendering rules

In commit detail and status views, rendered hunks SHALL follow these rules:

- Unified diff format only (no side-by-side).
- The hunk header (`@@ -O,L +N,L @@ <header>`) is displayed above each hunk's lines.
- Each line is rendered in a fixed-pitch font with a leading single-character marker indicating its type: a space for context, `+` for additions, `−` for deletions.
- Line backgrounds are themed via CSS custom properties: a light-green tint for additions, a light-red tint for deletions, default for context. The exact colours follow the active theme (light, dark, system) using the same custom-property pattern as the existing file viewer.
- Source lines SHALL be syntax-highlighted using the same shared `lowlight` instance the file viewer uses (`web/src/components/syntax/grammars.ts`), with the language detected from the file path via the same `extToLanguage` helper. Highlighting is performed *per line* (the SPA does not have the surrounding file context), which is a known approximation for multi-line constructs (e.g. long string literals) but matches how widely-used diff viewers behave. When the file path has no registered grammar (`extToLanguage` returns `null`), lines render as plain monospace text.
- The single-character `+`/`−`/space marker SHALL remain outside the highlighted span so its colour is driven by the diff palette, not the language grammar.
- The change-type marker column (`.diff-line-marker`) SHALL have a `1px solid var(--line)` right border separating it from the code text cell. The code text cell (`.diff-line-text`) SHALL have `0.5ch` of left padding so that code text does not abut the border. The marker column SHALL be `1.75ch` wide (the third track in `.diff-hunk-lines` `grid-template-columns`) and SHALL carry `padding-right: 0.25ch` so the `+`/`−` glyph has breathing room before the border. The marker column and both gutter columns SHALL use `var(--line-soft)` as their opaque base background so the gutter lane is visually distinct from the code content.
- In wrap-off mode, the sticky `left` offset for `.diff-gutter-new` SHALL be `var(--gutter-old-w, 3ch)`, with `.diff-gutter-old` at `0`, and for `.diff-line-marker` SHALL be `calc(var(--gutter-old-w, 3ch) + var(--gutter-new-w, 3ch))`. Painting each cell's background 3px leftwards prevents a subpixel transparent gap between adjacent sticky columns at certain device pixel ratios.
- Long lines wrap inside the hunk block by default (no horizontal scroll on the page).
- The commit detail and status views SHALL expose a wrap/no-wrap toggle button in their page header (same `WrapIcon` button used by the web-ui file viewer). The current wrap state SHALL be read from and written to the existing `localStorage["explorer.wrap"]` key via the existing `useWrap` hook — so toggling wrap inside the file viewer and inside the diff views shares one global preference (single key, no surprise). When wrap is OFF, the `filediff-body` container (which wraps all hunks for a single file) SHALL be the horizontal scroll container (`overflow-x: auto`); individual hunk bodies SHALL NOT have their own `overflow-x: auto`. When wrap is ON (the default), there is no horizontal scroll on the page.
- All hunks within a single `FileDiffCard` SHALL share a single horizontal scroll position. Scrolling one hunk to the right scrolls all other hunks in the same file to the same position. Hunks across different files scroll independently. Every hunk SHALL be as wide as the longest line in the file, so the gutters and marker stay pinned at every scroll position, the hunk header text SHALL stay in view, and no code SHALL show to the left of the gutters.
- `FileDiffCard` SHALL normalise gutter widths across all of its loaded hunks: it SHALL track the maximum old and new line numbers across all loaded hunks and derive `--gutter-old-w` / `--gutter-new-w` values sized to those maximums. All `DiffHunk` children SHALL use these normalised widths so that the code-text column starts at the same horizontal offset in every hunk. When additional hunks are loaded via "Load more", the normalised widths SHALL be recomputed and applied to all rendered hunks.
- **Mobile font-size**: at viewport widths ≤767px the entire `.diff-hunk-body` element (not its individual gutter children) SHALL carry `font-size: 0.75rem`. This ensures that the `ch` unit resolves from a single font-size context for both `grid-template-columns` on `.diff-hunk-lines` and `position: sticky; left:` on the gutter cells, preventing sticky mis-alignment on mobile.

#### Scenario: Line backgrounds by theme

- **WHEN** a hunk is rendered under `[data-theme="light"]`
- **THEN** additions render with the light-mode green tint and deletions with the light-mode red tint

- **WHEN** the user switches to `[data-theme="dark"]`
- **THEN** the same hunk re-renders with the dark-mode green and red tints via the CSS custom properties

#### Scenario: Syntax highlighting follows the file's grammar

- **WHEN** a hunk for `internal/server/api.go` is rendered
- **THEN** the lines are tokenised with the registered Go grammar
- **AND** keyword / string / comment tokens carry the same `hljs-*` class names used by the file viewer
- **AND** the `+`/`−` line marker is a sibling span outside the highlighted content, so it picks up the diff palette colour and not a grammar colour

#### Scenario: Unknown language falls back to plain monospace

- **WHEN** a hunk for `notes.foobar` is rendered (the extension has no grammar registered)
- **THEN** the lines render as plain monospace text with no `hljs-*` token spans

#### Scenario: Marker divider is visible between line numbers and code

- **WHEN** a diff hunk is rendered
- **THEN** a visible vertical line (`1px solid var(--line)`) is present on the right edge of the change-type marker column
- **AND** the gutter and marker columns have a `var(--line-soft)` background visually distinct from the code content
- **AND** the code text has `0.5ch` left padding so it does not abut the divider line
- **AND** no transparent gap appears between the old-line-number, new-line-number, and marker columns when the diff scrolls horizontally in wrap-off mode

#### Scenario: Long line wraps inside the hunk block

- **WHEN** a line in a hunk is wider than the viewport
- **AND** the wrap preference is ON (the default)
- **THEN** the line wraps inside the hunk block
- **AND** the page itself does not scroll horizontally

#### Scenario: Toggling wrap off enables shared horizontal scroll across hunks

- **WHEN** the user activates the wrap toggle in the commit detail or status page header
- **AND** wrap was previously ON
- **THEN** the wrap preference becomes OFF
- **AND** all rendered hunk bodies switch to `white-space: pre` with a single horizontal scrollbar at the bottom of the `filediff-body` container
- **AND** scrolling any hunk horizontally scrolls all other hunks for the same file to the same position
- **AND** the preference persists across page reloads via `localStorage["explorer.wrap"]`
- **AND** the file viewer (when next opened on a text file) reads the same preference, so the wrap state is shared across both surfaces

#### Scenario: Gutter widths are normalised across all loaded hunks

- **WHEN** a file's diff contains hunks spanning lines 1–50 and lines 980–1020 (requiring 2-digit and 4-digit line numbers respectively)
- **AND** both hunk batches have been loaded
- **THEN** all hunks use the same `--gutter-old-w` and `--gutter-new-w` widths (sized to 4 digits)
- **AND** the code-text column starts at the same horizontal offset in every hunk

#### Scenario: Mobile horizontal scroll shows no gap between gutter and marker

- **WHEN** the SPA is rendered at a viewport width ≤767px
- **AND** wrap is OFF
- **AND** the user scrolls the diff file body horizontally to the right
- **THEN** the old-line-number gutter, new-line-number gutter, and +/− marker remain flush with no transparent gap between them
- **AND** the right border of the marker column remains visible and aligned with the sticky gutters

#### Scenario: Wrap toggle does not render on web-ui routes

- **WHEN** the SPA is on a web-ui folder URL (`/` or `/view/<path>/`)
- **THEN** no diff wrap toggle is present in the toolbar
- **AND** the existing file-viewer wrap toggle (for `kind === 'text'` files) is unchanged

### Requirement: Blame view rendering

The Blame view rendered by the file viewer's Blame tab SHALL show every line of the file (working-tree or pinned-commit lines, depending on whether `ref` is set) paired with its blame attribution from `/api/git/blame`.

The view SHALL render the file content from `/raw/<path>` (or `/raw/<path>?ref=<sha>` when pinned), paired by line number with the chunks from the blame response.

Each blame chunk SHALL render as a visually distinct section:
- **Committed chunks** SHALL display metadata `<short_sha> · <subject> · <author_name> · <relative-time>`. The short_sha and subject SHALL be linked to `/git/commits/<sha>`. The author and relative time SHALL always appear below the short_sha and subject, at every viewport width.
- **Uncommitted chunks** (`uncommitted: true` in the response) SHALL display the label `Working tree · uncommitted` in place of commit metadata, with no author, no timestamp, and no link. The chunk body SHALL render with a distinct background using a themed CSS custom property. Uncommitted chunks SHALL NOT appear when the view is pinned (`ref` is set) — the working-tree concept is absent in pinned mode and the blame response never returns `uncommitted` chunks.

Within each chunk, lines SHALL render in order with a single-column line-number gutter. The gutter SHALL be 1-based and continuous across chunks. Per-line syntax highlighting SHALL use the shared `lowlight` instance with the language derived from the file path via `extToLanguage`.

The Blame view SHALL respect the `localStorage["explorer.wrap"]` preference via the existing `useWrap` hook.

When wrap is OFF, the `.blame-view` element SHALL be the single horizontal scroll container (`overflow-x: auto`) for all blame chunks. Individual `.blame-chunk-body` elements SHALL NOT have their own `overflow-x: auto`. All chunks in the same file SHALL share one horizontal scroll position: scrolling any chunk's code horizontally scrolls all other chunks to the same position.

On desktop (≥768px), when wrap is OFF:
- The chunk-metadata column SHALL remain `position: sticky; left: 0` within the `.blame-view` scroll context.
- The line-number gutter (`.blame-gutter`) SHALL be `position: sticky; left: var(--blame-meta-w)` within the `.blame-view` scroll context, so it clears the metadata column and stays visible when scrolling. `--blame-meta-w` is `240px` and also sets the width of the meta column track.

When wrap is OFF, every chunk SHALL be as wide as the longest line in the file, so that the metadata and gutter stay pinned at every scroll position. On narrow viewports the stacked metadata header SHALL stay in view while the code scrolls.

When the blame response has `dirty: true`, the Blame view SHALL render a `Modified locally` status pill above the chunk list. The `dirty: true` state can only occur in working-tree mode (no `ref`); pinned mode SHALL NOT render this pill.

The Blame view SHALL NOT render its own pinned-state pill. The per-file last-commit strip above the tablist is the sole pinned-state indicator (see "Per-file last-commit strip in the file viewer" pinned variant) and is visible on every tab including Blame — duplicating it inside the Blame view would be redundant. The `Refetching blame…` pill from the stale-while-revalidate cache is unaffected and renders in both modes.

The Blame view SHALL be responsive at the existing `768px` SPA layout breakpoint.

#### Scenario: Committed chunks render the commit metadata

- **WHEN** the Blame view renders a committed chunk attributed to commit `abc1234`
- **THEN** the chunk's metadata cell shows `abc1234 · <subject> · <author_name> · <relative-time>`
- **AND** the short_sha is linked to `/git/commits/abc1234`

#### Scenario: Uncommitted chunks render the Working tree label

- **WHEN** the Blame view renders an uncommitted chunk (`uncommitted: true`)
- **THEN** the metadata cell reads `Working tree · uncommitted`
- **AND** no author, timestamp, or link is shown

#### Scenario: Line numbers are continuous across chunks

- **WHEN** the Blame view renders chunks with start_line/line_count of (1,5), (6,3), (9,2)
- **THEN** the line-number gutter reads 1..10 across the three chunks with no gap or repetition

#### Scenario: Modified-locally banner (working-tree mode only)

- **WHEN** the Blame view renders a response with `dirty: true` and no `ref` is set
- **THEN** a `Modified locally` status pill appears above the chunk list

#### Scenario: Blame view renders no pinned-state pill of its own

- **WHEN** the user views `/view/foo.go?view=blame&ref=<full-sha>`
- **THEN** the Blame view's status-bar area does NOT render a `Viewing at <short-sha>` pill
- **AND** the per-file last-commit strip above the tablist already carries the `Viewing at <short-sha>` pinned-state indicator
- **AND** no `Modified locally` pill is shown regardless of working-tree state

#### Scenario: Wrap toggle is shared with the file viewer

- **WHEN** the user toggles wrap off in the file viewer's Code tab
- **AND** then switches to the Blame tab
- **THEN** the Blame tab also renders in wrap-off mode

#### Scenario: Shared horizontal scroll across blame chunks

- **WHEN** the user views the Blame tab with wrap off
- **AND** scrolls the blame view horizontally to the right
- **THEN** all blame chunks scroll to the same horizontal position simultaneously
- **AND** a single scrollbar at the bottom of the blame view controls the scroll position for all chunks

#### Scenario: Sticky-left on desktop pins both metadata and gutter

- **WHEN** the user views the Blame tab at viewport width ≥768px with wrap off
- **AND** scrolls the blame view horizontally to the right
- **THEN** the chunk-metadata column remains pinned to the left edge (sticky at `left: 0`)
- **AND** the line-number gutter remains pinned immediately to the right of the metadata column (sticky at `left: var(--blame-meta-w)`)
- **AND** only the code text scrolls horizontally

#### Scenario: Mobile layout stacks metadata above lines

- **WHEN** the user views the Blame tab at viewport width below 768px
- **THEN** each chunk renders its metadata as a header strip above its line range

#### Scenario: Untracked empty state

- **WHEN** the user activates the Blame tab on a file the blame endpoint reports as `not_found` because it is untracked
- **THEN** the view renders an empty state reading `This file is untracked. No blame available.`

#### Scenario: Timeout empty state

- **WHEN** the blame endpoint responds with `blame_timeout`
- **THEN** the Blame view renders an empty state distinct from the generic internal-error state

#### Scenario: Unknown language falls back to plain monospace

- **WHEN** the Blame view renders a file whose extension has no registered grammar
- **THEN** the code cell renders as plain monospace text with no `hljs-*` token spans
