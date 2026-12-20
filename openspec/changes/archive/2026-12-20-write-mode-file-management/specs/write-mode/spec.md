## ADDED Requirements

### Requirement: File management is part of write mode

The server SHALL expose `POST /api/create`, `POST /api/rename`, `POST /api/delete` and `GET /api/count`, next to the existing flat endpoints (`/api/tree`, `/api/meta`). Without `--write`, each of them SHALL answer HTTP 403 with error `read_only` before any other check, and the filesystem SHALL NOT be modified. With `--write`, they are under `/api/` and therefore require a session. Changing requests SHALL pass the existing `Origin` check. Request bodies SHALL be JSON of at most 4 KB; a missing, oversized or malformed body, or a missing field, SHALL answer `bad_request`. A method other than the one listed for a route SHALL answer HTTP 405 with error `bad_request`.

#### Scenario: Create refused without --write

- **WHEN** the binary runs without `--write`
- **AND** a client sends `POST /api/create` with `{"path": "new.txt", "type": "file"}`
- **THEN** the response is HTTP 403 with error `read_only`
- **AND** `new.txt` does not exist

#### Scenario: Delete needs a session

- **WHEN** the binary runs with `--write`
- **AND** a client sends `POST /api/delete` without a session cookie
- **THEN** the response is HTTP 401 with error `unauthorized`
- **AND** nothing is deleted

#### Scenario: Delete from another site

- **WHEN** a logged-in browser sends `POST /api/delete` with an `Origin` that does not match `Host`
- **THEN** the response is HTTP 403 with error `forbidden_origin`
- **AND** nothing is deleted

### Requirement: Names and paths for file management

Every file-management request SHALL name entries by a slash-separated path relative to the served root; leading and trailing `/` SHALL be ignored. The server SHALL refuse, before touching the filesystem:

- an absolute path, or any segment that is empty, `.` or `..`, with `outside_root`;
- the served root itself as the entry to rename or delete, with `forbidden_path`;
- any path with a segment equal to `.git` in any letter case, with `forbidden_path`;
- a parent folder whose real path (after following symlinks) contains a `.git` segment, with `forbidden_path`.

A new name (the last segment of a create path, or the `name` of a rename) SHALL be refused with `invalid_name` when it is empty, `.` or `..`, contains `/`, `\` or a NUL byte, is longer than 255 bytes, is not valid UTF-8, or equals `.git` in any letter case. Names with spaces, non-ASCII letters and a leading dot SHALL be allowed.

All changes SHALL be made through an `os.Root` opened at the served root, so no path component, symlink or concurrent change can make the server create, rename or delete anything outside the served root.

#### Scenario: Traversal refused

- **WHEN** a client sends `POST /api/create` with `{"path": "../escape", "type": "folder"}`
- **THEN** the response is HTTP 400 with error `outside_root`
- **AND** no folder is created anywhere

#### Scenario: Name with a slash

- **WHEN** a client sends `POST /api/rename` with `{"path": "a.txt", "name": "sub/b.txt"}`
- **THEN** the response is HTTP 400 with error `invalid_name`
- **AND** `a.txt` is unchanged

#### Scenario: Renaming to .git refused

- **WHEN** a client sends `POST /api/rename` with `{"path": "sub/old", "name": ".Git"}`
- **THEN** the response is HTTP 400 with error `invalid_name`
- **AND** `sub/old` is unchanged

#### Scenario: Nothing inside .git

- **WHEN** a client sends `POST /api/create` with `{"path": ".git/hooks/pre-commit", "type": "file"}`
- **THEN** the response is HTTP 403 with error `forbidden_path`

#### Scenario: Symlink into .git as parent

- **WHEN** `hooks` is a symlink to `.git/hooks`
- **AND** a client sends `POST /api/create` with `{"path": "hooks/post-merge", "type": "file"}`
- **THEN** the response is HTTP 403 with error `forbidden_path`
- **AND** no file is created

#### Scenario: Symlink leading outside as parent

- **WHEN** `out` is a symlink to a folder outside the served root
- **AND** a client sends `POST /api/create` with `{"path": "out/x.txt", "type": "file"}`
- **THEN** the response is HTTP 400 with error `outside_root`
- **AND** no file is created outside the served root

### Requirement: Creating files and folders

`POST /api/create` with `{"path": "<rel>", "type": "file"}` SHALL create an empty regular file, and `POST /api/create` with `{"path": "<rel>", "type": "folder"}` SHALL create a folder, both inside an existing folder. Any other `type` SHALL answer `bad_request`. Uploading contents is not part of this endpoint; upload gets its own endpoints in a later step. The parent SHALL be resolved like any other path (it may be a symlink to a folder inside the root); a missing parent SHALL answer `not_found` and a parent that is not a folder SHALL answer `not_regular`. If anything already exists at the path, including a dangling symlink, the server SHALL answer HTTP 409 `exists` and change nothing. Files SHALL be created with mode 0644 and folders with 0755, subject to the process umask. Success SHALL answer HTTP 201 with `{"path": "<rel>"}` in normalised form.

#### Scenario: New file

- **WHEN** a logged-in client sends `POST /api/create` with `{"path": "notes/todo.md", "type": "file"}` and `notes/` is a folder
- **THEN** the response is HTTP 201 with `{"path": "notes/todo.md"}`
- **AND** `notes/todo.md` is an empty regular file

#### Scenario: New folder

- **WHEN** a logged-in client sends `POST /api/create` with `{"path": "notes/2027/", "type": "folder"}`
- **THEN** the response is HTTP 201 with `{"path": "notes/2027"}`
- **AND** `notes/2027` is a folder

#### Scenario: Name already taken

- **WHEN** `notes/todo.md` exists
- **AND** a client sends `POST /api/create` with `{"path": "notes/todo.md", "type": "folder"}`
- **THEN** the response is HTTP 409 with error `exists`

#### Scenario: Parent missing

- **WHEN** `drafts/` does not exist
- **AND** a client sends `POST /api/create` with `{"path": "drafts/a.md", "type": "file"}`
- **THEN** the response is HTTP 404 with error `not_found`
- **AND** `drafts/` is not created

### Requirement: Renaming

`POST /api/rename` with `{"path": "<rel>", "name": "<new name>"}` SHALL rename the entry to the new name in the same folder, and answer HTTP 200 with `{"path": "<new rel>"}`. It SHALL act on the entry itself: renaming a symlink renames the link, not its target. A missing entry SHALL answer `not_found`. If anything already exists with the new name, the server SHALL answer `exists` and change nothing, except when that existing entry is the same file as the source (a change of letter case on a case-insensitive filesystem), which SHALL proceed. Renaming to the same name SHALL succeed without change.

#### Scenario: Rename a file

- **WHEN** a client sends `POST /api/rename` with `{"path": "notes/todo.md", "name": "done.md"}`
- **THEN** the response is HTTP 200 with `{"path": "notes/done.md"}`
- **AND** `notes/done.md` has the old contents and `notes/todo.md` no longer exists

#### Scenario: Rename a symlink

- **WHEN** `link` is a symlink to `target.txt`
- **AND** a client renames `link` to `link2`
- **THEN** `link2` is a symlink to `target.txt`
- **AND** `target.txt` is unchanged

#### Scenario: Target name taken

- **WHEN** both `a.txt` and `b.txt` exist
- **AND** a client renames `a.txt` to `b.txt`
- **THEN** the response is HTTP 409 with error `exists`
- **AND** both files are unchanged

#### Scenario: Renaming the root

- **WHEN** a client sends `POST /api/rename` with `{"path": "", "name": "x"}`
- **THEN** the response is HTTP 403 with error `forbidden_path`

### Requirement: Deleting

`POST /api/delete` with `{"path": "<rel>", "confirm": "<rel>"}` SHALL permanently delete the entry: a file or symlink is removed (a symlink's target is never touched), and a folder is removed with everything inside it. After removing leading and trailing `/` from both, `confirm` SHALL equal `path` byte for byte; otherwise the server SHALL answer `bad_request` and delete nothing. A missing entry SHALL answer `not_found`. Success SHALL answer HTTP 204. If deleting a folder fails partway, the response SHALL be the error, and what was already removed stays removed.

#### Scenario: Delete a file

- **WHEN** a client sends `POST /api/delete` with `{"path": "notes/done.md", "confirm": "notes/done.md"}`
- **THEN** the response is HTTP 204
- **AND** `notes/done.md` no longer exists

#### Scenario: Confirmation does not match

- **WHEN** a client sends `POST /api/delete` with `{"path": "notes/done.md", "confirm": "done.md"}`
- **THEN** the response is HTTP 400 with error `bad_request`
- **AND** `notes/done.md` still exists

#### Scenario: Confirmation in a different case

- **WHEN** a client sends `POST /api/delete` with `{"path": "Notes", "confirm": "notes"}`
- **THEN** the response is HTTP 400 with error `bad_request`
- **AND** nothing is deleted

#### Scenario: Delete a folder

- **WHEN** `old/` contains files and subfolders
- **AND** a client sends `POST /api/delete` with `{"path": "old", "confirm": "old/"}`
- **THEN** the response is HTTP 204
- **AND** `old/` and everything inside it no longer exist

#### Scenario: Delete a symlink to a folder

- **WHEN** `link` is a symlink to the folder `data/`
- **AND** a client deletes `link` with a matching confirmation
- **THEN** `link` no longer exists
- **AND** `data/` and its contents are unchanged

#### Scenario: Delete .git refused

- **WHEN** a client sends `POST /api/delete` with `{"path": ".git", "confirm": ".git"}`
- **THEN** the response is HTTP 403 with error `forbidden_path`

### Requirement: Folder file count

`GET /api/count?path=<folder>` SHALL count the entries inside the folder, at any depth, that are not folders, without following symlinks, and stop after 1,000. It SHALL answer HTTP 200 with `{"files": <n>, "capped": <bool>}` where `n` is at most 1000 and `capped` is true when more than 1,000 exist. Subfolders that cannot be read SHALL be skipped. A path that is a file SHALL answer `not_regular`.

#### Scenario: Small folder

- **WHEN** `notes/` contains 3 files and a subfolder with 2 files
- **THEN** `GET /api/count?path=notes` answers `{"files": 5, "capped": false}`

#### Scenario: Large folder

- **WHEN** `big/` contains 5,000 files
- **THEN** `GET /api/count?path=big` answers `{"files": 1000, "capped": true}`

### Requirement: One change at a time

The server SHALL perform at most one change at a time: saves, creates, renames and deletes SHALL each hold the same lock while they check that the entry exists or not and while they change the filesystem.

#### Scenario: Two creates of the same name

- **WHEN** two clients send `POST /api/create` with `{"path": "same.txt", "type": "file"}` at the same moment
- **THEN** exactly one answers HTTP 201
- **AND** the other answers HTTP 409 with error `exists`
