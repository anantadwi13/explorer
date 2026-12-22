# Capability: Web UI

## Purpose

Everything the React + Vite SPA does — URL routing (`/` and `/view/*` for folder vs file views), responsive layout (split tree+viewer at ≥800px, single-pane below), theme handling, design tokens, keyboard shortcuts, and the file-rendering pipelines for markdown, text (with syntax highlighting), images, and non-previewable fallbacks. The SPA is served as an embedded `embed.FS` bundle by the binary defined in `cli`, fetches data from `http-api`, and follows the URL conventions documented here. The `git-reader` capability layers additional `/git/*` surfaces on top of the same shell.
## Requirements
### Requirement: SPA folder URL renders folder listing

A request to `GET /` or `GET /view/<path>/` (folder URL) SHALL serve the SPA shell. The SPA SHALL fetch `/api/tree?path=<path>` for that folder and render a folder listing view. The view SHALL show breadcrumbs (within the main toolbar) whose segments link to ancestor folder URLs, the directory's direct children sorted folders-first then case-insensitive alphabetical by default, and an indication of empty folders.

The folder listing view SHALL provide:

- A **search input** in the main toolbar that filters the displayed entries by case-insensitive substring match on the entry name. Filtering SHALL be performed client-side over the entries returned by `/api/tree` for the current folder; it SHALL NOT trigger additional API calls and SHALL NOT recurse into subfolders.
- A **list / grid view toggle** in the main toolbar. List view SHALL render entries as rows with name, modified, and size columns. Grid view SHALL render entries as tiles; image entries SHALL display an inline thumbnail sourced from `/raw/<path>` and other entries SHALL display a kind-appropriate icon. The chosen view SHALL persist in `localStorage` under `explorer.view` and SHALL be restored on subsequent loads.
- **Sortable column headers** in list view for name, modified, and size. Activating a header SHALL sort entries by that column ascending; activating the already-active header SHALL toggle the direction. Folders SHALL remain grouped above files in every sort order. The sort selection SHALL be session-only and reset to name-ascending when the path changes.
- An **empty state** visible when the folder has no children, or when the search filter eliminates every entry. The empty state SHALL include a recognisable indicator, a title, and (when filtered) a hint referencing the active query.

#### Scenario: Open root folder URL

- **WHEN** the browser navigates to `/`
- **THEN** the SPA renders a folder listing view of the served root
- **AND** breadcrumbs in the toolbar show the served-root identifier as the only segment

#### Scenario: Open nested folder URL

- **WHEN** the browser navigates to `/view/docs/architecture/`
- **AND** that folder exists under the served root
- **THEN** the SPA renders the listing of `docs/architecture/`
- **AND** breadcrumbs are clickable: `<root>` / `docs` / `architecture`

#### Scenario: Empty folder

- **WHEN** the SPA navigates to a folder URL whose folder has no children
- **THEN** the listing view shows an empty-state indicator instead of an entry list

#### Scenario: Filter with search

- **WHEN** the user types `read` in the toolbar search input on a folder containing `README.md` and `index.html`
- **THEN** only `README.md` is shown
- **AND** no additional `/api/tree` request is issued

#### Scenario: Search with no matches

- **WHEN** the user types a query that matches no entry in the current folder
- **THEN** the empty state appears with a hint referencing the query

#### Scenario: Clear search

- **WHEN** the user clears the search input
- **THEN** the full folder listing is shown again

#### Scenario: Switch to grid view

- **WHEN** the user activates the grid option in the view toggle
- **THEN** the listing renders as tiles
- **AND** image entries display inline thumbnails sourced from `/raw/<path>`
- **AND** subsequent loads of the SPA continue in grid view until the user changes it

#### Scenario: Sort by size descending

- **WHEN** the user clicks the size column header twice
- **THEN** the rows are sorted by size descending
- **AND** folder entries remain above file entries

#### Scenario: Sort resets on navigation

- **WHEN** the user has sorted by size descending in folder A
- **AND** navigates into folder B
- **THEN** folder B renders with the default name-ascending sort

### Requirement: SPA file URL renders file viewer

A request to `GET /view/<path>` (file URL, no trailing slash) SHALL serve the SPA shell. The SPA SHALL determine via the API whether the path is a file and, if so, render the file viewer for the appropriate renderer.

The file viewer SHALL display a header containing:

- A back affordance that navigates to the file's parent folder.
- A kind-appropriate icon and the file name.
- A meta line showing the file's mime type, size, and modification time.
- A copy-link affordance that writes the current page URL to the clipboard and surfaces a transient confirmation toast.
- A download affordance that links to the file's `/raw/<path>` URL (or `/raw/<path>?ref=<sha>` when pinned) with a `download` attribute.

The file viewer header SHALL NOT show the pinned-commit short SHA — the indicator lives on the per-file last-commit strip below the header instead (see the `git-reader` capability's "Per-file last-commit strip in the file viewer" requirement for the pinned-variant placement). Keeping the head free of the indicator preserves the head as a stable place for the filename, meta line, and viewer-level actions.

No explicit "Back to working tree" UI affordance is provided. Users escape pinned mode by removing `?ref=` from the URL (address bar, browser back, or by following a link that doesn't carry `ref=`). The strip's pinned pill is purely informational.

When the file viewer's URL includes a `ref=<sha>` query parameter that does not resolve to a commit, the file viewer SHALL render the typed `unknown_ref` error state in the content area. The strip's pinned-state indicator SHALL still render with the user's typed `ref=` value as the displayed short-sha so the user can see what they asked for.

Breadcrumbs in the main toolbar SHALL show ancestor folders ending with a non-clickable segment for the file name. Breadcrumbs SHALL NOT show the pinned commit's SHA — the SHA appears only on the file-last-commit strip's pinned-state indicator.

#### Scenario: Open a file URL

- **WHEN** the browser navigates to `/view/docs/api.md`
- **AND** the file exists under the served root
- **THEN** the SPA renders the file viewer
- **AND** the viewer header shows the file's name with a kind icon, mime, size, and mtime
- **AND** no pinned-state indicator is rendered (because `ref=` is absent)

#### Scenario: File URL points to a folder

- **WHEN** the browser navigates to `/view/docs` (no trailing slash) but `docs` is a folder
- **THEN** the SPA renders the folder listing view (equivalent to navigating to `/view/docs/`)

#### Scenario: Copy link

- **WHEN** the user activates the copy-link affordance in the file viewer header
- **THEN** the SPA writes the current page URL (including any `view=` and `ref=` parameters) to the clipboard
- **AND** a transient toast confirming the copy appears and dismisses automatically

#### Scenario: Download (working tree)

- **WHEN** the user activates the download affordance with no `ref=` parameter present
- **THEN** the browser saves the file via the `/raw/<path>` URL

#### Scenario: Download (pinned)

- **WHEN** the user activates the download affordance with `ref=<full-sha>` present
- **THEN** the browser saves the file via the `/raw/<path>?ref=<full-sha>` URL
- **AND** the saved bytes are the commit-pinned bytes, not the working tree

#### Scenario: Back navigates to parent folder

- **WHEN** the user activates the back affordance in the file viewer header
- **THEN** the SPA navigates to the file's parent folder URL (drops `?view=` and `?ref=` as parent folders carry no such state)

#### Scenario: File head stays clean in pinned mode

- **WHEN** the browser navigates to `/view/docs/api.md?view=preview&ref=abc1234567890abcdef1234567890abcdef12345`
- **THEN** the file head shows the filename, meta line, and viewer-level actions exactly as in working-tree mode
- **AND** no `Viewing at <short-sha>` pill is rendered in the file head
- **AND** no "Back to working tree" button is rendered in the file head
- **AND** the pinned-state indicator + escape affordance instead appear on the per-file last-commit strip below the head

### Requirement: Markdown rendering

When the file viewer's content is a markdown file (`.md` or `.markdown`), the SPA SHALL render it as GitHub-Flavoured Markdown with HTML output sanitized to remove scripts and unsafe handlers. Relative image references and relative link references SHALL resolve to other files in the served root. The rendered markdown body SHALL apply a constrained reading width and the design's type scale, blockquote, and code-block styling.

Fenced code blocks whose info-string names a registered language (the same set enumerated in the "Text-like file rendering" requirement, plus all standard highlight.js aliases such as `golang`/`go`, `js`/`javascript`, `ts`/`typescript`, `sh`/`bash`, `cs`/`csharp`) SHALL render with syntax-aware token colouring driven by the same theme-aware CSS custom properties. Fenced code blocks without an info-string, or whose info-string names an unregistered language, SHALL render as plain monospace without token colouring (no automatic content-based language detection). Inline `<code>` spans SHALL render as plain monospace.

Sanitisation SHALL allow CSS class names emitted by the highlighter (those matching `^hljs(-[a-z_]+)*$`) on `<code>` and `<span>` elements while continuing to strip arbitrary class names, scripts, and unsafe handlers.

#### Scenario: GFM features render

- **WHEN** the markdown contains GFM tables, task lists, fenced code blocks, or autolinks
- **THEN** they render correctly in the viewer

#### Scenario: Embedded script is sanitized

- **WHEN** the markdown source contains a `<script>` tag
- **THEN** the rendered output does not execute or include the script

#### Scenario: Relative image reference

- **WHEN** the markdown at `/view/docs/architecture.md` contains `![](./diagram.png)`
- **THEN** the rendered HTML contains `<img src="/raw/docs/diagram.png">` (or equivalent root-relative URL)

#### Scenario: Relative markdown link

- **WHEN** the markdown at `/view/docs/index.md` contains `[next](./api.md)`
- **THEN** the rendered HTML contains `<a href="/view/docs/api.md">next</a>`

#### Scenario: Absolute URL passes through

- **WHEN** the markdown contains `[ext](https://example.com)`
- **THEN** the rendered HTML keeps the absolute URL unchanged

#### Scenario: Constrained reading width

- **WHEN** the SPA renders a markdown file in a wide viewport
- **THEN** the body of the markdown is constrained to a comfortable reading width centred in the content region

#### Scenario: Fenced code block with registered language

- **WHEN** the markdown contains a fenced block written as ` ```go ` followed by Go source and ` ``` `
- **THEN** the rendered HTML contains a `<code>` whose children are tokenised spans with class names beginning with `hljs-` (e.g. `hljs-keyword`, `hljs-string`, `hljs-comment`)
- **AND** those spans render with the same theme-aware colours as a standalone Go file in the file viewer

#### Scenario: Fenced code block without info-string

- **WHEN** the markdown contains a fenced block opened with ` ``` ` (no language)
- **THEN** the rendered HTML contains a `<code>` element with the block's text as a plain text node
- **AND** no `hljs-` token spans are added (no auto-detected colouring)

#### Scenario: Fenced code block with unregistered language

- **WHEN** the markdown contains a fenced block opened with ` ```esoteric ` for a language the SPA does not register
- **THEN** the rendered HTML renders the block as plain monospace
- **AND** no `hljs-` token spans are added

#### Scenario: Inline code stays plain

- **WHEN** the markdown contains an inline `` `snippet` ``
- **THEN** the rendered HTML contains a `<code>` whose only child is the literal text
- **AND** no `hljs-` token spans are added

#### Scenario: Sanitisation preserves highlighter classes

- **WHEN** the markdown renderer processes a fenced code block with a registered language
- **THEN** the sanitiser preserves `class` attributes on `<code>` and `<span>` whose values match `^hljs(-[a-z_]+)*$`
- **AND** the sanitiser still strips arbitrary class names, inline event handlers, and `<script>` content from the same document

### Requirement: Text-like file rendering

When the file viewer's content is a text-like file (mime starts with `text/`, or a known code/data extension), the SPA SHALL render it inside a monospace, pre-formatted block. Long lines SHALL wrap so a phone does not need horizontal scroll.

When the file's extension maps to a registered programming-language grammar, the SPA SHALL render the content with syntax-aware token colouring, applying coloured spans to keywords, strings, comments, numbers, types/built-ins, and similar lexical categories. The registered set SHALL cover, at minimum, the following languages:

- **Programming**: Go (`.go`), TypeScript (`.ts`, `.tsx`), JavaScript (`.js`, `.jsx`), Python (`.py`), Ruby (`.rb`), Rust (`.rs`), Bash (`.sh`), C (`.c`, `.h`), C++ (`.cpp`), Java (`.java`), C# (`.cs`), Kotlin (`.kt`, `.kts`), Swift (`.swift`), Scala (`.scala`, `.sc`), Groovy (`.groovy`, `.gradle`), Objective-C (`.m`, `.mm`), F# (`.fs`, `.fsi`, `.fsx`), PHP (`.php`, `.phtml`), Dart (`.dart`), Lua (`.lua`), Perl (`.pl`, `.pm`), PowerShell (`.ps1`, `.psm1`), R (`.r`, `.R`), Haskell (`.hs`, `.lhs`), Elixir (`.ex`, `.exs`), Erlang (`.erl`, `.hrl`), Clojure (`.clj`, `.cljs`, `.cljc`, `.edn`), Julia (`.jl`), Zig (`.zig`).
- **Markup / styling**: HTML (`.html`, `.htm`), XML (`.xml`), CSS (`.css`), SCSS (`.scss`), Markdown (`.md`, `.markdown`).
- **Data / config / query**: YAML (`.yaml`, `.yml`), JSON (`.json`), TOML (`.toml`), SQL (`.sql`), GraphQL (`.graphql`, `.gql`), Protobuf (`.proto`).

The colour palette SHALL be supplied via CSS custom properties keyed on `[data-theme="..."]` so the highlighting follows the active light, dark, or system theme without a flash on load.

When the file's extension does not map to a registered grammar (e.g. `.txt`, `.csv`), the SPA SHALL render the content as plain monospace text without token colouring.

The rendered block SHALL preserve whitespace and SHALL wrap long lines without producing a horizontal scrollbar at any viewport width supported by the SPA.

#### Scenario: Plain text file

- **WHEN** the SPA renders `notes.txt`
- **THEN** the content is shown in a monospace block
- **AND** whitespace is preserved
- **AND** no syntax colours are applied

#### Scenario: Code file with registered grammar

- **WHEN** the SPA renders `src/main.go`
- **THEN** the content is shown in a monospace block
- **AND** Go keywords (e.g. `func`, `return`, `package`), string literals, and comments render with distinct token colours
- **AND** the colours come from theme-aware CSS custom properties (light theme on `[data-theme="light"]`, dark theme on `[data-theme="dark"]`)

#### Scenario: Code file in TypeScript

- **WHEN** the SPA renders `web/src/App.tsx`
- **THEN** the content is shown in a monospace block with TypeScript token colouring
- **AND** JSX tags, attributes, and embedded expressions are visually distinguishable from surrounding code

#### Scenario: Code file in a JVM language

- **WHEN** the SPA renders `MainActivity.kt` (or `App.scala`, `Service.java`, `build.gradle`)
- **THEN** the content is shown in a monospace block with the corresponding language's token colouring
- **AND** keywords, types, and string literals are visually distinguishable from comments

#### Scenario: Code file in a scripting language

- **WHEN** the SPA renders `script.lua` (or `app.rb`, `setup.pl`, `deploy.ps1`)
- **THEN** the content is shown in a monospace block with the corresponding language's token colouring

#### Scenario: JSON file

- **WHEN** the SPA renders `package.json`
- **THEN** the content is shown in a monospace block with JSON token colouring
- **AND** object keys, string literals, numbers, and booleans render as visually distinct tokens

#### Scenario: TOML file

- **WHEN** the SPA renders `Cargo.toml` (or `pyproject.toml`)
- **THEN** the content is shown in a monospace block with token colouring
- **AND** `[section]` headers, `key = value` pairs, string literals, and comments render as visually distinct tokens
- **AND** any TOML constructs not represented by the underlying grammar (e.g. inline tables) still render legibly, falling back to default text colour

#### Scenario: Text-like file with no registered grammar

- **WHEN** the SPA renders `data.csv` (or any `.txt` file)
- **THEN** the content is shown in a plain monospace block
- **AND** no token colours are applied
- **AND** the block wraps long lines exactly as a `.txt` file would

#### Scenario: Long lines on narrow viewport

- **WHEN** the file contains lines wider than the viewport
- **THEN** lines wrap inside the block rather than producing a horizontal scrollbar
- **AND** wrapping behaviour is identical regardless of whether the file is highlighted or rendered plain

#### Scenario: Theme switch updates token colours

- **WHEN** a code file is being viewed under `[data-theme="light"]`
- **AND** the user switches the theme to dark via the settings menu
- **THEN** the token colours update to the dark palette without re-fetching the file or re-mounting the viewer

### Requirement: Image rendering

When the file viewer's content is an image (`image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/svg+xml`), the SPA SHALL render an inline `<img>` whose source is `/raw/<path>` for that file.

#### Scenario: Open a PNG file

- **WHEN** the SPA renders `images/logo.png`
- **THEN** the viewer contains `<img src="/raw/images/logo.png">`
- **AND** the image loads from the `/raw/` endpoint

#### Scenario: SVG image

- **WHEN** the SPA renders an `.svg` file
- **THEN** the viewer renders it via an `<img>` element pointing at `/raw/<path>` (not by inlining the SVG markup)

### Requirement: Non-previewable file fallback

When the file viewer's file is not in a previewable category (e.g. archives, executables, video, audio, Office documents, or any binary mime), the SPA SHALL render a "Not previewable" placeholder containing the filename, size, and a Download button. The Download button SHALL be `<a href="/raw/<path>" download="<filename>">` so the browser saves the bytes from `/raw/`.

#### Scenario: ZIP archive

- **WHEN** the SPA navigates to `/view/release.zip`
- **THEN** the viewer shows a "Not previewable" placeholder with the file name and size
- **AND** the placeholder includes a Download button linking to `/raw/release.zip` with a `download="release.zip"` attribute

#### Scenario: PDF is previewed instead

- **WHEN** the SPA navigates to `/view/spec.pdf`
- **THEN** the viewer shows the PDF preview, not the "Not previewable" placeholder

### Requirement: Inline render size cap falls through to non-previewable

When a markdown or text-like file exceeds the inline render size cap (5 MiB), the SPA SHALL render the same "Not previewable" placeholder + Download button as for non-previewable files, with a message indicating the file is too large to preview inline. The cap is enforced client-side: the SPA reads `meta.size` from the `/api/meta` response (or `entry.size` from `/api/tree` when navigating from a listing) and SHALL skip the `/raw/<path>` content fetch when the size exceeds 5 MiB.

When the SPA fetches `/raw/<path>` for a markdown or text-like file and the bytes are not valid UTF-8, the SPA SHALL render the same "Not previewable" placeholder with a message indicating the file is binary or not valid text. UTF-8 validation is performed client-side using `TextDecoder('utf-8', {fatal: true})`.

#### Scenario: Oversized markdown

- **WHEN** the SPA navigates to `/view/huge-notes.md`
- **AND** the file size (per `/api/meta` or `/api/tree`) is greater than 5 MiB
- **THEN** the SPA does NOT issue a `/raw/huge-notes.md` request
- **AND** the viewer shows the "Not previewable" placeholder
- **AND** the message indicates the cause is the file size cap
- **AND** the Download button links to `/raw/huge-notes.md`

#### Scenario: Non-UTF-8 file with text-like MIME

- **WHEN** the SPA navigates to `/view/corrupt.txt`
- **AND** the file's MIME classifies as `text` but the bytes are not valid UTF-8
- **THEN** the SPA fetches `/raw/corrupt.txt` and attempts UTF-8 decoding
- **AND** the decoder throws (fatal mode)
- **AND** the viewer shows the "Not previewable" placeholder
- **AND** the message indicates the file is binary or not valid text
- **AND** the Download button links to `/raw/corrupt.txt`

### Requirement: SPA layout adapts to viewport

The SPA SHALL render a single-view layout below 800 CSS pixels of viewport width and a split tree-and-viewer layout at and above 800 CSS pixels. The application root SHALL occupy the full viewport (`100vh`) and SHALL NOT page-scroll; scrolling SHALL occur inside the sidebar tree and the main content region independently. Touch targets SHALL be at least 44×44 CSS pixels. The SPA SHALL NOT rely on hover-only affordances for any interaction reachable on mobile.

At and above 800 px, the SPA SHALL render a two-column layout, or a single main-pane column while the user has hidden the sidebar:

- A **sidebar** containing the brand identifier and the lazy folder tree.
- A **main pane** containing a two-row toolbar above the content region (folder listing or file viewer):
  - A **controls row** that contains the sidebar toggle at its leading edge and, right-aligned and in order: the branch picker, the changes badge, the search input, and the settings menu.
  - A **path row** beneath the controls row that contains the breadcrumb path and no other controls.

Below 800 px, the SPA SHALL render a single-column layout with a top bar containing, in order: the drawer menu affordance, the brand identifier, and the settings menu. The top bar SHALL NOT expose a standalone theme toggle; theme selection is reachable through the settings menu. The sidebar SHALL be hidden by default and SHALL open as an overlay drawer with a scrim when the user activates the top-bar menu affordance; activating the scrim or the drawer's close affordance SHALL close it. The mobile drawer header SHALL continue to host the branch picker and the changes badge (these do not appear in the mobile top bar or the mobile toolbar).

Below 800 px, the main pane SHALL render a single toolbar row containing the breadcrumb path; the controls-row members are placed elsewhere (settings menu in the top bar; branch picker and changes badge in the drawer header). The folder listing's modified column SHALL be hidden, the search input SHALL occupy the full toolbar width on its own row directly above the breadcrumbs (immediately below the top bar), and the file detail header's secondary actions (copy-link, download) SHALL collapse to icon-only buttons.

#### Scenario: Desktop split layout

- **WHEN** the viewport width is at or above 800 px
- **AND** the user has not hidden the sidebar
- **THEN** the SPA shows the sidebar on the left and the listing or viewer on the right at the same time

#### Scenario: Desktop toolbar splits into controls and path rows

- **WHEN** the viewport width is at or above 800 px
- **THEN** the main pane shows a controls row at the top of the toolbar with the sidebar toggle at its leading edge and the branch picker, the changes badge, the search input, and the settings menu right-aligned
- **AND** the controls row sits above a path row that contains the breadcrumb path alone

#### Scenario: Mobile top bar exposes settings in the top-right slot

- **WHEN** the viewport width is below 800 px
- **THEN** the top bar shows the drawer menu affordance at the leading edge, the brand identifier centered, and the settings menu at the trailing edge
- **AND** the top bar does not render a standalone theme toggle button

#### Scenario: Mobile listing view

- **WHEN** the viewport width is below 800 px
- **AND** the SPA is at a folder URL
- **THEN** the SPA shows the folder listing as the primary view
- **AND** the sidebar is not displayed

#### Scenario: Mobile viewer view

- **WHEN** the viewport width is below 800 px
- **AND** the SPA is at a file URL
- **THEN** the SPA shows the file viewer as the primary view

#### Scenario: Mobile drawer open

- **WHEN** the viewport width is below 800 px
- **AND** the user activates the top-bar menu affordance
- **THEN** the sidebar slides in as an overlay
- **AND** a scrim covers the rest of the viewport
- **AND** the drawer header shows the branch picker and the changes badge

#### Scenario: Mobile drawer dismiss

- **WHEN** the sidebar is open as an overlay
- **AND** the user activates the scrim or the drawer's close affordance
- **THEN** the sidebar closes

#### Scenario: Locked viewport on long content

- **WHEN** the user opens a long markdown file at a viewport size at or above 800 px
- **THEN** the toolbar remains pinned at the top of the main pane
- **AND** scrolling occurs inside the content region rather than the page

### Requirement: Settings popover hosts all global preferences

The SPA SHALL expose a single Settings popover as the only entry point to user-adjustable global preferences. The popover SHALL be opened by activating the settings menu affordance (located in the desktop toolbar controls row and in the mobile top bar's trailing slot). The popover SHALL contain three sections, in this order: **Theme** (light / dark / system), **Density** (compact / regular / comfy), and **View** (list / grid). All three sections SHALL be visible whenever the popover is open, regardless of the current route, because each row controls a global preference that persists across navigations.

Selecting an option in any section SHALL immediately apply the selection and persist it under the existing storage keys (`explorer.theme`, `explorer.density`, `explorer.view`). The popover SHALL close on `Escape` and on a click or tap outside the popover.

The SPA SHALL NOT render any of these three preference controls as standalone toolbar or top-bar affordances; the popover is the single home for them.

#### Scenario: Popover lists Theme, Density, and View

- **WHEN** the user activates the settings menu affordance
- **THEN** the popover opens
- **AND** the popover contains three sections labelled "Theme", "Density", and "View" in that order

#### Scenario: View row visible on a file route

- **WHEN** the SPA is at a file URL (e.g. `/view/docs/api.md`)
- **AND** the user opens the settings popover
- **THEN** the View section is visible and interactive
- **AND** selecting "Grid" persists the choice so the next folder listing renders as a grid

#### Scenario: View row visible on a git route

- **WHEN** the SPA is at a git route (`/git` or `/git/*`)
- **AND** the user opens the settings popover
- **THEN** the View section is visible and interactive

#### Scenario: Selecting a theme persists across reloads

- **WHEN** the user opens the settings popover and selects "Dark" under Theme
- **THEN** the SPA applies the dark theme immediately
- **AND** subsequent reloads render in the dark theme until the user changes it

#### Scenario: No standalone view toggle in the toolbar

- **WHEN** the viewport width is at or above 800 px
- **AND** the SPA is at a folder URL
- **THEN** the desktop toolbar does NOT render a standalone view toggle outside the settings popover

#### Scenario: No standalone theme toggle in the mobile top bar

- **WHEN** the viewport width is below 800 px
- **THEN** the mobile top bar does NOT render a standalone theme toggle button

### Requirement: Settings popover does not overflow the viewport

The Settings popover SHALL be positioned so that its rendered box is fully contained within the viewport horizontally at every supported viewport width. The popover's right edge SHALL be anchored to (or inside) the right edge of its trigger button. The popover SHALL declare a `max-width` no greater than the viewport width minus a small gutter on each side, and SHALL declare a `min-width` that does not exceed that `max-width` on tiny viewports. The popover SHALL remain at least partially scrollable or shrinkable if its natural content would otherwise force it past the left edge of the viewport.

#### Scenario: Popover stays inside the viewport on a narrow phone

- **WHEN** the viewport width is 320 CSS pixels
- **AND** the user activates the settings menu affordance from the mobile top bar
- **THEN** the popover renders with its left edge at or inside the left edge of the viewport
- **AND** the popover renders with its right edge at or inside the right edge of the viewport

#### Scenario: Popover does not extend past the left edge on small screens

- **WHEN** the viewport width is below 800 px
- **AND** the user opens the settings popover
- **THEN** the entire popover, including all three preference sections, is reachable by tapping inside the visible viewport
- **AND** no part of the popover is clipped or rendered outside the visible viewport on the left side

### Requirement: Desktop tree behaves GitHub-style

In the desktop tree sidebar, each folder row SHALL expose two distinct affordances: a chevron icon that toggles the expand/collapse state of the folder inline without navigating, and a folder name that, when clicked, navigates to that folder's listing URL.

#### Scenario: Click chevron expands inline

- **WHEN** the user clicks the chevron next to a folder name in the tree
- **THEN** the folder's children expand inline below it
- **AND** the URL does not change

#### Scenario: Click name navigates

- **WHEN** the user clicks the folder name in the tree
- **THEN** the URL changes to that folder's listing URL
- **AND** the right-hand viewer renders the folder listing

### Requirement: Tree highlights the active path

In the desktop tree sidebar, when the SPA is at a file or folder URL `/view/<path>`, the tree SHALL reveal the active entry by auto-expanding every ancestor folder of `<path>` and highlighting the active entry itself. The active entry is the leaf at the end of `<path>` when `<path>` is a file, or the folder entry itself when `<path>` is a folder (trailing-slash form).

The auto-expansion SHALL cause the tree to render and load each ancestor level of the active path's folder chain so that the active entry's row is actually present in the tree; ancestor folders that are not yet loaded SHALL be fetched on demand (one folder level per request, as today). The active entry's row SHALL use the tree's active-entry visual treatment (the existing `is-active` styles).

After the active entry's row is rendered, the tree SHALL scroll the active entry into view within the sidebar tree container, so that a deep link brings the active entry to or near the top of the visible panel rather than leaving it off-screen.

Auto-expansion SHALL be reactive across navigation within a session: navigating to a different `/view/<path>` SHALL expand the new path's ancestor chain **without** removing any folder the user has manually expanded, and SHALL expand the new path's ancestors even if a prior navigation (or a manual action) had collapsed one of them. A navigation to a deep link is an explicit "take me here" signal. The user MAY still collapse any ancestor manually; a subsequent navigation that requires that ancestor to be visible SHALL re-expand it. Manually expanded folders that are not on the active path SHALL NOT be collapsed by auto-expansion.

On viewports below 800 CSS pixels, the tree SHALL perform the same auto-expansion, but the mobile drawer SHALL NOT open automatically as a result; the expansion is present when the user opens the drawer.

The auto-expansion SHALL NOT alter the GitHub-style chevron-vs-name affordances: a chevron still toggles a folder inline without navigating, and a folder name still navigates to its listing URL.

#### Scenario: Deep link reveals the file

- **WHEN** the browser navigates directly to `/view/notes/2026/report.md`
- AND `report.md` exists under `notes/2026/`
- **THEN** the tree auto-expands `notes` and `notes/2026`
- AND the `report.md` row is rendered and highlighted with the active-entry treatment
- AND the tree scrolls so the `report.md` row is visible in the sidebar

#### Scenario: Deep link reveals the folder

- **WHEN** the browser navigates directly to `/view/notes/2026/`
- **THEN** the tree auto-expands `notes`
- AND the `2026` folder row is rendered and highlighted

#### Scenario: Navigate between deep files preserves manual expansion

- **WHEN** the user is at `/view/a/b/c.md` and the tree has `a/b` expanded to show `c.md`
- AND the user manually expands a sibling folder `x` that is not on the active path
- AND the user then navigates to `/view/a/b/d.md`
- **THEN** `a/b` is expanded and `d.md` is highlighted and scrolled into view
- AND the manually expanded `x` folder remains expanded

#### Scenario: Navigation re-expands a previously collapsed ancestor

- **WHEN** the user is at `/view/a/b/c.md` with `a/b` expanded
- AND the user manually collapses `a`
- AND the user then navigates to `/view/a/b/e.md`
- **THEN** `a` and `a/b` are expanded again and `e.md` is highlighted

#### Scenario: Mobile reveals without opening the drawer

- **WHEN** the viewport width is below 800 px
- AND the browser navigates directly to `/view/notes/2026/report.md`
- **THEN** the tree has auto-expanded `notes/2026` with `report.md` highlighted
- AND the mobile drawer remains closed

#### Scenario: Auto-expand does not disturb chevron behavior

- **WHEN** the tree has auto-expanded the active path's ancestors
- AND the user clicks the chevron next to an expanded ancestor folder
- **THEN** the folder collapses inline without changing the URL
- AND the active leaf remains highlighted

#### Scenario: Toggling folders keeps the scroll position

- **WHEN** the active entry has already been scrolled into view
- AND the user scrolls the sidebar away from it and expands or collapses a folder
- **THEN** the tree does not scroll back to the active entry

### Requirement: Theme handling

The SPA SHALL default to the user's system colour scheme via `prefers-color-scheme`. The SPA SHALL provide a manual theme toggle (light / dark / system) and a manual density toggle (compact / regular / comfy). Both selections SHALL persist in `localStorage` (`explorer.theme` and `explorer.density` respectively). On load, the SPA SHALL apply the persisted (or system-derived) theme and the persisted (or default) density before initial paint to avoid a flash of the wrong theme or row height.

The default density SHALL be `regular`. Density SHALL drive the row height and content padding via CSS custom properties.

#### Scenario: First load with system dark

- **WHEN** the user opens the SPA for the first time
- **AND** the OS reports `prefers-color-scheme: dark`
- **THEN** the SPA renders in dark theme

#### Scenario: User toggles to light

- **WHEN** the user opens the settings menu and selects light
- **THEN** the SPA renders in light theme
- **AND** subsequent reloads continue to render in light theme until the user changes it

#### Scenario: User selects "system"

- **WHEN** the user selects the "system" option in the settings menu theme toggle
- **THEN** subsequent reloads follow `prefers-color-scheme` again
- **AND** changing the OS theme is reflected without manual reload (or on next reload, at minimum)

#### Scenario: User selects compact density

- **WHEN** the user selects the compact density option in the settings menu
- **THEN** folder rows render with reduced height
- **AND** content padding is reduced
- **AND** subsequent reloads continue to render compact until the user changes it

#### Scenario: Default density on first load

- **WHEN** the user opens the SPA for the first time
- **THEN** the SPA renders with the regular density

#### Scenario: No flash on load

- **WHEN** the SPA loads with a non-default persisted theme or density
- **THEN** the initial paint already uses the persisted theme and density (no visible flash from default to chosen)

### Requirement: SPA design tokens

The SPA SHALL paint all chrome (toolbar, breadcrumbs, sidebar, folder listing, settings popover, file viewer chrome, badges, cards, dialogs, focus rings, and any future surface) using a documented set of CSS custom properties whose canonical declarations live in `web/src/index.css`. The vocabulary SHALL be:

| Token | Role |
|---|---|
| `--bg` | Page background |
| `--bg-soft` | Subtle recessed surface (e.g. inset code blocks, hunk bodies) |
| `--bg-panel` | Elevated surface (popovers, cards, dialogs) |
| `--fg` | Default foreground text |
| `--fg-muted` | Secondary text (meta, captions, hover borders) |
| `--fg-faint` | Tertiary text (placeholders, disabled) |
| `--line` | Default border / divider colour |
| `--line-soft` | Subtle divider |
| `--hover` | Hover/active background tint |
| `--active` | Pressed / selected background tint |
| `--accent` | Brand accent colour |
| `--accent-fg` | Foreground used on top of `--accent` |
| `--shadow` | Standard elevation shadow |
| `--radius` | Default corner radius |
| `--radius-lg` | Larger corner radius (cards, dialogs) |
| `--row-h` | List/row height (driven by density) |
| `--content-pad` | Content padding (driven by density) |
| `--font-sans` | Default sans-serif font stack |
| `--font-mono` | Default monospace font stack |

Every token in this vocabulary whose value differs between light and dark themes (the colour tokens above the `--shadow` row in the table) SHALL be redeclared under both `[data-theme="light"]` and `[data-theme="dark"]` in `web/src/index.css` with values appropriate to the theme, so the active theme drives the rendered colour without a flash on load (see "Theme handling" requirement). Theme-invariant tokens (geometry: `--radius`, `--radius-lg`, `--row-h`, `--content-pad`; typography: `--font-sans`, `--font-mono`; brand colour: `--accent`, `--accent-fg`) MAY be declared once at `:root` and are not required to be redeclared per theme.

Component CSS SHALL reference these tokens via `var(--token-name)` (without a hardcoded fallback that masks an undeclared token name). Component CSS SHALL NOT introduce parallel ad-hoc token names for the same role via `var(--newname, <hardcoded-fallback>)`; such patterns silently fall back to the hardcoded value when the name is undeclared, which has historically rendered as invisible text in one of the two themes.

If a genuinely new design role appears that the existing vocabulary cannot express, the new token SHALL be added to the central declaration in `web/src/index.css` with both light and dark variants, and SHALL be added to the vocabulary table above in the same change.

Other themed properties used by the SPA — syntax-highlighting token colours (`--code-*` in `web/src/styles/syntax.css`) and diff-line tints (`--color-diff-*` in `web/src/styles/syntax.css`) — are governed by their own existing requirements ("Syntax highlighting", `git-reader` "Diff rendering rules") and are not enumerated above. They follow the same `[data-theme]` pattern.

#### Scenario: Chrome surface uses the documented vocabulary

- **WHEN** a contributor adds a new SPA component that paints any chrome (background, border, foreground, padding, radius, font family)
- **THEN** the component's CSS uses one of the tokens listed in the vocabulary above
- **AND** the CSS does NOT introduce a new token name via inline `var(--newname, <fallback>)`

#### Scenario: Theme switch updates every chrome surface

- **WHEN** the user switches the theme from light to dark via the settings menu
- **THEN** every chrome surface in the SPA — including toolbar, sidebar, popovers, badges, and cards — re-renders with the dark-theme values of the vocabulary tokens
- **AND** no chrome surface retains light-theme colours due to a hardcoded value

#### Scenario: A new design role requires a new token

- **WHEN** a new chrome role appears that no existing token expresses (e.g. an overlay scrim colour)
- **THEN** the new token is added to `web/src/index.css` under `:root`, `[data-theme="light"]`, and `[data-theme="dark"]`
- **AND** the new token is added to the vocabulary table in this requirement in the same change

#### Scenario: Undocumented tokens are rejected by review

- **WHEN** a pull request introduces `var(--bg-1, #1a1a1a)` or similar undeclared-token reference with a hardcoded fallback
- **THEN** code review rejects the pattern and asks the contributor to use the documented vocabulary (or add the new token to the central declaration)

### Requirement: Keyboard shortcuts for navigation and search

The SPA SHALL provide keyboard shortcuts to focus the toolbar search, dismiss the search or return from a file viewer to its folder, and navigate to the parent folder. Shortcuts SHALL NOT activate while the user is typing in an input, textarea, or content-editable element.

These shortcuts apply on web-ui routes only — `/` and `/view/*` (folder and file URLs). On `/git/*` routes, the keyboard shortcuts defined by the git-reader capability apply instead and the rules below SHALL NOT fire. The "inert when typing in an input/textarea/content-editable" rule is shared across both capabilities.

- Pressing `/` on a web-ui route SHALL move keyboard focus to the toolbar search input.
- Pressing `Escape` on a web-ui route SHALL clear the search input if it has a value; otherwise, if the user is viewing a file, it SHALL navigate to the file's parent folder.
- Pressing `Backspace` on a web-ui route (when no field is focused and the SPA is not viewing a file) SHALL navigate to the parent folder of the current path. The SPA SHALL prevent the browser default of navigating back in history when this shortcut applies.

#### Scenario: Slash focuses search

- **WHEN** the user is on a folder view (`/` or `/view/<path>/`) with no input focused
- **AND** presses `/`
- **THEN** the toolbar search input gains keyboard focus
- **AND** the browser does not insert a `/` character anywhere

#### Scenario: Slash is inert while typing

- **WHEN** the user is typing in any input
- **AND** presses `/`
- **THEN** the keystroke is delivered to the input as a normal character
- **AND** focus does not move

#### Scenario: Escape clears search

- **WHEN** the user is on a web-ui route
- **AND** the toolbar search input contains text
- **AND** the user presses `Escape`
- **THEN** the search input becomes empty
- **AND** the listing returns to its unfiltered state

#### Scenario: Escape returns from file to folder

- **WHEN** the SPA is on a file URL (`/view/<path>`) with no search active
- **AND** the user presses `Escape`
- **THEN** the SPA navigates to the file's parent folder

#### Scenario: Backspace navigates up from a folder

- **WHEN** the SPA is on a non-root folder URL (`/view/<path>/`) with no field focused
- **AND** the user presses `Backspace`
- **THEN** the SPA navigates to the parent folder
- **AND** the browser does not navigate back in history

#### Scenario: Backspace inert at root

- **WHEN** the SPA is on the root folder URL (`/`) with no field focused
- **AND** the user presses `Backspace`
- **THEN** the SPA does not change route

#### Scenario: Directory-browser shortcuts do not fire on git routes

- **WHEN** the SPA is on any `/git/*` route with no field focused
- **AND** the user presses `/`, `Escape`, or `Backspace`
- **THEN** the web-ui shortcut handlers above do NOT fire
- **AND** the git-reader capability's keyboard rules govern the behaviour instead

### Requirement: Deep-linkable folder and file URLs

Every folder and every file under the served root SHALL be addressable by a stable URL of the form `/view/<path>/` (folder) or `/view/<path>` (file), and the SPA SHALL restore the corresponding view when such a URL is opened directly.

#### Scenario: Bookmark a file URL

- **WHEN** the user bookmarks `http://127.0.0.1:8080/view/docs/api.md`
- **AND** later opens the bookmark
- **THEN** the SPA renders the file viewer for `docs/api.md`

#### Scenario: Bookmark a folder URL

- **WHEN** the user bookmarks `http://127.0.0.1:8080/view/docs/`
- **AND** later opens the bookmark
- **THEN** the SPA renders the folder listing for `docs`

### Requirement: File reader wrap toggle

The SPA file viewer SHALL expose a wrap toggle whose visibility depends on the **active tab** in the file viewer's tablist (see `git-reader` capability, "Code and Blame tabs in the file viewer"):

- When the active tab is `code` or `blame`, the wrap toggle SHALL be rendered in the file viewer's header actions area.
- When the active tab is `preview` (markdown or PDF), the wrap toggle SHALL NOT be rendered.
- When the file viewer renders a kind with no tablist (`image`, non-previewable, or error state), the wrap toggle SHALL NOT be rendered.

The toggle controls whether long lines wrap to fit the viewport (wrap on) or extend to their natural width and become horizontally scrollable inside the code block (wrap off). Markdown fenced code blocks rendered inside the Preview tab SHALL retain their existing wrap behavior and SHALL NOT be affected by the toggle.

The default state SHALL be wrap **on**, matching prior behavior. The user's choice SHALL persist in `localStorage` under the key `explorer.wrap` with values `"on"` or `"off"`; an absent or unrecognized value SHALL be treated as `"on"`. The persisted value SHALL apply across page reloads, navigation between files, the layout split-vs-stacked breakpoint, and tab switches between Code and Blame.

The toggle SHALL be a single icon button with a 32×32 px visible footprint at all viewport widths, sized identically to the existing Copy-link icon button (matching the project's shared `.icon-btn` shape). On viewports `< 800px` the toggle SHALL NOT render any text label. Its current state SHALL be exposed assistively via `aria-pressed` (true when wrap is on — the button represents an active wrap-lines action and is "engaged" while wrap is enabled), and a descriptive `aria-label` and `title` SHALL be provided ("Wrap lines: on" / "Wrap lines: off" or equivalent).

When wrap is **off**, the standalone code block SHALL render with `white-space: pre` and a horizontal scrollbar local to the code block (the page itself SHALL NOT scroll horizontally as a result). When wrap is **on**, the code block SHALL render exactly as it does today (`white-space: pre-wrap` with break-on-anywhere word breaks).

#### Scenario: Toggle visible for text files

- **WHEN** the file viewer renders a file whose `kind` is `text` (default Code tab active)
- **THEN** a wrap toggle button is present in the file viewer's header actions area

#### Scenario: Toggle visible on markdown Code tab

- **WHEN** the file viewer renders a `markdown` file
- **AND** the user activates the Code tab
- **THEN** the wrap toggle is present in the file viewer's header actions area

#### Scenario: Toggle visible on markdown Blame tab

- **WHEN** the file viewer renders a `markdown` file
- **AND** the user activates the Blame tab
- **THEN** the wrap toggle is present in the file viewer's header actions area

#### Scenario: Toggle hidden on markdown Preview tab

- **WHEN** the file viewer renders a `markdown` file with the Preview tab active (default)
- **THEN** the wrap toggle is NOT rendered in the file viewer's header actions area

#### Scenario: Toggle hidden on non-tab kinds

- **WHEN** the file viewer renders an `image`, non-previewable, or errored file
- **THEN** the wrap toggle is NOT rendered

#### Scenario: Default is wrap on

- **WHEN** a user with no prior `explorer.wrap` value in `localStorage` opens any text or markdown file in a tab where the toggle is visible
- **THEN** the code block is rendered with lines wrapped to fit the viewport
- **AND** the toggle's `aria-pressed` is `true`

#### Scenario: Toggling switches wrap mode

- **WHEN** the user clicks the wrap toggle while viewing a text file (or markdown Code/Blame tab) in wrap-on state
- **THEN** the code block re-renders with `white-space: pre` (no wrapping)
- **AND** lines longer than the viewport produce a horizontal scrollbar inside the code block, not on the page
- **AND** the toggle's `aria-pressed` becomes `false`
- **AND** clicking again returns the view to wrapped mode and `aria-pressed` becomes `true`

#### Scenario: Choice persists across reloads, navigation, and tab switches

- **WHEN** the user toggles wrap off on a markdown Code tab, then switches to the Blame tab, reloads the page, or navigates to a text file
- **THEN** the new view also renders with wrap off (wherever the wrap toggle applies)
- **AND** `localStorage["explorer.wrap"]` reads `"off"`

#### Scenario: Mobile compactness

- **WHEN** the file viewer is rendered at a viewport width below 800 px in a tab where the wrap toggle is visible
- **THEN** the wrap toggle occupies the same 32×32 footprint as the Copy-link icon button
- **AND** no text label for the wrap action is visible

#### Scenario: Markdown fenced code blocks unaffected by the toggle

- **WHEN** the user toggles wrap off and then views the Preview tab of a markdown file containing fenced code blocks
- **THEN** the markdown's fenced code blocks render with their existing wrapping behavior (independent of the toggle)
- **AND** the wrap toggle is not displayed in the header for the Preview tab

### Requirement: Text-like file line numbers

When the file viewer renders a text-like file (`kind === 'text'`), the SPA SHALL display an always-on line-number gutter to the left of the rendered code. The gutter SHALL show exactly one number per logical line of the file, starting at `1` for the first line, with the number anchored to the first visual row of its line so that wrapped continuation rows do not receive their own number.

The line-number gutter SHALL be visible at every supported viewport width, including phone-class widths below the `≥768px` breakpoint. There SHALL NOT be a user-facing toggle, settings-menu entry, or `localStorage` key controlling line-number visibility.

The line-number gutter SHALL NOT appear on rendered prose surfaces. Specifically:

- Markdown files (`kind === 'markdown'`, rendered via `MarkdownRenderer`) SHALL NOT show a line-number gutter around the rendered prose output.
- Fenced code blocks rendered inside `MarkdownRenderer` SHALL NOT show a line-number gutter in this change (those blocks are out of scope and continue to render as they do today).
- Image previews (`kind === 'image'`) and the non-previewable fallback view SHALL NOT show a line-number gutter.

The gutter SHALL apply only when the file viewer is rendering a text-like file through `CodeBlock` (i.e. `kind === 'text'`).

The line-number gutter cell (`.line-no`) SHALL have a `1px solid var(--line)` right border separating it from the code content cell. The code content cell (`.line-text`) SHALL have `0.75ch` of left padding so that code text does not abut the border. The gutter cell SHALL use `var(--line-soft)` as its background colour so the gutter lane is visually distinguishable from the code content area (`var(--bg-panel)`).

The top/bottom breathing room of the code block SHALL be provided by padding on the first and last grid-row cells (via `.code-line:first-child` / `.code-line:last-child` selectors) rather than on the `<pre>` container, so that the gutter background fills the full height of the panel with no uncoloured band above the first line or below the last line.

The code and blame panels SHALL be only as tall as their content; they SHALL NOT stretch to fill the remaining height of the page. Content taller than the page SHALL scroll in the main content region as before. Each panel SHALL have a single border, and its content, including the gutter background, SHALL follow the rounded corners.

When the active wrap preference is `off` (read from `localStorage["explorer.wrap"]` via the existing `useWrap` hook), the code area SHALL scroll horizontally inside the file-viewer code block, and the line-number gutter SHALL remain pinned to the left edge of the visible viewport (sticky-left) while the code text scrolls beneath it. The pinned gutter SHALL have an opaque background using `var(--line-soft)` so scrolled code text is not visible through it. The right border SHALL remain visible at the sticky left edge while the code cell scrolls. Scrolling past either end SHALL NOT stretch or bounce the code area. Scrolled code SHALL NOT show through between a pinned column and the panel edge, including at fractional display scaling. The gutter background SHALL NOT show seams between rows.

The line-number gutter SHALL be excluded from clipboard copies — a user selecting code (including with `Ctrl/Cmd+A`) SHALL receive only the source text, with no line numbers, when they copy and paste. Each number SHALL be a link for line selection (see "Line selection and permalinks"), labelled `Line <n>` and left out of the keyboard tab order.

Syntax highlighting for the line-numbered file viewer SHALL be performed per logical line using the existing shared `lowlight` instance (`web/src/components/syntax/grammars.ts`). This is a known approximation: multi-line tokens such as block comments and template literals may re-tokenise on each continuation line. The same approximation is already used by the diff-hunk renderer (see `git-reader` capability) and is accepted as the rendering baseline.

#### Scenario: Line numbers appear for a code file

- **WHEN** the SPA renders `internal/server/api.go` (a text-kind file with a registered grammar)
- **THEN** every logical line is preceded in the gutter by its 1-based line number (`1`, `2`, `3`, …)
- **AND** the numbers run from `1` to the file's total line count

#### Scenario: Gutter divider is visible between numbers and code

- **WHEN** a text-kind file is rendered in the file viewer
- **THEN** a visible vertical line (`1px solid var(--line)`) is present between the line-number gutter and the code content
- **AND** the gutter lane has a `var(--line-soft)` background that is visually distinct from the `var(--bg-panel)` code area
- **AND** the code text has `0.75ch` left padding so it does not abut the divider line
- **AND** the gutter background extends flush to the top and bottom edges of the panel (no uncoloured band above line 1 or below the last line)

#### Scenario: Wrapped line keeps a single number

- **WHEN** wrap preference is `on` (the default)
- **AND** a logical line in the rendered file is wider than the viewport so it wraps to multiple visual rows
- **THEN** the gutter shows the line number once, vertically aligned with the first visual row of that wrapped line
- **AND** no additional numbers appear next to continuation rows

#### Scenario: Wrap-off pins the gutter to the left

- **WHEN** the user toggles wrap to `off` via the file-viewer wrap toggle
- **AND** scrolls the code area horizontally to the right
- **THEN** the line-number gutter remains pinned to the left edge of the visible viewport
- **AND** the gutter's background remains opaque so the scrolled code text is not visible through it
- **AND** the right border of the gutter remains visible at the sticky left edge
- **AND** the line numbers remain readable and aligned with their corresponding source lines

#### Scenario: Line numbers are excluded from clipboard copies

- **WHEN** the user selects all visible content in the file viewer (e.g. by `Cmd+A` / `Ctrl+A`) and copies it
- **THEN** the clipboard receives the source text only
- **AND** no line numbers appear in the pasted output

#### Scenario: Line numbers remain visible on mobile

- **WHEN** the SPA is rendered at a viewport width below `768px`
- **AND** a text-kind file is shown
- **THEN** the line-number gutter is present and readable next to the code
- **AND** no responsive rule hides the gutter at any supported viewport width

#### Scenario: Markdown file does not show a line-number gutter

- **WHEN** the SPA renders `README.md` (a file with `kind === 'markdown'`)
- **THEN** the rendered prose, headings, lists, tables, and any embedded fenced code blocks are shown without any line-number gutter beside them
- **AND** the rendering pipeline (`MarkdownRenderer` with its rehype plugins) is unchanged by this feature

#### Scenario: Image preview does not show a line-number gutter

- **WHEN** the SPA renders an image file (`kind === 'image'`, e.g. `logo.png`)
- **THEN** the image preview is shown without any line-number gutter beside it

#### Scenario: Non-previewable fallback does not show a line-number gutter

- **WHEN** the SPA opens a file that the server reports as non-previewable (e.g. a binary)
- **THEN** the fallback view (download affordance + message) is shown without any line-number gutter

#### Scenario: Per-line highlighting is the rendering baseline

- **WHEN** a code file containing a multi-line block comment is rendered
- **THEN** each line of the comment is highlighted independently using the file's grammar
- **AND** the resulting token colours on continuation lines may differ from the colours that would be produced by whole-file tokenisation
- **AND** this re-tokenisation is the documented baseline (the same approach the diff renderer already uses)

### Requirement: Timestamp tooltip

Every date or relative time the SPA displays SHALL offer a tooltip containing the full timestamp. This covers the commits list, commit detail header, blame chunk metadata, per-file last-commit strip, folder listing modified column, and file viewer header. The visible label SHALL keep its existing form.

The tooltip text SHALL be RFC 3339 with second precision in the browser's local timezone, as `YYYY-MM-DDTHH:MM:SS±HH:MM`. A zero offset SHALL be written `+00:00`.

Except in folder listing rows, the tooltip SHALL open on mouse hover, on keyboard focus, and on touch tap. It SHALL close when the pointer leaves, focus moves away, the user taps elsewhere or on the label again, presses Escape, or scrolls. It SHALL be fully visible within the viewport and SHALL NOT be clipped by its container. At most one tooltip SHALL be open at a time.

In a folder listing row, the tooltip SHALL open on mouse hover only. A tap or click on the date SHALL open the entry as it does elsewhere on the row, and the date SHALL NOT add a keyboard tab stop.

Where no timestamp exists, the SPA SHALL show its existing placeholder with no tooltip.

#### Scenario: Hover a relative time

- **WHEN** the browser timezone is UTC+07:00 and the user hovers a commit time of `2026-09-19T10:36:20Z`
- **THEN** a tooltip shows `2026-09-19T17:36:20+07:00`

#### Scenario: Tap a time on a touch screen

- **WHEN** the user taps a relative time in the commits list
- **THEN** the tooltip with the full timestamp opens
- **AND** tapping outside it closes it

#### Scenario: Hover the date in a folder row

- **WHEN** the user hovers the modified date of a file row with a mouse
- **THEN** the tooltip shows the full timestamp

#### Scenario: Tap or click the date in a folder row

- **WHEN** the user taps or clicks the modified date of a file row
- **THEN** the SPA navigates to that file and no tooltip stays open

#### Scenario: Time inside a truncating container

- **WHEN** the tooltip opens in the last-commit strip or a wrap-off blame view
- **THEN** the whole timestamp is visible within the viewport

#### Scenario: Directory row

- **WHEN** a folder listing row is a directory
- **THEN** its modified column shows `—` and no tooltip

### Requirement: Line selection and permalinks

Line numbers in the Code and Blame views SHALL be links. Activating one SHALL set the URL hash to `#L<n>`; shift-activating another SHALL set `#L<a>-L<b>` with `a < b`. The path and query SHALL be kept and no history entry added. Modified clicks (Ctrl, Cmd, middle button) SHALL keep their browser behaviour.

Selected lines SHALL be highlighted. A range SHALL be accepted in either order, and lines past the end of the file SHALL be ignored. Opening a URL with a line hash SHALL scroll the first selected line into view when it is off screen; selecting by click SHALL NOT scroll. A line hash without `view=` SHALL open the Code tab. Switching between Code and Blame SHALL keep the selection.

When the served root is a git repository, a line is selected, and the file exists at the target commit, the file header SHALL offer "Copy permalink". The copied URL SHALL pin `ref` to a full commit SHA: the commit the current `ref` resolves to, or HEAD without one. It SHALL keep the view and line hash. Without `ref`, when the file has staged or unstaged changes, the confirmation SHALL warn that the lines may differ.

#### Scenario: Select a line and a range

- **WHEN** the user clicks line 10 and then shift-clicks line 4
- **THEN** the URL ends in `#L4-L10` and lines 4 to 10 are highlighted

#### Scenario: Open a line link

- **WHEN** the user opens `/view/main.go#L120`
- **THEN** line 120 is scrolled into view and highlighted

#### Scenario: Line link to a markdown file

- **WHEN** the user opens `/view/README.md#L3`
- **THEN** the Code tab is shown with line 3 highlighted

#### Scenario: Copy a permalink

- **WHEN** lines are selected on a clean tracked file and the user activates "Copy permalink"
- **THEN** the clipboard holds the file URL with `ref=<full HEAD sha>` and the line hash

#### Scenario: Local changes

- **WHEN** the file has unstaged changes and the user copies a permalink
- **THEN** the confirmation says the lines may differ

#### Scenario: Untracked file

- **WHEN** a line of an untracked file is selected
- **THEN** no "Copy permalink" action is offered

### Requirement: Links leaving the served folder

The folder view and sidebar SHALL show symlinks, followed or outward, with a link icon; a followed linked folder keeps its expand control. `outside_link` entries SHALL also carry a text or accessible label saying they point outside the served folder, be greyed in the sidebar, and have no size, time, preview or expand control. Opening one SHALL show an "Access Denied" message explaining that the path leads outside the served folder. The target SHALL NOT be shown.

#### Scenario: Open an outward link

- **WHEN** the user selects such an entry
- **THEN** the page shows "Access Denied" and "This path leads outside the served folder, so it can't be opened."

### Requirement: Desktop sidebar can be hidden

At and above 800 CSS pixels, the SPA SHALL provide a button at the leading edge of the toolbar's controls row that hides and shows the sidebar. The button SHALL have an accessible name stating the action ("Hide sidebar" or "Show sidebar") and SHALL expose the sidebar's state with `aria-expanded`. While hidden, the main pane SHALL take the full width and nothing in the sidebar SHALL be focusable.

The choice SHALL be stored in `localStorage["explorer.sidebar"]` (`shown` or `hidden`; absent or any other value means shown) and SHALL apply to every route, including `/git/*`, and to later visits.

Hiding and showing SHALL keep the tree's expanded folders. When the sidebar is shown after the active path changed while it was hidden, or after a load with the sidebar hidden, the tree SHALL scroll the active entry into view.

Below 800 pixels the stored choice SHALL have no effect: the button SHALL NOT be rendered and the drawer SHALL behave as before.

#### Scenario: Hide the sidebar

- **WHEN** the viewport width is at or above 800 px
- **AND** the user activates "Hide sidebar"
- **THEN** the sidebar is not displayed and the main pane spans the viewport
- **AND** the button reads "Show sidebar"

#### Scenario: Choice survives reload

- **WHEN** the user hid the sidebar and reloads the page
- **THEN** the sidebar stays hidden

#### Scenario: Show keeps tree state

- **WHEN** the user expands a folder, hides the sidebar, then shows it
- **THEN** that folder is still expanded

#### Scenario: Active entry is revealed on show

- **WHEN** a deep link is opened while the sidebar is hidden
- **AND** the user shows the sidebar
- **THEN** the active entry is scrolled into view

#### Scenario: Mobile ignores the choice

- **WHEN** `explorer.sidebar` is `hidden` and the viewport width is below 800 px
- **AND** the user opens the drawer
- **THEN** the drawer shows the tree

### Requirement: Login screen

The SPA SHALL provide a `/login` route, rendered outside the main layout, with one password field (`type="password"`, `autocomplete="current-password"`), a submit button labelled "Log in", and a place for an error message. Inside the field's right edge, a button labelled "Show password" switches the field to plain text and becomes "Hide password" (with `aria-pressed` reflecting the state); it never submits the form and returns focus to the field. Submitting SHALL send `POST /api/login`. On success the SPA SHALL navigate to the path in the `next` query parameter when it is a path inside the app (it starts with a single `/`), and to `/` otherwise. On `unauthorized` it SHALL show "Wrong password", clear the field and keep focus in it. While a request is in flight the button SHALL be disabled.

Whenever an API request made by the SPA answers `unauthorized`, the SPA SHALL navigate to `/login?next=<current path and query>`, replacing the current history entry. This SHALL be handled once, in the API client, not per page. Without a configured password the SPA never receives `unauthorized`, so the login screen never appears.

The screen SHALL follow the active theme and the design tokens, and its controls SHALL meet the 44px touch-target rule on phones.

#### Scenario: Opening a file while logged out

- **WHEN** a password is configured and the browser has no session
- **AND** the user opens `/view/notes/todo.md`
- **THEN** the SPA shows the login screen at `/login?next=%2Fview%2Fnotes%2Ftodo.md`

#### Scenario: Logging in returns to the requested page

- **WHEN** the user is at `/login?next=%2Fview%2Fnotes%2Ftodo.md`
- **AND** submits the correct password
- **THEN** the SPA navigates to `/view/notes/todo.md` and shows the file

#### Scenario: Showing the typed password

- **WHEN** the user has typed a password and presses "Show password"
- **THEN** the field shows the text in plain characters
- **AND** the button becomes "Hide password", which masks it again
- **AND** no login request is sent

#### Scenario: Wrong password

- **WHEN** the user submits a wrong password
- **THEN** the screen shows "Wrong password"
- **AND** the field is empty and focused

#### Scenario: `next` pointing elsewhere is ignored

- **WHEN** the user logs in at `/login?next=https%3A%2F%2Fevil.example` or `/login?next=%2F%2Fevil.example`
- **THEN** the SPA navigates to `/`

#### Scenario: Button disabled while checking

- **WHEN** the user submits and the server has not answered yet
- **THEN** the "Log in" button is disabled

#### Scenario: No password configured

- **WHEN** no password is configured
- **THEN** browsing never shows the login screen

### Requirement: Editing a text file

When `GET /api/capabilities` reports `write: true`, the file viewer SHALL show an **Edit** button in the file header for a file that is `text` or `markdown`, decoded as UTF-8, at most 5 MB, and not pinned to a git ref. Without write mode, or for any other file, the button SHALL NOT appear.

Pressing **Edit** SHALL fetch the file's bytes and `ETag` again from `/raw/<path>` and open a code editor (CodeMirror 6) in place of the file's content. The editor code SHALL be a separate chunk that the main bundle does not contain. It is loaded on demand when **Edit** is pressed; in write mode it is also fetched once in the background after the page has settled (at idle time, within about 2 seconds), so that the first **Edit** is usually instant. A session that is not in write mode, and the login page, SHALL never fetch it. A failed background fetch SHALL be silent and SHALL NOT stop **Edit** from loading the chunk itself. If loading the editor fails when **Edit** is pressed (for example because the server was updated and the old file is gone), the editor area SHALL show "Couldn't load the editor." with **Try again** and **Reload page**, the header and the rest of the app SHALL keep working, and **Close** and navigation SHALL NOT ask to discard anything. Only the editor chunk is preloaded, not the language grammars. The editor SHALL show line numbers, highlight the file's language when one is known (plain text otherwise), follow the active theme, and wrap lines when the wrap setting is on. On a markdown file it replaces both the rendered and the code view while open.

While editing, the header SHALL show **Save** and **Close** instead of the viewing actions. **Save** is disabled while there are no unsaved changes or a save is in flight. `Ctrl+S` and `Cmd+S` SHALL save while the editor is open and SHALL never trigger the browser's own "Save page". A save sends `PUT /raw/<path>` with the `If-Match` of the version being edited. On success the editor stays open, adopts the new `ETag`, shows "Saved", and the viewer shows the new content after **Close**.

The editor SHALL keep the file's encoding details: a leading UTF-8 byte-order mark is preserved; if the file has at least as many `CRLF` as bare `LF` line breaks, every line break is saved as `CRLF`, otherwise as `LF`.

On a `conflict` answer the SPA SHALL show a dialog "This file changed on disk since you opened it." with **Overwrite**, which saves again with `If-Match: *`, and **Cancel**, which returns to the editor with the text unchanged. Other errors SHALL be shown in the editor without losing the text.

With unsaved changes, any navigation inside the app (links, tree, breadcrumbs, keyboard shortcuts, browser Back) and **Close** SHALL first ask "Discard changes?" with **Discard** and **Keep editing**. Reloading or closing the tab SHALL trigger the browser's own leave-page warning. Global navigation shortcuts SHALL NOT fire while focus is in the editor.

The editor SHALL use the same font size and row height as the read-only code view (13px text on 20px rows, for the text and the line numbers alike); only on iOS Safari, which zooms the page when a field below 16px is focused, the text is 16px on 24px rows. Its box SHALL have no fixed minimum or maximum height: it ends at the last line and the page scrolls for long files. With wrapping off it scrolls sideways inside the box without rubber-banding past either end, like the code view. Inside the editor, a selection SHALL be clearly visible (also when the editor has lost focus, a little lighter), including on the line that has the cursor. `Tab` SHALL indent instead of moving focus: with an empty selection it inserts the file's indent unit at the cursor, with a selection it indents every selected line, and `Shift+Tab` outdents. The indent unit is detected when the editor opens: a tab if tab-indented lines are at least as many as space-indented ones, otherwise the most common step (2, 4 or 8 spaces) between neighbouring lines; for a file with no indentation, a tab for Go files and Makefiles and two spaces for anything else. Pressing `Escape` and then `Tab` SHALL move focus out of the editor, so keyboard users are not trapped.

**Edit**, **Save** and **Close** SHALL look and size like the other file header actions (such as **Download**): a small button with an icon and a text label, shown as an icon-only button on phones, each with an accessible name and a tooltip. While a save is in flight **Save** reads "Saving…" (accessible name "Saving").

#### Scenario: Edit button only in write mode

- **WHEN** the server reports `write: false`
- **THEN** no file shows an **Edit** button

#### Scenario: Edit button rules in write mode

- **WHEN** the server reports `write: true`
- **THEN** `notes.md` and `main.go` show **Edit**
- **AND** `logo.png`, a non-UTF-8 file, a file over 5 MB, and any file opened with `?ref=` do not

#### Scenario: Editor loads on demand

- **WHEN** the server reports `write: false` and the app shows a file
- **THEN** the editor chunk is never requested

#### Scenario: Editor is preloaded in write mode

- **WHEN** the server reports `write: true` and the app shows a file without **Edit** being pressed
- **THEN** the editor chunk is requested once in the background within a few seconds
- **AND** pressing **Edit** afterwards does not request it again

#### Scenario: The editor fails to load

- **WHEN** the user presses **Edit** and the editor chunk cannot be fetched
- **THEN** the editor area shows "Couldn't load the editor." with **Try again** and **Reload page**
- **AND** the file header and the folder tree are still shown and usable
- **AND** **Try again** fetches the chunk again and opens the editor if that now works
- **AND** **Close** returns to the viewer without a "Discard changes?" prompt

#### Scenario: A failed preload is silent

- **WHEN** the background fetch of the editor chunk fails
- **THEN** nothing is shown and no error is logged
- **AND** pressing **Edit** still tries to load the chunk and shows "Loading editor…" meanwhile

#### Scenario: Save with the keyboard

- **WHEN** the user changes a line and presses `Ctrl+S`
- **THEN** `PUT /raw/<path>` is sent with the current `If-Match`
- **AND** "Saved" appears and the editor stays open

#### Scenario: Line endings and BOM survive

- **WHEN** a file with a byte-order mark and `CRLF` line breaks is edited and saved
- **THEN** the saved bytes start with `EF BB BF`
- **AND** every line break in them is `CRLF`

#### Scenario: Conflict

- **WHEN** the file changed on disk after **Edit** was pressed and the user saves
- **THEN** the conflict dialog appears
- **AND** **Overwrite** saves with `If-Match: *`
- **AND** **Cancel** keeps the edited text in the editor

#### Scenario: Leaving with unsaved changes

- **WHEN** the editor has unsaved changes and the user clicks another file in the tree
- **THEN** "Discard changes?" appears
- **AND** **Keep editing** stays on the file with the text intact
- **AND** **Discard** opens the other file

#### Scenario: Close without changes

- **WHEN** the editor has no unsaved changes and the user presses **Close**
- **THEN** the viewer shows the file again without asking

#### Scenario: Editor text matches the code view

- **WHEN** a file is opened in the editor on a desktop or an Android phone
- **THEN** the text and the line numbers are 13px on 20px rows, as in the code view

#### Scenario: Editor box ends at the last line

- **WHEN** a one-line file is opened in the editor
- **THEN** the editor box is one row tall plus the code view's top and bottom padding, the same height as the code view of that file, with no empty space below
- **AND** a file longer than the screen makes the page scroll, not the box

#### Scenario: No sideways rubber-band

- **WHEN** wrapping is off and the editor is scrolled past its left or right edge
- **THEN** the content does not stretch (`overscroll-behavior-x: none`) and the line-number gutter shows no gap

#### Scenario: Selection is visible

- **WHEN** the user selects text in the editor with Shift+Arrow, Shift+click or a drag
- **THEN** the selected text has a background clearly different from the editor and from the cursor line, in the light and the dark theme

#### Scenario: Tab indents with the file's own style

- **WHEN** the file is indented with tabs and the user presses `Tab` at the start of a line
- **THEN** a tab character is inserted and focus stays in the editor
- **AND** for a file indented with 4 spaces, 4 spaces are inserted

#### Scenario: Tab and Shift+Tab on a selection

- **WHEN** several lines are selected and the user presses `Tab`
- **THEN** every selected line is indented by one unit
- **AND** `Shift+Tab` removes one unit from each

#### Scenario: Escape then Tab leaves the editor

- **WHEN** the user presses `Escape` and then `Tab` in the editor
- **THEN** focus moves to the next control and no indent is inserted

#### Scenario: Header buttons match the other actions

- **WHEN** the file header shows **Edit**, **Save** or **Close**
- **THEN** each is as tall as the **Download** button and, on a phone, is icon-only like it, with an accessible name

#### Scenario: Escape inside the editor

- **WHEN** focus is in the editor and the user presses Escape
- **THEN** the app does not navigate up a folder

### Requirement: Add button and modal

When the server reports write mode (`GET /api/capabilities` → `write: true`), the SPA SHALL show an icon button labelled "Add" (a **+** icon) directly before the settings button, in the desktop toolbar and in the mobile top bar. It SHALL NOT be shown without write mode, on the login screen, or on git views (commits, commit detail, local changes).

Activating it SHALL open a modal dialog titled "Add to <folder>/" (the served root shows "Add to /"), where the folder is the one being listed, or the folder of the file being viewed. The dialog SHALL offer **New file**, **New folder** and **Upload file**. Choosing one SHALL show a name field with **Create** and **Cancel**; Enter in the field creates. A typed error (`exists`, `invalid_name`, or any other) SHALL be shown under the field, keeping the typed name. After success the dialog SHALL close, the folder listing and the sidebar tree SHALL show the new entry without a page reload, and the SPA SHALL open the new item (a folder's listing, or a file's viewer).

The dialog SHALL be modal (`aria-modal`), move focus into it on open, close on Escape or **Cancel**, and return focus to the **+** button on close. Its buttons SHALL be at least 44px tall on touch layouts.

#### Scenario: Read-only server

- **WHEN** the server reports `write: false`
- **THEN** no **+** button is rendered

#### Scenario: Create a file from a file view

- **WHEN** the user views `notes/todo.md` in write mode
- **AND** taps **+**, **New file**, types `ideas.md` and presses **Create**
- **THEN** the dialog was titled "Add to notes/"
- **AND** the SPA navigates to `/view/notes/ideas.md`
- **AND** the sidebar tree lists `ideas.md` under `notes`

#### Scenario: Name already taken

- **WHEN** the user tries to create `todo.md` in a folder that already has it
- **THEN** the dialog stays open with a message that the name is already taken
- **AND** the field still contains `todo.md`

### Requirement: Item actions menu

In write mode, each row of the folder listing SHALL have an actions button labelled "Actions for <name>" (a **⋯** icon) that opens a menu with **Rename** and **Delete**. The row's link SHALL stay a link, and the button SHALL be its sibling, not nested inside it. The file viewer header SHALL have the same button after **Download**, acting on the viewed file; it SHALL be hidden while the editor is open. The sidebar tree SHALL NOT have the menu. The button SHALL be visible without hover and at least 44px on touch layouts. The menu SHALL close on Escape, on choosing an item, and on a click outside it.

#### Scenario: Menu on a listing row

- **WHEN** the user opens a folder in write mode
- **THEN** every row has an "Actions for <name>" button
- **AND** activating it shows **Rename** and **Delete**

#### Scenario: Hidden while editing

- **WHEN** the user presses **Edit** on a text file
- **THEN** the viewer header shows no actions button until the editor is closed

### Requirement: Rename dialog

Choosing **Rename** SHALL open a modal dialog with a name field pre-filled with the current name; for a file with an extension, the part before the last `.` SHALL be selected. **Rename** and **Cancel** buttons; Enter renames. Errors SHALL be shown under the field. After success, the listing and the tree SHALL update without a reload, and if the renamed item is the one being viewed, or one of its parent folders, the SPA SHALL replace the URL with the new one.

#### Scenario: Rename the viewed file

- **WHEN** the user views `notes/todo.md` and renames it to `done.md`
- **THEN** the URL becomes `/view/notes/done.md`
- **AND** the browser history has no entry for the old URL added by the rename

#### Scenario: Extension stays unselected

- **WHEN** the rename dialog opens for `report.final.md`
- **THEN** `report.final` is selected in the field

### Requirement: Delete dialog

Choosing **Delete** SHALL open an alert dialog that says the item will be deleted permanently and shows its full relative path. For a folder it SHALL show "Counting files…" and then "contains N files" or "contains 1,000+ files" from `GET /api/count`. A text field labelled "Type <path> to confirm" SHALL be empty at first, and the danger-styled **Delete** button SHALL stay disabled until the field equals the path exactly (case-sensitive, no trimming). The request SHALL send the path and the typed text as `confirm`. After success, the listing and the tree SHALL update without a reload, and if the deleted item is the one being viewed or one of its parent folders, the SPA SHALL navigate to the nearest remaining parent folder.

#### Scenario: Delete stays disabled until the path is typed

- **WHEN** the delete dialog for `notes/2026/todo.md` is open
- **AND** the user types `todo.md`
- **THEN** **Delete** is disabled
- **AND** typing `notes/2026/todo.md` enables it

#### Scenario: Large folder

- **WHEN** the user opens the delete dialog for a folder with more than 1,000 files
- **THEN** the dialog says "contains 1,000+ files"

#### Scenario: Delete the viewed folder's file

- **WHEN** the user views `notes/todo.md` and deletes it
- **THEN** the SPA shows the listing of `notes/`
- **AND** `todo.md` is not in it

### Requirement: Uploading a file

Choosing **Upload file** in the **+** modal SHALL open the device's file picker for one file. A file larger than 100 MB SHALL be refused in the dialog with a message, without any request. Otherwise the dialog SHALL show an upload panel with the file name, a progress bar with the percentage, the bytes sent of the total (for example "12.0 MB of 48.3 MB") and **Cancel**, and upload the file to the folder the dialog is titled with, in chunks of 4 MiB through the upload endpoints.

- **Existing name**: when the server answers `exists` (at the start or at the finish), the panel SHALL ask "<name> already exists in <folder>/. Replace it?" with **Replace** and **Cancel**. **Replace** repeats the request with `overwrite: true`; **Cancel** ends the upload, cancelling it on the server if it was started.
- **Connection problems**: after a network error or an HTTP 5xx, the SPA SHALL ask the server how many bytes arrived and retry from there, waiting 1, 2 and 4 seconds; after three failed retries it SHALL show "Upload paused — connection lost" with **Resume** and **Cancel**. A `conflict` answer to a chunk SHALL make it ask the server and continue, not fail.
- **Resuming after a reload**: the SPA SHALL remember a started upload's id in `localStorage["explorer.uploads"]`, keyed by target path, size and the file's last-modified time. When the user picks a file with the same key, it SHALL ask the server for that id and continue from the bytes received if the path and size match, and start a new upload otherwise or when the server answers `not_found`. The entry SHALL be removed when the upload finishes, is cancelled or is not found.
- **While sending**: Escape and clicking outside SHALL NOT close the dialog, and leaving or reloading the page SHALL show the browser's leave warning. **Cancel** SHALL stop sending and cancel the upload on the server.
- **After success**: the dialog SHALL close, the folder listing and the sidebar tree SHALL show the file without a page reload, and the SPA SHALL navigate to the file's viewer.
- **Too many unfinished uploads**: when the start is refused because 10 unfinished uploads exist, the panel SHALL show the "Too many unfinished uploads" view instead of an error (requirement below).
- Other typed errors SHALL be shown in the panel with **Close**.

The progress bar SHALL be exposed as a `progressbar` with its current value, and status messages SHALL be announced to screen readers.

#### Scenario: Upload into the viewed folder

- **WHEN** the user lists `photos/` in write mode
- **AND** taps **+**, **Upload file** and picks `cat.jpg` (3 MB)
- **THEN** the panel shows `cat.jpg` and its progress
- **AND** when it finishes the SPA shows `/view/photos/cat.jpg`
- **AND** the listing of `photos/` contains `cat.jpg`

#### Scenario: Too large in the browser

- **WHEN** the user picks a 150 MB file
- **THEN** the dialog says the file is larger than 100 MB
- **AND** no upload request is sent

#### Scenario: Asked before replacing

- **WHEN** the user uploads `cat.jpg` into a folder that has `cat.jpg`
- **THEN** the panel asks "cat.jpg already exists in photos/. Replace it?" before any chunk is sent
- **AND** **Replace** uploads it and the file has the new content

#### Scenario: Continue after a reload

- **WHEN** an upload of a 40 MB file stopped after 20 MB because the page was reloaded
- **AND** the user opens **Upload file** in the same folder and picks the same file
- **THEN** the progress starts at about 50%
- **AND** only the remaining bytes are sent

#### Scenario: Cannot be dismissed while sending

- **WHEN** an upload is sending
- **AND** the user presses Escape
- **THEN** the dialog stays open and the upload continues

### Requirement: Too many unfinished uploads view

The view SHALL be titled "Too many unfinished uploads" and say "Discard one to upload <name>. To finish one, upload that file again into its folder." It SHALL list the unfinished uploads from `GET /api/upload`, most recent first. Each row SHALL show the file name (truncated in the middle so the extension stays visible, with the full path as its tooltip and accessible name), the folder on a second muted line (`/` for the served root), a thin progress bar with "<received> of <size>" and the relative time of the last progress (absolute time as a tooltip), and a **Discard** button in the secondary style, not the danger style.

- **Discard** SHALL cancel that upload without a further question, remove the row, and move focus to the next row's **Discard**, or to **Upload** when no row is left. A failure SHALL show a message in that row and keep it.
- **Upload** SHALL be disabled while 10 unfinished uploads remain and enabled after one is discarded; it SHALL start the chosen file's upload in the same panel. **Close**, the ✕ button and Escape SHALL close the dialog without uploading.
- While the list loads, the view SHALL show "Loading unfinished uploads…". If the list comes back with fewer than 10 entries, the upload SHALL start without showing the view.
- The list SHALL scroll inside the dialog when taller than about 60% of the viewport, keeping the title and the **Close** and **Upload** buttons visible. Below 768px the dialog SHALL be full width with 16px margins, and every button SHALL be at least 44px tall. It SHALL use the existing dialog, button and colour tokens in light and dark themes, and the folder listing's size and time formats.

#### Scenario: Make room and upload

- **WHEN** 10 unfinished uploads exist
- **AND** the user picks `cat.jpg` in **Upload file**
- **THEN** the view lists the 10 uploads and **Upload** is disabled
- **AND** after **Discard** on one row, that row is gone, focus is on the next **Discard**, and **Upload** is enabled
- **AND** **Upload** uploads `cat.jpg`

#### Scenario: Long names on a phone

- **WHEN** the view is shown at 390px wide with an upload named `scan-of-a-very-long-document-name-2026.pdf`
- **THEN** the name is shortened in the middle and ends with `.pdf`
- **AND** no part of the dialog is wider than the screen

#### Scenario: Close without uploading

- **WHEN** the view is shown
- **AND** the user presses Escape
- **THEN** the dialog closes and nothing is uploaded or discarded

### Requirement: Dialog buttons: secondary left, primary right

In every dialog with more than one button, the primary action (Create, Rename, Delete, Replace, Resume, Overwrite, Discard, Upload) SHALL be the last button, on the right, and the secondary actions (Cancel, Close, Keep editing) SHALL come before it. The button that takes focus when the dialog opens SHALL be the primary action when it is enabled.

#### Scenario: Delete dialog

- **WHEN** the user opens **Delete** for a file
- **THEN** the buttons read **Cancel** then **Delete**, left to right
- **AND** **Delete** keeps its danger style

### Requirement: PDF preview

For a file of kind `pdf` the file viewer SHALL show a tablist with a single `Preview` tab (no Code or Blame tab, whatever `?view=` says) and render the document's pages inside the page, scrolled continuously, fitted to the available width by default. The PDF renderer SHALL be loaded only when a PDF is opened. The viewer SHALL show the current page number and the page count, SHALL NOT show the wrap toggle or an Edit action, and SHALL NOT offer text selection, links, forms or run scripts contained in the document. All files the renderer needs SHALL come from the explorer server, never a third-party host.

#### Scenario: Open a PDF

- **WHEN** the SPA navigates to `/view/spec.pdf`
- **THEN** the Preview tab shows page 1 fitted to the width, with `1 / <pages>`

#### Scenario: Long document

- **WHEN** the user scrolls through a PDF with hundreds of pages
- **THEN** only pages near the viewport are drawn, and pages scrolled away are released

#### Scenario: Pinned to a commit

- **WHEN** the URL carries `?ref=<sha>`
- **THEN** the pages shown are those of the file at that commit

#### Scenario: Large PDF

- **WHEN** the PDF is larger than 5 MiB
- **THEN** it is previewed, and a working-tree file is requested in byte ranges

### Requirement: PDF zoom

The PDF preview SHALL provide zoom-out, zoom-in and fit-width buttons with touch targets of at least 44px at every viewport width, and SHALL support two-finger pinch-zoom on touch screens. Zoom SHALL be limited to between 0.5 and 4 times fit-width. Zooming SHALL affect only the document, not the rest of the page, and pages SHALL be redrawn sharp at the new scale, subject to a canvas size limit.

#### Scenario: Buttons

- **WHEN** the user activates zoom-in on desktop
- **THEN** the pages grow and are redrawn, and a zoomed page can be scrolled horizontally

#### Scenario: Pinch

- **WHEN** the user spreads two fingers over a page on a phone
- **THEN** the document zooms around the point between the fingers while the header stays the same size

#### Scenario: One-finger scrolling

- **WHEN** the user drags with one finger
- **THEN** the view scrolls as normal

### Requirement: PDF full screen

The PDF preview SHALL have a button with a touch target of at least 44px that makes the viewer, its toolbar included, cover the whole viewport, and the same button SHALL leave full screen. Full screen SHALL be a history entry on the same URL, so that browser Back leaves it. `Escape` SHALL leave full screen without also navigating up a folder.

#### Scenario: Read a PDF full screen on a phone

- **WHEN** the user taps the full screen button
- **THEN** the viewer covers the whole viewport

#### Scenario: Back leaves full screen

- **WHEN** the viewer is full screen and the user presses Back
- **THEN** the normal file view returns and the URL is unchanged

### Requirement: PDF preview failures

When a PDF cannot be shown, the viewer SHALL show a message saying why, with a Download button.

#### Scenario: Password-protected or damaged

- **WHEN** the document needs a password or cannot be parsed
- **THEN** the message says so and Download is offered; no password is asked for

#### Scenario: File changes while open

- **WHEN** a later range response has a different `ETag`
- **THEN** the viewer stops reading and offers to reload

#### Scenario: Session expires while open

- **WHEN** a range request answers `unauthorized`
- **THEN** the SPA goes to the login screen as for any other request

