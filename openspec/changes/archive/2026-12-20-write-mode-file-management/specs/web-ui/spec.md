## ADDED Requirements

### Requirement: Add button and modal

When the server reports write mode (`GET /api/capabilities` → `write: true`), the SPA SHALL show an icon button labelled "Add" (a **+** icon) directly before the settings button, in the desktop toolbar and in the mobile top bar. It SHALL NOT be shown without write mode, on the login screen, or on git views (commits, commit detail, local changes).

Activating it SHALL open a modal dialog titled "Add to <folder>/" (the served root shows "Add to /"), where the folder is the one being listed, or the folder of the file being viewed. The dialog SHALL offer **New file** and **New folder**. Choosing one SHALL show a name field with **Create** and **Cancel**; Enter in the field creates. A typed error (`exists`, `invalid_name`, or any other) SHALL be shown under the field, keeping the typed name. After success the dialog SHALL close, the folder listing and the sidebar tree SHALL show the new entry without a page reload, and the SPA SHALL open the new item (a folder's listing, or a file's viewer).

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
