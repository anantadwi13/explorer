## Why

Write mode can now edit, create, rename and delete, but it cannot bring a file in from outside: a photo from the phone, a PDF from the laptop. This is step 4, the last step of the write-mode roadmap (`openspec/ROADMAP.md`). Files can be up to 100 MB and are often sent from a phone over Wi-Fi, where connections drop, so an upload must be able to continue where it stopped instead of starting over.

## What Changes

- **Resumable upload API** in the flat style of step 3:
  - `POST /api/upload` `{path, size, overwrite}` starts an upload and answers `{id, received}`;
  - `PUT /api/upload/<id>?offset=N` writes one chunk (at most 8 MiB) at that position and answers `{received}`; sending a chunk again is harmless, and a gap is refused;
  - `GET /api/upload/<id>` answers `{path, size, received}`, to resume after a drop or a reload;
  - `POST /api/upload/<id>/finish` `{overwrite}` moves the finished file into place and answers `{path}`;
  - `POST /api/upload/<id>/cancel` throws the unfinished upload away;
  - `GET /api/upload` lists the unfinished uploads, so the user can make room when the cap is reached.
- **Limits and rules**:
  - up to 100 MB per file, one file per upload, at most 10 unfinished uploads at once;
  - the target goes through the same path and name rules as `POST /api/create` (never `.git`, never outside the served folder, the parent must be an existing folder);
  - an existing name is refused with `exists` unless the request says `overwrite`; the server checks at the start (so the app can ask *before* sending anything) and again at the finish;
  - overwriting replaces only a regular file, keeps its permission bits, and swaps it in one rename, so a reader never sees half a file.
- **Unfinished uploads** live in `<served dir>/.explorer/uploads/` as a data file plus a small JSON record, so an upload survives a reload and a server restart. They are deleted after one day without progress. `.explorer/` is created on the first upload only, with a `.explorer/.gitignore` containing `*`.
- **The reserved `.explorer/` folder** at the served root is hidden from listings and refused (`forbidden_path`) by `/api/meta`, `/raw/`, saving, create, rename, delete, count and as an upload target, in every mode.
- **SPA**:
  - the **+** modal gains **Upload file**, which opens the device's file picker;
  - an upload panel shows the file name, a progress bar, bytes sent and **Cancel**; it retries automatically after a dropped connection and offers **Resume** when retries run out;
  - an existing name asks "Replace <name>?" with **Replace** and **Cancel**, before any bytes are sent;
  - after a reload, picking the same file into the same folder continues from where it stopped;
  - closing the tab during an upload shows the browser's leave warning;
  - at the cap of 10, a "Too many unfinished uploads" view lists them with **Discard**, then uploads the chosen file;
  - when it finishes, the listing and the tree update and the uploaded file opens.
- Without `--write`, every upload endpoint answers `read_only` and nothing visible changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `write-mode`: adds the upload endpoints, the unfinished-upload store and its expiry; uploading becomes one of the changes that take turns.
- `http-api`: adds the reserved `.explorer/` folder, hidden from listings and refused by every endpoint that reads or writes the working tree.
- `web-ui`: adds **Upload file** to the **+** modal and the upload panel.

## Impact

- **Go**: new `internal/server/upload.go` (handlers, store, expiry sweep) using the server's `*os.Root`; `routes.go`; `server.go` (`read_only` short-circuit for `/api/upload…`, sweep started and stopped with the server); `api.go` / `write.go` / `fsops.go` (the `.explorer` rule). No new dependencies.
- **SPA**: `web/src/components/fsops/` (upload panel, chunk loop, resume state in `localStorage`), `web/src/api/fsops.ts`.
- **Docs**: README write-mode section (upload, the `.explorer/` folder), CLAUDE.md, the three specs above, roadmap marked done.
- **Tests**: Go tests for each endpoint, resume, restart, expiry, `.explorer` hiding and the overwrite race; SPA unit tests for the panel and the chunk loop; e2e uploading into a temporary copy of a fixture folder, including a resumed upload.
- **Demo GIFs**: the demo runs read-only, so no visible change is expected; the task checks it.
