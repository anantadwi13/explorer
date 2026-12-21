## 1. Reserved `.explorer` folder (server)

- [x] 1.1 Add a helper `isReservedPath(rel)` (first segment `.explorer`, case-insensitive) next to `hasGitSegment`, plus a real-path check (resolved path at or inside `<root>/.explorer`)
- [x] 1.2 Leave `.explorer` out of `GET /api/tree` for the served root; answer `forbidden_path` from `/api/tree`, `/api/meta` and `GET`/`PUT /raw/` (not for `?ref=` requests)
- [x] 1.3 Apply the rule in create, rename (including renaming to `.explorer` in the root), delete and count, in the check order of design decision 8
- [x] 1.4 Go tests for every scenario of "Reserved .explorer folder at the served root", including the symlink, upper-case and deeper-`.explorer` cases, with and without `--write`

## 2. Upload store and endpoints (server)

- [x] 2.1 New `internal/server/upload.go`: routes for `/api/upload` and `/api/upload/<id>[/finish|/cancel]`, added to the `read_only` short-circuit in `ServeHTTP`; id shape check (32 hex)
- [x] 2.2 Store under `.explorer/uploads/` through `s.fsRoot`: lazy creation (0700 folders, `.gitignore` with `*` when missing, 0600 data files), `Lstat` refusal of a non-folder or symlinked `.explorer`/`uploads`, `<id>.part` + `<id>.json`
- [x] 2.3 Start: size limits (`too_large` above 104857600), at most 10 unfinished uploads under a store lock (`conflict`), target rules shared with create (factor the shared checks out of `fsops.go` rather than copy them), `exists` / `not_regular` / `overwrite`
- [x] 2.4 Chunks: per-upload lock, 8 MiB limit by `Content-Length` and as read, write at `offset` when `offset ≤ received` (a repeat succeeds; beyond is `conflict`), not past size, no pre-sizing, fsync, keep bytes from a dropped body; `GET` status
- [x] 2.5 Finish under `writeMu`: `conflict` until complete, re-check target with the finish's own `overwrite`, permission bits (0644 new / kept on replace), rename into place, `EXDEV` copy fallback with a temp file in the target folder, remove the record; cancel
- [x] 2.5b `GET /api/upload`: list records with size, received and `updated`, most recent first, after removing expired ones; empty and no folder creation when there is no store
- [x] 2.6 Expiry sweep: at start in write mode and hourly, 24 h since the data file's last change, takes the upload's lock, removes stray files by the same rule, stops on shutdown; make the clock and interval injectable for tests
- [x] 2.7 Go tests for every scenario in the write-mode spec delta: refused without `--write`, session and `Origin`, start/chunk/finish/cancel, repeated chunk succeeds, gap refused, past size, 11th upload refused, dropped body, restart (new `Server` on the same folder), finish-time `exists`, replace keeps mode, never over a folder or symlink, `.git` target, symlinked store, expiry and slow upload kept, the finish-vs-create race
- [x] 2.8 Add the upload paths to `TestFsopsCheckOrder` or a sibling test pinning design decision 8

## 3. SPA

- [x] 3.1 API client in `web/src/api/fsops.ts` (`startUpload`, `putChunk`, `uploadStatus`, `finishUpload`, `cancelUpload`) through `rawFetch`
- [x] 3.2 Chunk loop (4 MiB slices, retries 1/2/4 s with a status check before each, `conflict` → status and continue, abortable) as a hook or module that can be unit-tested without the DOM
- [x] 3.3 Resume state in `localStorage["explorer.uploads"]` keyed by target path, size and `lastModified`; removed on finish, cancel and `not_found`
- [x] 3.4 **Upload file** in the **+** modal (hidden `<input type="file">`, no `multiple`), 100 MB check in the browser
- [x] 3.5 Upload panel: name, `progressbar`, "x MB of y MB", **Cancel**; replace prompt; "Upload paused — connection lost" with **Resume**; typed errors with **Close**; live-region announcements; not dismissible while sending; `beforeunload` while sending
- [x] 3.5b "Too many unfinished uploads" view (design decision 12): list from `GET /api/upload`, middle-truncated names, folder line, mini progress bar, relative time with tooltip, secondary **Discard** with focus moving on, **Upload** enabled once below 10, scrolling list with fixed title and buttons, full-width on phones
- [x] 3.6 On success: close, bump `RefreshContext`, navigate to `/view/<path>`
- [x] 3.7 Unit tests for the chunk loop (drops, conflict, resume) and the panel (too large, replace, cancel, not dismissible, the too-many view: discard, focus, Upload enabling, Escape)
- [x] 3.8 `make build` so `internal/server/ui/dist` matches the sources

## 4. End-to-end tests

- [x] 4.1 Playwright: upload a small file into a temporary copy of a fixture folder and see it open; replace an existing file after the prompt; a file over 100 MB refused without a request (use a generated `File`, not a file on disk)
- [x] 4.2 Playwright: resume — interrupt after the first chunk (for example by aborting the route), reload, pick the same file again, and check that only the rest is sent
- [x] 4.3 Check that `.explorer` never shows in the listing during these tests

## 5. Docs

- [x] 5.1 README write-mode section: uploading, 100 MB, resuming, the `.explorer/` folder (what it holds, ignored by git, removed after a day, reserved name)
- [x] 5.2 CLAUDE.md: upload paragraph in "Write mode", the `.explorer` rule next to the `.git` rule
- [x] 5.3 Roadmap: mark step 4 done and point to the archived change

## 6. Verification

- [x] 6.1 `go vet`, Go tests, web lint, type check, unit tests, `make e2e`, `openspec validate --strict`
- [x] 6.2 Screenshots of the upload panel (progress, replace prompt, paused) and the "Too many unfinished uploads" view (10 rows, including long names and a root-level file; after one discard) on desktop and at 390px, light and dark; check nothing overflows and the buttons stay visible
- [x] 6.3 Demo GIFs: confirm the read-only demo is unchanged, re-record only if it is not
- [x] 6.4 Manual check on a phone: upload a photo, interrupt Wi-Fi mid-upload, resume
