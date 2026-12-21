## ADDED Requirements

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

## MODIFIED Requirements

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
