## Context

Steps 1–3 of the write-mode roadmap are done: password login, `--write` with a CodeMirror editor (`PUT /raw/<path>`), and file management (`POST /api/create`, `/api/rename`, `/api/delete`, `GET /api/count`) in `internal/server/fsops.go`. Every change to the filesystem goes through one `*os.Root` opened at the served root (`s.fsRoot`) and takes the single `writeMu`. The SPA has a **+** button and an "Add to <folder>/" modal in `web/src/components/fsops/`, and a `RefreshContext` that makes the listing and the tree re-fetch.

The roadmap fixed these decisions for upload: up to 100 MB, resumable, unfinished uploads under `<served dir>/.explorer/uploads/` deleted after one day, `.explorer/.gitignore` containing `*`, `.explorer/` hidden and refused, one file per upload from the **+** modal, ask before overwriting, flat endpoints under `/api/upload`.

## Goals / Non-Goals

**Goals:**

- Upload one file of up to 100 MB from a phone or desktop browser into the folder being viewed.
- Survive dropped connections, a page reload and a server restart without re-sending what already arrived.
- Never leave a half-written file at the target name, and never write outside the served folder or into `.git`.
- Ask before replacing an existing file, before sending any bytes.

**Non-Goals:**

- Several files at once, folders, drag-and-drop (roadmap: later).
- Checksums of the uploaded content. TCP and the offset protocol protect against lost or repeated chunks; the user can compare sizes.
- A total-size quota. Instead, at most 10 unfinished uploads may exist at once (decision 10), which bounds leftovers to about 1 GB until the one-day expiry removes them.
- Uploading through `/api/create`, which keeps making only empty files and folders.

## Decisions

### 1. The protocol: start, chunks at an offset, finish

```
POST /api/upload            {path, size, overwrite}  → 201 {id, received: 0}
PUT  /api/upload/<id>?offset=N   <bytes>             → 200 {received}
GET  /api/upload/<id>                                → 200 {path, size, received}
POST /api/upload/<id>/finish {overwrite}             → 200 {path}
POST /api/upload/<id>/cancel                         → 204
GET  /api/upload                                     → 200 {uploads: [...]}  (decision 10)
```

- Each chunk is written at its `offset`. The rule is `offset ≤ received`: the chunk is written there, and `received` becomes `max(received, offset + length)`. A repeated chunk (the response was lost, the client sent it again) overwrites the same bytes with the same bytes and succeeds, so the client never has to recover from a lost response. An `offset` beyond `received` would leave a gap and is refused with HTTP 409 `conflict`; the client asks `GET` and continues from the server's number. Because there are never gaps, `received` is still simply the data file's size.
- The data file is not pre-sized to `size`. Go's standard library cannot reserve disk space on every OS (`Truncate` makes a sparse file on Linux and macOS, and `fallocate` is Linux-only), and a pre-sized file would need `received` stored separately.
- A chunk may be at most 8 MiB, and may not run past `size` (`bad_request`). The SPA sends 4 MiB chunks: large enough that 100 MB is 25 requests, small enough that a drop on a phone loses little.
- The chunk body is raw bytes (`application/octet-stream`), not multipart, so the server streams it straight into the data file.
- `finish` requires `received == size`, otherwise `conflict`.

Alternatives considered:
- **tus protocol**: a full standard with extensions and headers we don't need; the SPA would need a client library. The five endpoints above are the part of it we use.
- **One request with `Range`/`Content-Range`**: browsers cannot resume a single `fetch` body after a drop, so the client has to split the file anyway.
- **Parallel chunks (any offset, with a record of which ranges arrived)**: one connection already fills a home Wi-Fi link, browsers allow only about six connections per host over plain HTTP/1.1, and it needs range bookkeeping and a "complete?" check. Not now. A client that sends chunks in parallel still cannot corrupt anything: chunks past `received` are refused with `conflict` and it falls back to sending in order. If it is ever wanted, the record gains a list of received ranges and `finish` checks they cover `size`; the endpoints stay the same.

### 2. Ask about an existing name at the start and at the finish

The roadmap had `finish` answer `exists`. Asking only then means a phone user sends 100 MB and is then asked whether to replace. So `POST /api/upload` already refuses a taken name with `exists` unless `overwrite` is true; the SPA asks "Replace <name>?" and starts again with `overwrite: true`.

The name can be taken *during* the upload (another tab, another program). `finish` therefore checks again: if the target exists now and its own `overwrite` is false, it answers `exists` and keeps the upload, so the SPA asks and calls `finish` again with `overwrite: true`. The start's `overwrite` is only a promise for the start check; the finish decides on its own flag, because the user may have agreed to replace a different file than the one there now.

### 3. Overwrite replaces only a regular file

With `overwrite`, an existing regular file is replaced; it keeps its permission bits (as a save does). An existing folder answers `not_regular`, whatever `overwrite` says, so an upload can never remove a folder. An existing symlink also answers `not_regular`: replacing it would silently turn a link into a file, and writing through it would change a file somewhere else.

### 4. The store: a data file and a JSON record per upload, on disk

```
<served dir>/.explorer/
  .gitignore            "*"
  uploads/
    <id>.part           the bytes received so far
    <id>.json           {"path": "...", "size": N, "created": "..."}
```

- `received` is the size of `<id>.part`; there is no counter that can drift from the file.
- Keeping the record on disk (not in memory) means an upload continues after the server restarts, which in write mode with a generated password is common: the user restarts, logs in again, picks the file, and it continues.
- `<id>` is 16 random bytes in hex, from `crypto/rand`. It is not a secret (every request still needs a session), but it must not be guessable or collide.
- Everything is created through `s.fsRoot` (`Mkdir`, `OpenFile`), like every other change, so a symlink at `.explorer` cannot redirect uploads outside the root. If `.explorer` or `.explorer/uploads` exists but is not a real folder (a file or a symlink, checked with `Lstat`), uploads answer `internal_error` with a message naming it, and nothing is written.
- `.explorer/` and `uploads/` are created with mode 0700 and the data files with 0600: unfinished uploads are private to the user running explorer. `.gitignore` is written once, if missing, with mode 0644.
- The record's `path` is the normalised target path from the start request. A `GET` answers it, so the SPA can check that a remembered id still belongs to the same target.

Alternative considered: the system temp folder. It is often a different filesystem (so the final move becomes a copy) and is cleared on reboot; the roadmap chose `.explorer/` for both reasons.

### 5. Finishing: rename into place under the lock

`finish` takes `writeMu`, re-checks the target (path rules, parent, `exists`/`overwrite`, decision 3), sets the permission bits (0644 for a new file, the old file's for an overwrite), and renames `<id>.part` onto the target with `s.fsRoot.Rename`. A rename is atomic on one filesystem, so readers see either the old file or the whole new one. The record is then removed.

If the rename fails with `EXDEV` (the target folder is a different filesystem mounted inside the served folder), the server copies the data into a temporary file next to the target (`.<name>.explorer-<random>.tmp`, the same pattern as saves), fsyncs it, and renames that into place; then removes the data file. Any other failure keeps the upload so the user can retry `finish`.

Chunk appends do **not** take `writeMu`: a 4 MiB chunk over slow Wi-Fi can take seconds, and saves and renames must not wait for it. Instead each upload has its own lock, so two requests for the same id never write at once; the second waits and then sees the new `received`.

### 6. Expiry: one day without progress

An unfinished upload is removed (data file and record) when its data file has not changed for 24 hours. The data file's modification time is the "last progress" clock, so a slow upload that keeps sending is never removed. The sweep runs once when the server starts in write mode and then every hour, and only if `.explorer/uploads/` exists. It takes the upload's own lock before deleting, so it cannot remove a file a chunk is being written to. Stray files in `uploads/` that are not a `.part`/`.json` pair are removed by the same rule. The sweep stops when the server shuts down.

A request for an expired or unknown id answers `not_found`; the SPA then starts a new upload.

### 7. `.explorer/` is reserved in every mode

The rule applies to the first path segment `.explorer`, compared case-insensitively (as `.git` is, because macOS and Windows file systems ignore case), and to any path whose real path, after following symlinks, is at or inside `<root>/.explorer`:

| Endpoint | Effect |
|---|---|
| `GET /api/tree?path=` (root) | `.explorer` is left out of the listing |
| `/api/tree`, `/api/meta`, `GET /raw/` | `forbidden_path` (403) |
| `PUT /raw/`, create, rename, delete, count | `forbidden_path` |
| upload target | `forbidden_path` |
| `?ref=` views of a commit | unaffected: they read git objects, not the folder |

It applies without `--write` too. A read-only server never creates the folder, but it may serve a folder that a write-mode run filled: those unfinished uploads must not be readable by people who could not upload them. It also keeps one rule instead of two. A user's own unrelated `.explorer` folder would be hidden; that is an accepted cost of a reserved name, and the README says so.

Git sees nothing either, because `.explorer/.gitignore` contains `*`, which ignores the folder and the `.gitignore` itself, without touching the user's own `.gitignore`.

### 8. Check order

Like step 3, cheap checks that need no filesystem come first, and nothing touches the disk before the request is known to be allowed:

1. `read_only` without `--write` (in `ServeHTTP`, before the `Origin` check);
2. `Origin` (non-`GET`), then session (both existing gates);
3. method and route shape; JSON body (at most 4 KB) for start and finish;
4. start: `size` between 0 and 100 MB (`too_large` above, `bad_request` if negative or missing); target path syntax, `.git` and `.explorer` on the request path, name rules on the last segment, parent resolution (+ `.git`/`.explorer` on its real path), `exists`/`not_regular` unless `overwrite`; then, under the store's lock, refuse an 11th unfinished upload with `conflict`, and create the store and the upload;
5. chunk: unknown id → `not_found`; `Content-Length` over 8 MiB → `too_large`; then under the upload's lock: `offset` > `received` → `conflict`; `offset + length` > `size` → `bad_request`; write at `offset` and fsync;
6. finish: unknown id → `not_found`; `received` ≠ `size` → `conflict`; then under `writeMu` decision 5.

A chunk whose body is shorter than `Content-Length` (the connection dropped mid-chunk) keeps the bytes that arrived; `received` is simply smaller and the client resumes from it. Because appends are fsync'ed, `received` after a crash is never more than what is on disk.

### 9. SPA: the upload panel and resuming

- **Upload file** in the **+** modal opens a hidden `<input type="file">` (no `multiple`). Choosing a file switches the modal to the upload panel: name, size, progress bar with percentage and "12.0 MB of 48.3 MB", and **Cancel**.
- A file over 100 MB is refused in the browser with a message, without a request.
- The chunk loop sends 4 MiB slices with `fetch` (so it goes through `rawFetch` and its `unauthorized` handling). After a network error or a 5xx it waits 1 s, 2 s, then 4 s, asking `GET` for the true `received` before each retry; after three failures it shows "Upload paused — connection lost" and **Resume**. A `conflict` on a chunk is not an error: it asks `GET` and continues.
- **Resuming after a reload**: when an upload starts, the SPA stores `{id}` in `localStorage["explorer.uploads"]` under a key made of the target path, size and the file's `lastModified`. When the user later picks a file with the same key, the SPA asks `GET /api/upload/<id>`; if it answers with the same path and size, it continues from `received`, otherwise (or on `not_found`) it starts a new upload. The entry is removed on finish, cancel and `not_found`. The browser cannot reopen the file by itself after a reload; the user has to pick it again, and the panel says so.
- **Existing name**: on `exists` from start or finish, the panel asks "<name> already exists in <folder>/. Replace it?" with **Replace** and **Cancel**. **Cancel** after a finish-time `exists` cancels the upload.
- While bytes are being sent, Escape and clicking outside do not close the modal, and the browser's `beforeunload` warning is on. **Cancel** asks no question while uploading; it stops the loop and calls `cancel`.
- On success: the modal closes, `RefreshContext` bumps, and the SPA navigates to `/view/<path>`.

### 10. At most 10 unfinished uploads

A start is refused with HTTP 409 `conflict` and the message "too many unfinished uploads (10); finish or cancel one" when 10 records already exist in `.explorer/uploads/`. The count and the creation happen under one store lock, so two starts cannot both become the 10th. Expired uploads are removed before counting. Finished and cancelled uploads free their place at once. `GET /api/upload` lists the unfinished uploads, most recent progress first, as `{"uploads": [{"id", "path", "size", "received", "updated"}]}`, where `updated` is the data file's modification time (RFC 3339). Expired uploads are removed before listing. It reads only the records and the data files' sizes, never their contents.

When a start is refused by the cap, the SPA does not show a bare error. The upload panel turns into a list of the unfinished uploads so the user can make room (see decision 12). Finishing one is done the usual way: pick that file again in its folder and it continues.

Alternatives considered: dropping the oldest automatically (can delete an upload the user meant to resume, without asking), and refusing with only a message (the user cannot see uploads started on another device, so they would be stuck until the expiry).

### 11. Cleanup and the folder itself

| When | What is removed |
|---|---|
| finish | the data file is moved into place, the record deleted |
| cancel | the data file and the record |
| start with `--write`, then hourly | uploads with no new bytes for 24 hours, stray files |

`.explorer/`, `uploads/` and `.gitignore` are kept even when no upload is left, so the next upload does not recreate them and the folder is never removed while a request is creating something inside it.

### 12. The "Too many unfinished uploads" view

It replaces the upload panel's content inside the same modal, so focus and the modal stay put:

```
 ┌─ Too many unfinished uploads ──────────────── ✕ ┐
 │ Discard one to upload cat.jpg. To finish one,   │
 │ upload that file again into its folder.         │
 │                                                 │
 │ ┌─────────────────────────────────────────────┐ │
 │ │ trip.mp4                          [Discard] │ │
 │ │ photos/2026/                                │ │
 │ │ ▓▓▓▓▓▓▓░░░░░░░  38.0 of 92.4 MB · 3 h ago    │ │
 │ ├─────────────────────────────────────────────┤ │
 │ │ scan-of-a-very-long-docum…pdf     [Discard] │ │
 │ │ docs/                                       │ │
 │ │ ▓░░░░░░░░░░░░░   2.1 of 18.0 MB · 20 h ago   │ │
 │ └─────────────────────────────────────────────┘ │
 │                            [Close]  [Upload]    │
 └─────────────────────────────────────────────────┘
```

- Each row: file name on the first line (bold, truncated in the middle so the extension stays visible, full path in a tooltip and the accessible name), the folder on the second line in muted text (`/` for the served root), then a thin progress bar with "received of size" and the relative time of the last progress (absolute time in a tooltip). **Discard** sits on the right of the first line, secondary style (not the red danger style: the data is a partial copy, the original is still on the user's device).
- The list scrolls inside the dialog when it is taller than the space (at most about 60% of the viewport height), so **Close** and **Upload** stay visible. On phones (below 768px) the dialog is full width with 16px margins, rows keep the same three lines, and every button is at least 44px tall.
- **Discard** cancels that upload at once, without a second question; the row is removed, and focus moves to the next row's **Discard** (or to **Upload** when none is left). A failure shows a short message in that row and keeps it.
- **Upload** is disabled while 10 remain, and enabled as soon as one is discarded; it starts the chosen file's upload again in the same panel. **Close** (and Escape, ✕) closes the dialog without uploading.
- The list is fetched when the view opens; while loading, the area shows "Loading unfinished uploads…"; an empty list (someone else made room) starts the upload directly.
- Uses the existing dialog, button and token styles (light and dark), no new colours. Timing and sizes use the same formatting as the folder listing.

## Risks / Trade-offs

- [The served folder must be writable for `.explorer/`] → It already must be for saves and file management; the error names the folder when it is not.
- [`.explorer` is hidden even when it is the user's own folder] → Documented in the README; the name is unusual enough to rarely collide.
- [100 MB of unfinished data per abandoned upload, for a day] → Only logged-in users can start one; the sweep removes them; the server's disk is the user's own.
- [Resume matches files by path, size and `lastModified`, not content] → A different file with the same size and timestamp would be appended to the old bytes. This needs the user to replace the file on their device between attempts with one of identical size and timestamp; accepted for now, and the record's path and size must still match.
- [Leftover uploads after explorer stops] → Expiry only runs while explorer runs with `--write`; leftovers wait for the next such run. `.explorer/` itself is kept even when empty (decided), so a served folder keeps an empty `.explorer/` after its first upload.
- [A long chunk blocks other chunks of the same upload] → Only the same upload; saves, other uploads and file management continue.
- [Copy fallback for `EXDEV` briefly needs twice the space] → Only for a mount inside the served folder, rare in practice.

## Migration Plan

Nothing to migrate. Without `--write`, the only visible change is that a folder named `.explorer` at the served root is hidden. Rollback is the previous binary; a leftover `.explorer/` folder is ignored by git and can be deleted by hand.

## Open Questions

None.
