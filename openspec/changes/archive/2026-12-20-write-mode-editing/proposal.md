## Why

Explorer can show a text file but not fix a typo in it. This is step 2 of the write-mode roadmap (`openspec/ROADMAP.md`): an opt-in `--write` flag and an in-browser editor for text files, built on the password login from step 1, so editing is never available to someone who has not logged in.

## What Changes

- New `--write` flag. Without it, nothing changes: explorer stays read-only.
- `--write` always requires a login. When `EXPLORER_PASSWORD` is unset or empty, a password is generated on each start and printed in the terminal.
- The flag parser no longer takes the next argument as a value for boolean flags, so `explorer --write .` serves `.` instead of reporting a missing directory.
- New `GET /api/capabilities` tells the SPA whether write mode is on.
- New `PUT /raw/<path>` saves a text file. It requires write mode and a session, refuses files over 5 MB, non-UTF-8 content, anything inside `.git/`, and files that changed on disk since they were opened (`If-Match`). The file is replaced atomically and keeps its permissions.
- The file viewer gets an **Edit** button for text and markdown files in write mode. It opens a CodeMirror 6 editor, loaded only on demand, with syntax highlighting, the current wrap setting, a **Save** button, `Ctrl/Cmd+S`, and **Cancel**.
- The editor keeps the file's line endings (CRLF stays CRLF) and a leading byte-order mark.
- Leaving the editor with unsaved changes asks "Discard changes?". Closing or reloading the tab triggers the browser's own warning.
- If the file changed on disk, saving shows a conflict with **Overwrite** and **Cancel** instead of silently replacing it.
- Startup output announces write mode; `--help` documents `--write`.
- README and specs say "read-only by default" instead of "read-only".

Not in this change: new file or folder, rename, delete, upload (steps 3–4).

## Capabilities

### New Capabilities

- `write-mode`: the `--write` switch, its generated password, the capabilities endpoint, the save endpoint, and the paths that can never be written.

### Modified Capabilities

- `access-control`: a password is also generated when `--write` is given without `EXPLORER_PASSWORD`.
- `cli`: the `--write` flag, boolean flags no longer swallow the next argument, startup output and `--help`.
- `http-api`: `/raw/` accepts `PUT` in write mode; the error envelope gains `read_only`, `conflict` and `forbidden_path`.
- `web-ui`: the editor, its save flow, the discard prompt and the conflict prompt.

## Impact

- Go: `cmd/explorer/main.go` (flag parser, generator, output), new `internal/server/write.go` (save handler), `internal/server/auth` (generator), `routes.go`, `errors.go`, `raw.go`.
- SPA: new npm dependencies `codemirror` and `@codemirror/language-data` (lazy-loaded chunk, not in the main bundle); a new editor component; `FileViewer`; a capabilities context; `App.tsx` moves to a data router so in-app navigation can be blocked while there are unsaved changes.
- Tests: Go unit tests, SPA unit tests, a new e2e project running with `--write`.
- Docs: README (usage, security model wording), CLAUDE.md, demo GIFs re-recorded with the existing scenes.
