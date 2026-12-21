## Context

Step 2 added `--write`, the login it always requires, and one write: `PUT /raw/<path>` to save a text file (`internal/server/write.go`). Every path today goes through `resolver.Resolve`, which follows symlinks (`EvalSymlinks`) and only handles paths that already exist. File management needs two things the resolver cannot give:

1. **Names that don't exist yet** (new file, new folder, rename target).
2. **The entry itself**, not what a symlink points to (rename and delete must act on the link, not its target).

Decisions already taken with the user are listed in `openspec/ROADMAP.md` step 3 and are not re-argued here.

## Goals / Non-Goals

**Goals**
- Create, rename and delete with no way to reach outside the served folder, through `..`, absolute paths, symlinks, or a symlink swapped in during the request.
- Deleting is permanent and deliberate: the server itself refuses a delete whose confirmation does not match.
- The same layout on desktop and phone; no hover-only controls.

**Non-Goals**
- Moving between folders, copying, multi-select, trash/undo (roadmap: later or never).
- Upload (step 4). The **+** modal is built so step 4 only adds a third button.
- Changing permissions or ownership.

## Decisions

### 1. All changes go through `os.Root`

At startup, when `--write` is on, the server opens the served root once with `os.OpenRoot(root)` and keeps the `*os.Root`. Every create, rename and delete calls the matching `os.Root` method with the cleaned relative path:

| Operation | Call |
|---|---|
| New file | `root.OpenFile(rel, O_WRONLY|O_CREATE|O_EXCL, 0o644)` then `Close` |
| New folder | `root.Mkdir(rel, 0o755)` |
| Rename | `root.Rename(oldRel, newRel)` after an `Lstat` of the target |
| Delete file / link | `root.Remove(rel)` |
| Delete folder | `root.RemoveAll(rel)` |
| Existence / kind | `root.Lstat(rel)` |

`os.Root` resolves every path component inside the kernel-held directory handle and refuses any step that would leave it, including through a symlink created between our checks and the call. It does not follow a symlink in the **last** component for `Remove`, `RemoveAll`, `Rename` and `Lstat`, which is exactly "act on the entry itself". The process umask applies to the new modes, as for any program.

*Alternative rejected:* resolving the parent with `resolver.Resolve` and then calling `os.*` on the joined path. That has a window between the check and the call in which a directory can be swapped for a symlink to somewhere outside. `os.Root` closes it with no new dependency.

The existing `resolver.Resolve` is still used to **read** (`/api/tree`, `/raw/`) and, for these operations, to find the **real** path of the parent folder so the `.git` rule also catches a symlink that leads into `.git` (decision 3).

### 2. Path and name rules

A request names an entry with `path`, a slash-separated path relative to the served root, as the SPA already uses. The server:

1. Strips leading and trailing `/`, rejects an empty result where an entry is required (the served root itself) with `forbidden_path`.
2. Rejects any segment that is empty, `.` or `..`, and any absolute path, with `outside_root`, before touching the filesystem.
3. For a **new name** (create, rename target), checks the last segment as a name:
   - not empty, not `.` or `..`;
   - no `/`, `\` or NUL byte;
   - at most 255 bytes;
   - valid UTF-8;
   - not `.git` in any letter case.

   A failure answers `invalid_name` (400) with a message naming the rule.
4. Checks every segment of the request path, and of the parent's real path from `resolver.Resolve`, for `.git` in any letter case. A match answers `forbidden_path` (403). This is the same rule as saving (`hasGitSegment`), reused.

`\` is refused in names even on Linux, where it is legal, because the SPA, Windows users and the URL scheme would all treat it differently. Names with spaces, Unicode and leading dots are allowed; leading-dot files are common (`.env`, `.gitignore`).

Step 4 will reserve `.explorer` at the root; that rule belongs to step 4, not here.

### 3. The parent must be a real folder inside the root

For create and rename, the parent of the new name is resolved with `resolver.Resolve` (follows symlinks, must exist, must be a directory, must stay inside the root). A parent that is a symlink to another folder **inside** the root is allowed, as it is for browsing; `os.Root` then creates in that folder. Not a directory → `not_regular`; missing → `not_found`.

### 4. Existing names are refused, with one exception

Create and rename `Lstat` the target first and answer `exists` (409) if anything is there, including a dangling symlink. `O_EXCL` and `Mkdir` also fail if something appears in between; that failure is mapped to `exists` too.

Exception: a rename that changes only letter case (`notes.md` → `Notes.md`) on a case-insensitive filesystem finds "itself". When the target `Lstat` and the source `Lstat` are the same file (`os.SameFile`), the rename proceeds.

### 5. Delete confirmation is part of the API

`POST /api/delete` with JSON body `{"path": "...", "confirm": "..."}`. Both are normalised by decision 2's step 1 (trim slashes) and then compared byte-for-byte, case-sensitive. A mismatch answers `bad_request` (400) and nothing is touched. The SPA never sends a mismatch, so this is a guard against bugs and scripts, not a user-facing error.

*Alternatives rejected:* `DELETE /api/entry` (one resource, the HTTP method naming the action) and management verbs on `/raw/<path>`. The user chose flat action names to match `/api/tree` and `/api/meta`; a `POST` also avoids clients and proxies that drop a `DELETE` body. The `Origin` check covers it, as it does every method except `GET`/`HEAD`/`OPTIONS`.

### 6. Folder count stops at 1,000

`GET /api/count?path=<folder>` walks the folder with `fs.WalkDir` over `root.FS()` (does not follow symlinks), counting every entry that is not a directory, and stops at the 1,001st. Answer: `{"files": n, "capped": bool}` with `n ≤ 1000`; `capped` is true when it stopped early. Unreadable subfolders are skipped, not fatal. A file path answers `not_regular`. It is a write-mode endpoint: without `--write` it answers `read_only`, since only the delete dialog uses it.

### 7. One change at a time

The existing `saveMu` becomes the server's single write lock (renamed `writeMu`) and every create, rename, delete and save takes it. Throughput doesn't matter for a personal tool, and it removes races between two tabs.

### 8. Responses

| Endpoint | Body | Success |
|---|---|---|
| `POST /api/create` | `{"path": "notes/todo.md", "type": "file"}` | 201 `{"path": "notes/todo.md"}` |
| `POST /api/create` | `{"path": "notes/2027", "type": "folder"}` | 201 `{"path": "notes/2027"}` |
| `POST /api/rename` | `{"path": "notes/todo.md", "name": "done.md"}` | 200 `{"path": "notes/done.md"}` |
| `POST /api/delete` | `{"path": "notes/done.md", "confirm": "notes/done.md"}` | 204 |
| `GET /api/count?path=notes` | — | 200 `{"files": 12, "capped": false}` |

Bodies are JSON, at most 4 KB; anything else answers `bad_request`. Wrong method on a known route answers 405 `bad_request`.

Check order for every changing request, so tests can pin it:
1. `read_only` (in `ServeHTTP`, before the `Origin` check, as for `PUT /raw/`)
2. `Origin` check, then session (existing gate)
3. method, body shape
4. path syntax (`outside_root`, `forbidden_path` for root)
5. `.git` on the request path
6. name rules (`invalid_name`) for create and rename
7. parent resolution and the `.git` rule on its real path
8. delete: confirm match
9. under `writeMu`: existence checks (`not_found` / `exists`), then the change

### 9. SPA

- **Capabilities**: everything new renders only when `CapabilitiesProvider` reports `write: true`. With a password, capabilities already needs a session, so "write" implies "logged in".
- **+ button**: an icon button (`PlusIcon`, label "Add") placed directly before `SettingsMenu` in `Toolbar.tsx` (desktop) and the mobile `topbar` in `Layout.tsx`. It opens a modal dialog titled "Add to <folder>/" (the root shows "Add to /"). The target folder is the folder being listed, or the folder of the file being viewed. Not shown on git views (commits, status) or the login page.
- **Modal**: two large buttons, **New file** and **New folder**. Choosing one switches the modal to a name field with **Create** and **Cancel**. Errors (`exists`, `invalid_name`, …) show under the field; the field keeps the text.
- **After create**: a new folder opens its listing; a new file opens in the viewer. Listing and tree refresh.
- **⋯ menu**:
  - **Folder listing rows**: each row's link stays a link, and a sibling button (`MoreIcon`, label "Actions for <name>") opens a small menu with **Rename** and **Delete**. Making the button a sibling avoids a button nested inside a link.
  - **File viewer header**: the same button after Download. Hidden while the editor is open, so a file isn't renamed or deleted under unsaved changes.
  - The sidebar tree gets no menu.
  - Touch targets are at least 44px on phones.
- **Rename dialog**: name field pre-filled with the current name; for files the part before the last `.` is pre-selected. After success: if the renamed item is the one being viewed (or an ancestor of it), navigate to the new URL with `replace`. Listing and tree refresh.
- **Delete dialog**: says "Delete <name> permanently?" with the full relative path, and for a folder "contains N files" or "contains 1,000+ files" from `/api/count` ("counting…" meanwhile). A text field labelled "Type <path> to confirm"; **Delete** (danger style) is disabled until the field equals the path exactly. The request sends both. After success: if the deleted item is the one being viewed (or an ancestor), navigate to the nearest remaining parent folder. Listing and tree refresh.
- **Refresh**: the subagent picks the smallest mechanism that fits the existing data loading (e.g. a version counter in context that listing and tree depend on, bumped after each change). Expanded tree folders stay expanded.
- **Dialogs** reuse the existing `Dialog` pattern from `EditSession.tsx` (moved to a shared component): `role="dialog"`/`alertdialog`, `aria-modal`, Escape closes, focus goes into the field and returns to the opener on close.

## Risks / Trade-offs

- **`RemoveAll` on a huge folder** blocks the write lock for as long as it takes. Acceptable for a personal tool; the dialog shows the size first.
- **Partial delete**: if `RemoveAll` fails halfway (permission denied deep inside), some files are already gone. The response is the error, and the listing refresh shows what is left. The dialog text says deletion is permanent.
- **A file open in another tab's editor** can be renamed or deleted; that tab's save then answers `not_found` (rename/delete) or creates nothing. The save path already handles `not_found`.
- **Case-insensitive filesystems**: `exists` checks may find a differently-cased name; this is correct behaviour, and the case-only rename exception keeps renaming usable.
- **Umask** may make new files less permissive than 0644; that's the user's system setting.

## Migration Plan

No data to migrate. Without `--write`, nothing changes and the new routes answer `read_only`. Rollback is the previous binary.

## Open Questions

None. Choices made here that the user did not discuss explicitly are listed in the change's review message: the endpoint paths, `\` refused in names, the ⋯ menu hidden while editing, where the app navigates after each operation, and the count endpoint being write-mode only.
