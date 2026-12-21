## 1. CLI and password

- [x] 1.1 Fix the argv splitter so boolean flags (`--write`, `--version`, `-v`, `--help`, `-h`) never take the next argument; keep `--flag=value`
- [x] 1.2 Add `--write`; pass write mode to the server
- [x] 1.3 Add `auth.GeneratePassword()` (unbiased, 32-symbol alphabet, `xxxx-xxxx-xxxx`) with tests for format, alphabet and uniqueness
- [x] 1.4 Use it only with `--write` and `EXPLORER_PASSWORD` unset or empty
- [x] 1.5 Startup lines (generated lock line, write-mode line, order) and `--help` text for `--write`
- [x] 1.6 CLI tests for every new `cli` and `access-control` scenario

## 2. Server

- [x] 2.1 `server.WithWrite()` option; `GET /api/capabilities`
- [x] 2.2 `PUT /raw/<path>`: checks in the specified order, `.git` segment check on request and resolved paths, 5 MB `MaxBytesReader`, UTF-8 check, `If-Match` (`*` or exact ETag)
- [x] 2.3 Atomic replace: temp file in the same directory, fsync, original permission bits, rename over the resolved path, cleanup on failure, one save at a time
- [x] 2.4 405 for other methods on `/raw/`; `?ref=` refused on `PUT`
- [x] 2.5 Add `read_only`, `forbidden_path`, `conflict` to `errors.go`
- [x] 2.6 Go tests for every `write-mode` and `http-api` scenario, including symlink cases, leftover temp files, permission bits, and the order of checks

## 3. SPA

- [x] 3.1 Add `codemirror` and `@codemirror/language-data`; confirm the main bundle barely grows and the editor is its own chunk
- [x] 3.2 Add `read_only`, `forbidden_path`, `conflict` to `ApiError`; add `getCapabilities()` and `saveFile(path, text, ifMatch)`
- [x] 3.3 `CapabilitiesProvider` beside `GitInfoProvider`
- [x] 3.4 Move `App.tsx` to `createBrowserRouter` + `RouterProvider` with the same routes; keep all existing tests passing
- [x] 3.5 Lazy `CodeEditor`: theme from CSS custom properties, line numbers, language by file name, wrap setting, BOM and line-ending handling
- [x] 3.6 Edit/Save/Close in `FileViewer` with the visibility rules, `Ctrl/Cmd+S`, "Saved" toast, refreshed content after save
- [x] 3.7 Conflict dialog (Overwrite / Cancel) and "Discard changes?" dialog (`useBlocker`, Close, `beforeunload`)
- [x] 3.8 Confirm global shortcuts do not fire inside the editor
- [x] 3.9 Unit tests for every `web-ui` scenario that does not need a real browser

## 4. End-to-end

- [x] 4.1 Playwright project running the binary with `--write` and a known `EXPLORER_PASSWORD` on its own port, against a throwaway copy of a fixture folder so edits never touch tracked files
- [x] 4.2 E2E: edit and save with the button and with `Ctrl+S`; content on disk changes; CRLF + BOM fixture round-trips
- [x] 4.3 E2E: conflict (change the file on disk mid-edit) with Overwrite and Cancel; discard prompt on tree navigation; no Edit button on the read-only projects

## 5. Docs

- [x] 5.1 README: `--write`, the generated password, editing, the save caveats (new inode, mixed line endings); "read-only by default" wording in the intro, features and security model
- [x] 5.2 CLAUDE.md: `--write`, `PUT /raw/`, the `write-mode` spec, "never writes" statements updated
- [x] 5.3 `openspec/ROADMAP.md`: mark step 2 done

## 6. Verification

- [x] 6.1 `make build`, `make test`, web `npm test`, `npm run lint`, `npx tsc -b`, `make e2e`, `gofmt -l cmd internal` on changed files, `go vet`
- [x] 6.2 Manual check on a phone: edit, save, discard prompt, conflict
- [x] 6.3 Re-record the demo GIFs with the existing timelines (no new scene)
- [x] 6.4 Self-review the diff against the specs, then `openspec validate write-mode-editing --strict`
