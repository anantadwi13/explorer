# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

`explorer` is a single-binary local directory browser: a Go HTTP server with an embedded React+Vite SPA. Point it at a directory; it serves a read-only-by-default browser over HTTP with markdown/text/image preview and deep-linkable URLs. With `--write` (and always a login) text files can be edited in the browser.

## Commands

```bash
make build          # full build: web SPA → embed → Go binary (./explorer)
make web            # SPA only (cd web && npm ci && npm run build)
make test           # go test ./cmd/... ./internal/... (excludes web/)
make dev-server     # build + run Go binary against ./testdata
make dev-web        # Vite dev server on :5173, proxies /api /raw /assets to :8080
make run            # full build then run against ./testdata
make clean          # remove ./explorer and internal/server/ui/dist
make docker         # build explorer:latest

# Single Go test
go test ./internal/server -run TestFileMarkdown -v

# SPA lint (no Go linter configured)
cd web && npm run lint
```

`make build` is required (not `go build` alone) — the Go binary uses `//go:embed all:dist` and serves an HTTP 404 fallback (the stock `http.ServeFileFS` response when `dist/index.html` is missing) if `internal/server/ui/dist/` is empty.

The dev workflow is two-process: `make dev-server` (Go on :8080) + `make dev-web` (Vite on :5173). Vite proxies API/raw paths to the Go server.

## Architecture

### Single-binary embed

The React SPA builds to `internal/server/ui/dist/` (configured in `web/vite.config.ts` via `outDir: '../internal/server/ui/dist'`). `internal/server/ui/ui.go` does `//go:embed all:dist` to bake it into the Go binary. The static handler (`internal/server/static.go`) serves exact file matches and falls back to `index.html` for SPA client-routes.

`internal/server/ui/dist/` is committed to source control so module-proxy installs (`go install` / `go run github.com/anantadwi13/explorer/cmd/explorer@latest`) produce a working binary without Node. **Any change under `web/src/` requires running `make web-commit` (or `make web` + `git add internal/server/ui/dist`) in the same commit** so the embedded SPA stays in sync with the source.

### Path-traversal containment is the security boundary

**Every** path-accepting endpoint (`/api/tree`, `/api/meta`, `/raw/*`) flows through `internal/server/resolver.Resolver.Resolve`. The served root is resolved once at startup (`filepath.EvalSymlinks` + `filepath.Abs` in `cmd/explorer/main.go`). Per-request, `Resolve` cleans the input, rejects `..`/absolute paths, joins to root, `EvalSymlinks` the result, and verifies prefix-containment under the root before any file open. Symlinks pointing outside the root return `ErrOutsideRoot` (HTTP 400) and are silently dropped from `/api/tree` listings — see `TestTreeOutsideRootSymlinkDropped`. Don't add a new endpoint that touches the filesystem without going through the resolver.

Errors are typed (`not_found`, `permission_denied`, `outside_root`, `not_regular`, `too_large`, `not_utf8`, `internal_error`, plus `unauthorized`, `forbidden_origin`, `read_only`, `forbidden_path`, `conflict`, `exists`, `invalid_name`) and serialized via `internal/server/errors.go` as `{error, message}` JSON with mapped HTTP status codes. The TS `ApiError` union in `web/src/api/types.ts` mirrors this exactly — keep both sides in sync.

### Access control is a gate in front of the whole mux

`Server.ServeHTTP` (`internal/server/server.go`) runs before the mux: `/raw/` hardening headers, then the `Origin`-vs-`Host` check (non-`GET`/`HEAD`/`OPTIONS` only, always on, → `forbidden_origin`), then — only when `EXPLORER_PASSWORD` is non-empty — a session check for every path under `/api/` (including unknown ones) and `/raw/`, except `POST /api/login`. A `PUT` on `/raw/` without `--write` is refused with `read_only` before even the `Origin` check. Static SPA routes stay public. A new `/api/…` route is protected automatically; keep it that way instead of wrapping handlers. Sessions, the constant-time compare and the 1 s failed-login lane live in `internal/server/auth`. The SPA handles `unauthorized` once, in `web/src/api/session.ts` (`rawFetch`), and `/login` sits outside `GitInfoProvider` so git info is re-fetched after login. Contract: `openspec/specs/access-control/spec.md`.

### Write mode (`--write`)

Saving a file is `PUT /raw/<path>` (`internal/server/write.go`), enabled by `server.WithWrite()`. `main.go` passes it for `--write` and, when `EXPLORER_PASSWORD` is unset or empty, generates the password with `auth.GeneratePassword()` — so write mode always has a login; never generate a password without `--write`. Checks run in the order the `write-mode` spec lists (path via the resolver, `.git` segment on request and resolved path, text/markdown kind, `If-Match` required and equal to `*` or the current ETag from `etagFor`, 5 MB, UTF-8), then one save at a time: temp file in the same directory, fsync, original permission bits, rename over the resolved path. Don't add another endpoint that writes without going through these checks. `GET /api/capabilities` → `{write}` feeds the SPA's `CapabilitiesProvider`. The editor is CodeMirror 6 in `web/src/components/editor/CodeEditor.tsx`, loaded with `React.lazy` from `EditSession.tsx`; keep every `codemirror` / `@codemirror/*` / `@lezer/*` import inside that chunk. `App.tsx` uses a data router (`createBrowserRouter`) so `EditSession` can `useBlocker` unsaved changes. Contract: `openspec/specs/write-mode/spec.md`.

File management lives in `internal/server/fsops.go`: `POST /api/create` (`{path, type: file|folder}` → 201), `POST /api/rename` (`{path, name}` → 200 `{path}`), `POST /api/delete` (`{path, confirm}` → 204; `confirm` must equal `path` or it is `bad_request`) and `GET /api/count?path=` (`{files, capped}`, stops at 1,000). When write mode is on, `server.New` opens one `*os.Root` at the served folder (`Close()` releases it); **every** create, rename and delete goes through it, never `os.*` on a joined path, and `resolver.Resolve` is only used to find the real path of the parent (for the `.git` rule, and to build the path handed to `os.Root`). `Lstat`, `Remove`, `RemoveAll` and `Rename` act on the entry itself, so symlinks are renamed/removed as links. `ServeHTTP` answers `read_only` for these routes before the `Origin` check when write mode is off. Check order (design decision 8, pinned by `TestFsopsCheckOrder`): read_only, Origin, session, method + body shape, path syntax, `.git` on the request path, name rules, parent resolution (+ `.git` on its real path), delete confirm, then under `writeMu` the existence checks and the change. `writeMu` is the single lock for saves, creates, renames and deletes. The SPA side is `web/src/components/fsops/` (`+` modal, `⋯` menu, rename/delete dialogs, `RefreshContext` version counter that the listing and the tree depend on) with the shared `web/src/components/Dialog.tsx`; the API client is `web/src/api/fsops.ts` (through `rawFetch`). Contract: `openspec/specs/write-mode/spec.md`.

Upload lives in `internal/server/upload.go` (`POST /api/upload` `{path, size, overwrite}` → 201 `{id, received}`, `PUT /api/upload/<id>?offset=N` raw chunk ≤ 8 MiB → `{received}`, `GET /api/upload/<id>`, `POST /api/upload/<id>/finish` `{overwrite}` → `{path}`, `POST /api/upload/<id>/cancel` → 204, `GET /api/upload` → unfinished uploads). Unfinished uploads are `.explorer/uploads/<id>.part` (the bytes; `received` is its size, never a separate counter) plus `<id>.json`, created lazily through `s.fsRoot` (0700 dirs, 0600 files, `.explorer/.gitignore` = `*`); max 10 unfinished (`conflict`), 100 MB each (`too_large`). A chunk is written at `offset` only when `offset <= received` (a repeat succeeds, a gap is `conflict`, no pre-sizing, fsync before the answer); chunks hold only the upload's own lock (a one-slot channel, so a waiting request leaves when its client does), while `finish` holds that lock and then `writeMu` and re-checks the target with `newEntryTarget` (shared with create) and its *own* `overwrite`. A folder or symlink at the target is `not_regular` whatever `overwrite` says. Expiry (24 h since the data file last changed) runs at start in write mode and hourly (`WithUploadClock`, `WithSweepInterval` for tests) and is stopped by `Server.Close`. The check order is design decision 8 of the upload change, pinned by `TestUploadCheckOrder`. On the SPA side, `web/src/components/fsops/uploadController.ts` is the state machine (outside React, so React's double effects cannot start an upload twice), `uploadEngine.ts` the chunk loop (retries 1/2/4 s, `conflict` → ask the server), `uploadStorage.ts` the `localStorage["explorer.uploads"]` resume keys, `UploadPanel.tsx` / `TooManyUploads.tsx` the views. Contract: `openspec/specs/write-mode/spec.md`.

`.explorer` at the served root is reserved in every mode, next to the `.git` rule: `isReservedRel` (first segment, case-insensitive, after cleaning) on the request path and `isReservedAbs` on the resolved real path (`internal/server/reserved.go`), `forbidden_path` from tree, meta, raw (GET and PUT), create, rename (also *to* that name), delete, count and upload targets; the root listing leaves it out; `?ref=` reads are unaffected; a deeper `.explorer` is ordinary. New endpoints that take a path must apply it.

### Three endpoint shapes, three roles

- `GET /api/tree?path=<rel>` — JSON listing of a single folder level. Lazy: no recursion. Sort is dirs-first, then case-insensitive name. Hidden files (`.foo`) are included.
- `GET /api/meta?path=<rel>` — JSON metadata only (`size`, `mtime`, `mime`, `kind`) for previewable files; never returns content. Cap is `inlineSizeCap = 5 * 1024 * 1024` (named constant in `internal/server/api.go`); enforcement is client-side. The SPA loads markdown/text/image bytes via `/raw/`. Directories return `not_regular`.
- `GET /raw/<path>` (and `PUT` in write mode, see above; other methods → 405 `bad_request`) — streams bytes with `Content-Type` from MIME detection; every response (errors too) carries `Content-Security-Policy: sandbox` + `X-Content-Type-Options: nosniff`, and script-capable types (`text/html`, `application/xhtml+xml`, `image/svg+xml`, `text/xml`, `application/xml`) get `Content-Disposition: attachment; filename*=UTF-8''…`; every other type has no `Content-Disposition` (the SPA's `<a download>` handles save-vs-display). Don't remove these headers — they are what stops a served HTML/SVG file from running as the logged-in user.

The SPA's `/view/<path>/` (folder, trailing slash) vs `/view/<path>` (file, no slash) convention is reconciled in `web/src/pages/ViewPage.tsx`: it calls `/api/tree` first; if the server says `not_regular`, falls back to `FileViewer`.

### MIME detection is extension-first

`internal/server/mime/mime.go` uses an explicit `extTable` (md, txt, source-code extensions, common image formats) before falling back to `http.DetectContentType` on the first 512 bytes. This is what classifies a file as `markdown` / `text` / `image` / non-previewable in `fileKind` (`internal/server/api.go`).

### CLI flag parsing is custom

`cmd/explorer/main.go` partitions argv into flag-args and positional-args manually so `<dir>` can appear before or after `--port`/`--host`. Boolean flags (`--write`, `--version`, `-v`, `--help`, `-h`) are listed in `boolFlags` and never take the next argument — add new boolean flags there, or `explorer --newflag .` will lose the directory. Don't switch to plain `flag.Parse()` — it would break `explorer . --port 9000` ordering documented in tests/docs.

### SPA conventions

- Routing: `react-router-dom` v7. `/` and `/view/*` route to `ViewPage`; trailing slash means folder, no slash means file.
- Markdown rendering pipeline: `web/src/components/MarkdownRenderer.tsx` runs three rehype plugins in order: (1) a custom relative-link-rewrite plugin (`img src` → `/raw/…`, `a href` → `/view/…`); (2) **`rehype-highlight`** with `{ detect: false }` and a curated grammar set from `web/src/components/syntax/grammars.ts` — this tokenises fenced code blocks for registered languages only; (3) **`rehype-sanitize`** with a schema extended from `defaultSchema` to also allow `className` values matching `^hljs(-[a-z_]+)*$` on `<code>` and `<span>`. The sanitiser runs last to strip arbitrary classes and scripts. Do not reorder or remove any of these plugins; the allowlist specifically covers only the classes emitted by the highlighter.
- Syntax highlighting for standalone files: `web/src/components/CodeBlock.tsx` uses the same shared `lowlight` instance from `syntax/grammars.ts`. The file viewer delegates to `CodeBlock` for all `kind="text"` files. `extToLanguage(filename)` maps extensions to highlight.js grammar ids; returns `null` for `.txt`, `.csv`, and unknown extensions, which renders as plain monospace.
- **Grammar/MIME alignment invariant**: every file extension that `extToLanguage` maps to a non-null grammar must also return a `text/…` MIME from the server's extTable. This is guarded by `TestExtensionsWithTextKindAreTextMIME` (Go) and the "SPA/server alignment" tests in `grammars.test.ts`. When adding a new language, update both the Go extTable and the TS grammar registry together.
- Theme: stored in `localStorage["explorer.theme"]` (`light` / `dark` / system = absent). Applied by `web/public/theme-init.js`, loaded synchronously from `web/index.html` **before React mounts** to avoid flash. The `useTheme` hook in `web/src/hooks/useTheme.ts` keeps `<html data-theme>` in sync; CSS uses `[data-theme="..."]` custom-property switches (no Tailwind). Syntax token colours are declared in `web/src/styles/syntax.css` as `--code-*` custom properties with light defaults at `:root` and dark overrides under `[data-theme="dark"]`.
- Code-block wrap mode: stored in `localStorage["explorer.wrap"]` (`on` | `off`, default `on`). Read via the `useWrap` hook (`web/src/hooks/useWrap.ts`); `FileViewer` exposes a wrap toggle in its header actions for `kind === 'text'` only and passes `wrap` to `<CodeBlock>`, which switches between `.code-block.wrap-on` and `.code-block.wrap-off` styles in `FileViewer.css`. Markdown fenced code blocks are unaffected.
- Layout: split tree+viewer at `≥768px`, single view below. Tree sidebar lazy-loads one level at a time. Touch targets ≥44px; no hover-only affordances.

### PDF preview

`web/src/components/pdf/` renders PDFs with `pdfjs-dist` (pinned exactly, `legacy` build for older phones). `PdfPreview` is the only file the rest of the SPA imports; keep every `pdfjs-dist` import behind its `React.lazy` boundary. Use the core API only: no PDF.js viewer, scripting sandbox, annotation layer or XFA, because PDF.js parses untrusted files inside the app. Working-tree files are read by range through `rawFetch` (`transport.ts`, which stops if the `ETag` changes); `?ref=` fetches the whole blob once. Character maps, fonts and decoders are emitted to `/pdfjs/<version>/` by the `pdfjsAssets` plugin in `web/vite.config.ts`. Before upgrading, check the package's security advisories.

`handleStatic` sends a `Content-Security-Policy` (`spaCSP` in `internal/server/static.go`): no inline or remote script, no `eval`. Put any new script in a file, never inline in `index.html`.

`testdata/pdf/` is generated by `scripts/sample-pdfs.py`.

### Spec source of truth

The `openspec/` directory holds spec-driven-development artifacts. Behavior contracts are split across these capabilities — treat each file as the canonical contract for its area when changing server or SPA behavior:

- `openspec/specs/access-control/spec.md` — optional `EXPLORER_PASSWORD`, `POST /api/login`, sessions, failed-login slow-down, the gate, the `Origin` check.
- `openspec/specs/write-mode/spec.md` — `--write`, `GET /api/capabilities`, `PUT /raw/` saves and the paths that can never be written.
- `openspec/specs/cli/spec.md` — CLI flag parsing, playground banner, non-loopback warning, `--version`/`-v`, graceful shutdown, embedded SPA assets contract.
- `openspec/specs/http-api/spec.md` — `/api/tree`, `/api/meta`, `/raw/*`, server-side MIME classification, `{error, message}` error envelope.
- `openspec/specs/path-resolver/spec.md` — path-traversal containment, symlink rules, the security boundary. Referenced by both `http-api` and `git-reader`.
- `openspec/specs/web-ui/spec.md` — SPA URL routing (`/view/*`), layout, theme, design tokens, keyboard shortcuts, markdown/text/image/fallback rendering, wrap toggle.

The `git-reader` and `release-distribution` capabilities (`openspec/specs/git-reader/spec.md`, `openspec/specs/release-distribution/spec.md`) cover the optional git surfaces and the CI release pipeline respectively. The corresponding `opsx:*` skills are wired up in `.claude/commands/opsx/`.

## Conventions

- Go module path: `github.com/anantadwi13/explorer`. Go 1.27+. Stdlib only, with one documented exception: `github.com/go-git/go-git/v5` (used by the `internal/server/git` package to back the `git-reader` capability). Do not add new dependencies for anything else.
- The Go binary is committed at the repo root after a build (`./explorer`); `make clean` removes it.
- Tests live next to code (`*_test.go`); the resolver and mime packages have focused unit tests, server has black-box `_test` tests via `httptest`.
- `testdata/` is the fixture directory used by `make dev-server` / `make run` — feel free to drop sample files there for manual testing.
- **Demo GIFs (`docs/desktop.gif`, `docs/mobile.gif`) must be regenerated in the same change as any visible SPA UI update.** Both GIFs are embedded in the README; if the UI drifts ahead of them, new visitors see an outdated product. Use the `record-demo-gif` skill (the only supported entry point) and commit the regenerated GIFs alongside the `web/src/` changes — never defer to a follow-up.
