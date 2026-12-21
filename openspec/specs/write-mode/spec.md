# write-mode Specification

## Purpose
Opt-in write access. Started with `--write`, explorer always requires a login (generating a password when `EXPLORER_PASSWORD` is not set) and lets a logged-in user save text files with `PUT /raw/<path>`. Defines the `--write` switch, `GET /api/capabilities`, the save checks and atomic replace, and the paths that can never be written, such as anything inside `.git/`.
## Requirements
### Requirement: Write mode is opt-in

The server SHALL allow changes to files only when the binary was started with `--write`. Without it, every request that would change a file SHALL answer HTTP 403 with error `read_only`, before any other check of that request's path or body, and the filesystem SHALL NOT be modified. With `--write`, a password SHALL always be configured (see the `access-control` capability), so every change requires a session.

#### Scenario: Save refused without --write

- **WHEN** the binary runs without `--write`
- **AND** a client sends `PUT /raw/notes.md` with a body and any `If-Match`
- **THEN** the response is HTTP 403 with error `read_only`
- **AND** `notes.md` is unchanged

#### Scenario: Save needs a session in write mode

- **WHEN** the binary runs with `--write`
- **AND** a client sends `PUT /raw/notes.md` without a session cookie
- **THEN** the response is HTTP 401 with error `unauthorized`
- **AND** `notes.md` is unchanged

### Requirement: Capabilities endpoint

The server SHALL expose `GET /api/capabilities`, answering `{"write": <bool>}` where `write` is true exactly when the binary was started with `--write`. The endpoint is under `/api/` and is therefore gated by the login when a password is configured.

#### Scenario: Read-only server

- **WHEN** the binary runs without `--write` and without a password
- **AND** a client requests `GET /api/capabilities`
- **THEN** the response is HTTP 200 with `{"write": false}`

#### Scenario: Write-mode server

- **WHEN** the binary runs with `--write`
- **AND** a logged-in client requests `GET /api/capabilities`
- **THEN** the response is HTTP 200 with `{"write": true}`

### Requirement: Saving a text file

In write mode, `PUT /raw/<path>` SHALL replace the whole content of an existing file with the request body. It SHALL apply these checks in order and answer the first that fails, without modifying anything:

1. The path resolves through the `path-resolver` capability to an existing regular file (its errors as for `GET`; a directory is `not_regular`).
2. Neither the request path nor the resolved path relative to the served root has a segment that names `.git` (see "Names and paths for file management") → HTTP 403 `forbidden_path`.
3. The current file's kind is `text` or `markdown` → otherwise HTTP 400 `bad_request`.
4. An `If-Match` header is present → otherwise HTTP 400 `bad_request`.
5. `If-Match` is `*` or equals the file's current `ETag` as `GET /raw/<path>` would send it → otherwise HTTP 412 `conflict`.
6. The body is at most 5 MB (5 × 1024 × 1024 bytes) → otherwise HTTP 413 `too_large`.
7. The body is valid UTF-8 → otherwise HTTP 400 `not_utf8`.

On success the server SHALL write the body to a new temporary file in the same directory, flush it to disk, give it the original file's permission bits, and rename it over the resolved path, so that readers see either the old or the new content and never a partial file. Any temporary file SHALL be removed when the save fails. The response SHALL be HTTP 200 with the new `ETag` header and a JSON body `{"size": <bytes>, "mtime": "<RFC 3339>"}`. Saves SHALL be processed one at a time. The `?ref=` parameter SHALL NOT be accepted on `PUT` (HTTP 400 `bad_request`).

#### Scenario: Successful save

- **WHEN** a logged-in client in write mode sends `PUT /raw/notes.md` with `If-Match` equal to the current ETag and a UTF-8 body
- **THEN** the response is HTTP 200 with a new `ETag`
- **AND** `GET /raw/notes.md` returns exactly the body that was sent
- **AND** the file's permission bits are unchanged

#### Scenario: File changed since it was opened

- **WHEN** the client's `If-Match` is an older ETag of `notes.md`
- **THEN** the response is HTTP 412 with error `conflict`
- **AND** the file keeps its current content

#### Scenario: Forced overwrite

- **WHEN** the client sends `If-Match: *`
- **THEN** the save succeeds whatever the current ETag is

#### Scenario: Missing If-Match

- **WHEN** the client sends `PUT /raw/notes.md` without `If-Match`
- **THEN** the response is HTTP 400 with error `bad_request`

#### Scenario: Inside .git

- **WHEN** the client sends `PUT /raw/.git/config` or `PUT /raw/.GIT/hooks/pre-commit`
- **THEN** the response is HTTP 403 with error `forbidden_path`
- **AND** nothing under `.git/` changes

#### Scenario: Symlink into .git

- **WHEN** `link.txt` is a symlink inside the root pointing at `.git/config`
- **AND** the client sends `PUT /raw/link.txt`
- **THEN** the response is HTTP 403 with error `forbidden_path`

#### Scenario: Symlink to an ordinary file

- **WHEN** `link.md` is a symlink inside the root pointing at `docs/real.md`
- **AND** the client saves `link.md`
- **THEN** `docs/real.md` has the new content
- **AND** `link.md` is still a symlink to it

#### Scenario: Not a text file

- **WHEN** the client sends `PUT /raw/logo.png`
- **THEN** the response is HTTP 400 with error `bad_request`

#### Scenario: Body too large

- **WHEN** the body is larger than 5 MB
- **THEN** the response is HTTP 413 with error `too_large`
- **AND** the file is unchanged and no temporary file remains

#### Scenario: Body not UTF-8

- **WHEN** the body contains the bytes `0xff 0xfe 0x00`
- **THEN** the response is HTTP 400 with error `not_utf8`

#### Scenario: Missing file

- **WHEN** the client sends `PUT /raw/does-not-exist.md`
- **THEN** the response is HTTP 404 with error `not_found`
- **AND** no file is created

#### Scenario: Cross-origin save

- **WHEN** a `PUT /raw/notes.md` arrives with an `Origin` naming another host
- **THEN** the response is HTTP 403 with error `forbidden_origin`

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
- any path with a segment that names `.git`, with `forbidden_path`;
- a parent folder whose real path (after following symlinks) contains a segment that names `.git`, with `forbidden_path`.

A segment names `.git` when, after removing the code points HFS+ ignores (U+200C–U+200F, U+202A–U+202E, U+206A–U+206F, U+FEFF), cutting it at the first `:` (a Windows stream) and removing trailing dots and spaces, it equals `.git` in any letter case, or is `git~` followed by one or more digits (a Windows 8.3 short name). These are the names that open `.git` on some supported file system; they are refused on every system, so the rules do not depend on where explorer runs.

A new name (the last segment of a create path, or the `name` of a rename) SHALL be refused with `invalid_name` when it is empty, `.` or `..`, contains `/`, `\` or a NUL byte, is longer than 255 bytes, is not valid UTF-8, or names `.git`. Names with spaces, non-ASCII letters and a leading dot SHALL be allowed.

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

`POST /api/create` with `{"path": "<rel>", "type": "file"}` SHALL create an empty regular file, and `POST /api/create` with `{"path": "<rel>", "type": "folder"}` SHALL create a folder, both inside an existing folder. Any other `type` SHALL answer `bad_request`. Uploading contents is not part of this endpoint; see the upload requirements. The parent SHALL be resolved like any other path (it may be a symlink to a folder inside the root); a missing parent SHALL answer `not_found` and a parent that is not a folder SHALL answer `not_regular`. If anything already exists at the path, including a dangling symlink, the server SHALL answer HTTP 409 `exists` and change nothing. Files SHALL be created with mode 0644 and folders with 0755, subject to the process umask. Success SHALL answer HTTP 201 with `{"path": "<rel>"}` in normalised form.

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

The server SHALL perform at most one change at a time: saves, creates, renames, deletes and the finishing of an upload SHALL each hold the same lock while they check that the entry exists or not and while they change the filesystem. Appending a chunk to an unfinished upload SHALL NOT hold that lock; it SHALL hold a lock of its own upload, so two requests for the same upload never write at once.

#### Scenario: Two creates of the same name

- **WHEN** two clients send `POST /api/create` with `{"path": "same.txt", "type": "file"}` at the same moment
- **THEN** exactly one answers HTTP 201
- **AND** the other answers HTTP 409 with error `exists`

#### Scenario: Upload finish and create of the same name

- **WHEN** an upload to `same.txt` finishes with `overwrite: false` at the same moment as a client sends `POST /api/create` with `{"path": "same.txt", "type": "file"}`
- **THEN** exactly one of them succeeds
- **AND** the other answers HTTP 409 with error `exists`

### Requirement: Upload is part of write mode

The server SHALL expose `POST /api/upload`, `PUT /api/upload/<id>`, `GET /api/upload/<id>`, `POST /api/upload/<id>/finish`, `POST /api/upload/<id>/cancel` and `GET /api/upload`. Without `--write`, every path at or under `/api/upload` SHALL answer HTTP 403 with error `read_only` before any other check, and nothing SHALL be written. With `--write`, they are under `/api/` and therefore require a session, and the changing requests SHALL pass the existing `Origin` check. `<id>` SHALL be 32 lowercase hex characters; any other shape SHALL answer `not_found`. A method other than the one listed for a route SHALL answer HTTP 405 with error `bad_request`. JSON bodies (start and finish) SHALL be at most 4 KB; a missing, oversized or malformed body, or a missing field, SHALL answer `bad_request`.

#### Scenario: Upload refused without --write

- **WHEN** the binary runs without `--write`
- **AND** a client sends `POST /api/upload` with `{"path": "a.bin", "size": 10}`
- **THEN** the response is HTTP 403 with error `read_only`
- **AND** no `.explorer` folder is created

#### Scenario: Upload needs a session

- **WHEN** the binary runs with `--write`
- **AND** a client sends `PUT /api/upload/<id>?offset=0` without a session cookie
- **THEN** the response is HTTP 401 with error `unauthorized`

#### Scenario: Chunk from another site

- **WHEN** a logged-in browser sends `PUT /api/upload/<id>?offset=0` with an `Origin` that does not match `Host`
- **THEN** the response is HTTP 403 with error `forbidden_origin`
- **AND** nothing is written

### Requirement: Starting an upload

`POST /api/upload` with `{"path": "<rel>", "size": <bytes>, "overwrite": <bool>}` SHALL start an upload of a file to `path`; `overwrite` is optional and defaults to false. `size` SHALL be an integer from 0 to 104857600 (100 MB): a larger value SHALL answer HTTP 413 `too_large`, a negative or missing one `bad_request`. The target SHALL pass the same path, name, `.git` and parent rules as `POST /api/create`, and the `.explorer` rule. If anything exists at the target and `overwrite` is false, the server SHALL answer HTTP 409 `exists`. If the existing entry is a folder or a symlink, the server SHALL answer `not_regular` whatever `overwrite` says. When 10 unfinished uploads already exist, the server SHALL answer HTTP 409 `conflict` with a message saying to finish or cancel one; the count and the creation SHALL happen under one lock, after expired uploads are removed. On success the server SHALL create the upload's data file and record and answer HTTP 201 with `{"id": "<id>", "received": 0}`. The id SHALL come from 16 bytes of `crypto/rand`.

#### Scenario: Start an upload

- **WHEN** a logged-in client sends `POST /api/upload` with `{"path": "photos/cat.jpg", "size": 3000000}` and `photos/` is a folder without `cat.jpg`
- **THEN** the response is HTTP 201 with an `id` of 32 hex characters and `received` 0
- **AND** `photos/cat.jpg` does not exist yet

#### Scenario: Too large

- **WHEN** a client starts an upload with `size` 104857601
- **THEN** the response is HTTP 413 with error `too_large`
- **AND** no upload is created

#### Scenario: Name taken, asked before sending

- **WHEN** `photos/cat.jpg` exists
- **AND** a client starts an upload to it without `overwrite`
- **THEN** the response is HTTP 409 with error `exists`
- **AND** with `"overwrite": true` the same request answers HTTP 201

#### Scenario: Eleventh unfinished upload

- **WHEN** 10 unfinished uploads exist
- **AND** a client starts another
- **THEN** the response is HTTP 409 with error `conflict`
- **AND** after one of them is cancelled, the same start answers HTTP 201

#### Scenario: Never over a folder

- **WHEN** `photos/` is a folder
- **AND** a client starts an upload to `photos` with `"overwrite": true`
- **THEN** the response is HTTP 400 with error `not_regular`

#### Scenario: Not into .git

- **WHEN** a client starts an upload to `.git/hooks/pre-commit`
- **THEN** the response is HTTP 403 with error `forbidden_path`

### Requirement: Sending chunks

`PUT /api/upload/<id>?offset=<n>` with a raw byte body SHALL write the body into the upload's data file at position `n` when `n` is at most the bytes already received, set the bytes received to the larger of the old value and `n` plus the body length, and answer HTTP 200 with `{"received": <bytes>}`. Sending a chunk again therefore succeeds and leaves the same bytes. A body longer than 8 MiB (8388608 bytes), by `Content-Length` or as read, SHALL answer HTTP 413 `too_large` and append nothing. An `offset` that is missing or not a non-negative integer SHALL answer `bad_request`; one larger than the bytes received SHALL answer HTTP 409 `conflict` and write nothing, so the data never has gaps. A chunk that would end past the upload's `size` SHALL answer `bad_request` and write nothing. The data file SHALL NOT be pre-sized; its size is the bytes received. An unknown or expired id SHALL answer `not_found`. The data SHALL be synced to disk before the response. When the connection drops during a chunk, the bytes that arrived SHALL be kept.

`GET /api/upload/<id>` SHALL answer HTTP 200 with `{"path": "<rel>", "size": <bytes>, "received": <bytes>}`, where `received` is the size of the data file.

#### Scenario: Chunks in order

- **WHEN** an upload of 10 bytes was started
- **AND** the client sends 6 bytes at offset 0, then 4 bytes at offset 6
- **THEN** the answers are `{"received": 6}` and `{"received": 10}`

#### Scenario: A repeated chunk is harmless

- **WHEN** 6 bytes have arrived
- **AND** the client sends the same 6 bytes at offset 0 again
- **THEN** the response is HTTP 200 with `{"received": 6}`
- **AND** the data file still holds those 6 bytes once

#### Scenario: A gap is refused

- **WHEN** 6 of 20 bytes have arrived
- **AND** the client sends 4 bytes at offset 10
- **THEN** the response is HTTP 409 with error `conflict`
- **AND** `received` stays 6

#### Scenario: Past the declared size

- **WHEN** an upload of 10 bytes has received 6
- **AND** the client sends 5 bytes at offset 6
- **THEN** the response is HTTP 400 with error `bad_request`
- **AND** `received` stays 6

#### Scenario: Resume after a drop

- **WHEN** the connection dropped while sending a chunk
- **THEN** `GET /api/upload/<id>` answers the bytes that arrived
- **AND** the client can continue at that offset

#### Scenario: Resume after a restart

- **WHEN** an upload has received 4 MiB and the server is restarted with `--write`
- **AND** the client logs in again and asks `GET /api/upload/<id>`
- **THEN** the answer has `received` 4194304

### Requirement: Finishing and cancelling an upload

`POST /api/upload/<id>/finish` with `{"overwrite": <bool>}` (`overwrite` optional, default false) SHALL answer HTTP 409 `conflict` when fewer than `size` bytes have arrived. Otherwise, holding the lock shared with saves and file management, it SHALL check the target again with the rules of the start request and its own `overwrite`: when the target now exists and `overwrite` is false it SHALL answer `exists` and keep the upload; a folder or symlink at the target SHALL answer `not_regular` and keep the upload. Then it SHALL move the data into place with a rename, so that readers of the target see either the previous file or the complete new one, and answer HTTP 200 with `{"path": "<rel>"}`. A new file SHALL get mode 0644 subject to the umask; a replaced file SHALL keep its permission bits. When the rename fails because the target is on another file system, the server SHALL copy the data into a temporary file in the target's folder, sync it, and rename that into place. After success the upload's data file and record SHALL be gone. Other failures SHALL keep the upload so the client can retry.

`POST /api/upload/<id>/cancel` SHALL remove the upload's data file and record and answer HTTP 204. An unknown id SHALL answer `not_found` for both.

#### Scenario: Finish a complete upload

- **WHEN** all 10 bytes of an upload to `notes/a.bin` have arrived
- **AND** the client sends `POST /api/upload/<id>/finish` with `{}`
- **THEN** the response is HTTP 200 with `{"path": "notes/a.bin"}`
- **AND** `notes/a.bin` holds the 10 bytes
- **AND** `GET /api/upload/<id>` answers `not_found`

#### Scenario: Finish too early

- **WHEN** 6 of 10 bytes have arrived
- **AND** the client asks to finish
- **THEN** the response is HTTP 409 with error `conflict`
- **AND** the target does not exist

#### Scenario: Name taken during the upload

- **WHEN** an upload to `a.bin` was started when `a.bin` did not exist
- **AND** another client creates `a.bin` before the finish
- **AND** the client finishes with `{"overwrite": false}`
- **THEN** the response is HTTP 409 with error `exists`
- **AND** finishing again with `{"overwrite": true}` replaces `a.bin` with the uploaded bytes

#### Scenario: Replace keeps permissions

- **WHEN** `run.sh` exists with mode 0755
- **AND** an upload to `run.sh` finishes with `{"overwrite": true}`
- **THEN** `run.sh` has the uploaded content and mode 0755

#### Scenario: Cancel

- **WHEN** a client sends `POST /api/upload/<id>/cancel`
- **THEN** the response is HTTP 204
- **AND** the upload's data file and record no longer exist

### Requirement: Listing unfinished uploads

`GET /api/upload` SHALL answer HTTP 200 with `{"uploads": [...]}`, one entry per unfinished upload with `id`, `path`, `size`, `received` and `updated` (the last time bytes arrived, RFC 3339), ordered by `updated`, most recent first. Expired uploads SHALL be removed before listing. When no store exists, the list SHALL be empty and no folder SHALL be created. The server SHALL NOT read the uploads' contents to answer.

#### Scenario: Two unfinished uploads

- **WHEN** an upload to `photos/trip.mp4` received bytes 3 hours ago and one to `docs/scan.pdf` 20 hours ago
- **THEN** `GET /api/upload` lists `photos/trip.mp4` first, then `docs/scan.pdf`, each with its size and received bytes

#### Scenario: No store yet

- **WHEN** the served folder has no `.explorer`
- **THEN** `GET /api/upload` answers `{"uploads": []}`
- **AND** `.explorer` still does not exist

### Requirement: Unfinished-upload store

Unfinished uploads SHALL be kept under `<served root>/.explorer/uploads/` as `<id>.part` (the bytes received) and `<id>.json` (the target path, size and start time). The store SHALL be created by the first upload start, never earlier and never without `--write`: `.explorer/` and `.explorer/uploads/` with mode 0700, and `.explorer/.gitignore` containing `*` and a newline, written only when missing. Data files SHALL have mode 0600. All of it SHALL be created through the `os.Root` of the served root. If `.explorer` or `.explorer/uploads` exists but is not a folder, or is a symlink, upload starts SHALL answer `internal_error` with a message naming it, and nothing SHALL be written.

#### Scenario: Store created on first upload

- **WHEN** the served folder has no `.explorer`
- **AND** a client starts its first upload
- **THEN** `.explorer/uploads/` exists with mode 0700
- **AND** `.explorer/.gitignore` contains `*`
- **AND** `git status` in the served folder does not list `.explorer`

#### Scenario: Symlinked store refused

- **WHEN** `.explorer` is a symlink to another folder
- **AND** a client starts an upload
- **THEN** the response is HTTP 500 with error `internal_error`
- **AND** nothing is written in the symlink's target

### Requirement: Unfinished uploads expire

An unfinished upload whose data file has not changed for 24 hours SHALL be removed, data file and record. The server SHALL check when it starts with `--write` and then every hour while running, only when `.explorer/uploads/` exists, and SHALL stop checking on shutdown. It SHALL NOT remove an upload while a chunk is being appended to it. Files in `.explorer/uploads/` that are not part of a complete pair SHALL be removed by the same 24-hour rule. The folders `.explorer/` and `.explorer/uploads/` and `.explorer/.gitignore` SHALL be kept when no upload is left.

#### Scenario: Abandoned upload removed

- **WHEN** an upload's data file was last changed 25 hours ago
- **AND** the expiry check runs
- **THEN** its data file and record are removed
- **AND** `GET /api/upload/<id>` answers `not_found`

#### Scenario: Slow upload kept

- **WHEN** an upload started 30 hours ago received a chunk 1 hour ago
- **AND** the expiry check runs
- **THEN** the upload is kept

