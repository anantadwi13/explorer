## ADDED Requirements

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

## MODIFIED Requirements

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
