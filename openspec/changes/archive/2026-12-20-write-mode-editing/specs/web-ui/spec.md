## ADDED Requirements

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
