## Why

Write mode (step 2) can only change the contents of files that already exist. To manage a folder from the browser, and especially from a phone, the user also needs to create files and folders, rename them, and delete them. This is step 3 of the write-mode roadmap (`openspec/ROADMAP.md`); step 4 (upload) builds on the **+** modal added here.

## What Changes

- **New file and new folder**: `POST /api/create` with `type` `file` or `folder` creates an empty file or a folder inside an existing folder, refusing names that already exist.
- **Rename**: `POST /api/rename` changes an entry's name within its folder. Renaming onto an existing name is refused. Moving between folders is not part of this change (roadmap: later).
- **Delete**: `POST /api/delete` removes a file or a whole folder permanently. The body carries `path` and `confirm`, and the server refuses unless `confirm` equals the path exactly, so a UI bug or a careless script cannot delete by accident.
- **Folder count for the delete dialog**: `GET /api/count?path=` counts the files inside a folder, stopping at 1,000.
- **Safety rules shared by all four operations**:
  - write mode only, so always behind a login;
  - names are checked (no `/`, `\`, NUL, `.`, `..`, over 255 bytes; never `.git`);
  - the served root and anything at or inside `.git` can never be created, renamed or deleted;
  - rename and delete act on the entry itself, never on a symlink's target;
  - all filesystem changes go through Go's `os.Root`, so no path, symlink or race can reach outside the served folder.
- **New error kinds**: `exists` (409) and `invalid_name` (400).
- **SPA**:
  - a **+** button beside the settings icon (desktop toolbar and mobile top bar) opens a modal "Add to <folder>/" with **New file** and **New folder**; step 4 adds **Upload files** to it;
  - a **⋯** menu with **Rename** and **Delete** on each folder-listing row and in the file viewer header;
  - the delete dialog shows what will be removed (for a folder, "contains N files" or "1,000+ files") and enables **Delete** only once the user has typed the item's relative path exactly;
  - after a change, the listing and the sidebar tree update without a reload, and the app navigates sensibly (new item opens, renamed item keeps its view, deleted item goes to its parent folder).
- All of it appears only when the server reports write mode. Without `--write`, nothing visible changes and every new endpoint answers `read_only`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `write-mode`: adds create, rename, delete and the folder count, with their rules.
- `path-resolver`: adds the rules for paths that do not exist yet and for acting on an entry itself rather than a symlink's target.
- `http-api`: adds the `exists` and `invalid_name` error kinds.
- `web-ui`: adds the **+** button and modal, the **⋯** menus, and the rename, new-item and delete dialogs.

## Impact

- **Go**: new `internal/server/fsops.go` (handlers) using `os.Root`; `routes.go`, `errors.go`, `server.go` (the `read_only` short-circuit for the new routes); the server holds one `*os.Root` opened at startup. No new dependencies (`os.Root` and its `Rename`/`RemoveAll` are in the standard library since Go 1.25; the module is on 1.27.5).
- **SPA**: new `web/src/components/fsops/` (modal, menu, dialogs, API client), `Toolbar.tsx`, `Layout.tsx` (mobile top bar), `FolderListing.tsx` (row markup gains a sibling menu button), `FileViewer.tsx` (header menu), listing and tree refresh, `web/src/api/types.ts` (new error kinds).
- **Docs**: README write-mode section, CLAUDE.md (write-mode paragraph, error list), the four specs above.
- **Tests**: Go handler tests including symlink and race-shaped cases; SPA unit tests for the dialogs; e2e against a temporary copy of a fixture folder.
- **Demo GIFs**: re-recorded because the toolbar gains a **+** only in write mode; the demo runs read-only, so no visible change is expected, but the task checks it.
