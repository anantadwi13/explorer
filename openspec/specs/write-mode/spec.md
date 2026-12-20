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
2. Neither the request path nor the resolved path relative to the served root has a segment equal to `.git`, compared case-insensitively → HTTP 403 `forbidden_path`.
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

