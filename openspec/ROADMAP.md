# Roadmap

Planned work that is decided but not yet proposed as an openspec change. When an item becomes a change, move its decisions into that change and remove it here.

## Write mode (in order)

The rule for all of it: **if there is a password, everything needs login.** A plain `explorer <dir>` stays read-only and open.

| Command | Password | Read | Write |
|---|---|---|---|
| `explorer .` | none | open | off |
| `EXPLORER_PASSWORD=… explorer .` | yours | login | off |
| `explorer . --write` | generated | login | login |
| `EXPLORER_PASSWORD=… explorer . --write` | yours | login | login |

1. **Password login** — done; archived as `openspec/changes/archive/2026-12-20-password-login/`, spec in `openspec/specs/access-control/spec.md`.
2. **`--write` and editing** — done; archived as `openspec/changes/archive/2026-12-20-write-mode-editing/`, spec in `openspec/specs/write-mode/spec.md`.
   - Flag name: `--write` (one switch for all write operations).
   - With `--write` and `EXPLORER_PASSWORD` unset or empty, generate a password on each start and print it: `  🔒 password: k7qm-2xvd-9prt (generated; set EXPLORER_PASSWORD to keep one)`. Never generate one without `--write`.
   - Generator: 12 characters from `crypto/rand`, lowercase letters and digits without `0 1 l o` (32 characters, quick to type on a phone), in three dash-joined groups of four; about 60 bits. A new one each start, which logs browsers out.
   - Mind the custom flag parser: `explorer --write .` must not take `.` as the flag's value.
   - Editor: CodeMirror 6, loaded only when **Edit** is pressed.
   - Editable up to 5 MB, the same cap as viewing.
   - Save with a **Save** button and `Ctrl/Cmd+S`.
   - Leaving with unsaved changes asks "Discard changes?".
   - Save refuses non-UTF-8 files, keeps the file's line endings (CRLF stays CRLF), and warns when the file changed on disk since it was opened instead of overwriting it.
   - No writes inside `.git/`.
   - Specs and README must stop saying "read-only" without "by default".
3. **File management** — done; archived as `openspec/changes/archive/2026-12-20-write-mode-file-management/`, spec in `openspec/specs/write-mode/spec.md` (endpoints `POST /api/create`, `/api/rename`, `/api/delete`, `GET /api/count`).
4. **Upload** — done; archived as `openspec/changes/archive/2026-12-21-write-mode-upload/`, spec in `openspec/specs/write-mode/spec.md`. Decisions kept below for reference.
   - Up to 100 MB per file.
   - Resumable: start (name, size) → upload id; send chunks with offsets; ask how much arrived; finish renames into place. After a reload the user picks the same file again and it continues.
   - Unfinished uploads live in `<served dir>/.explorer/uploads/` and are deleted after one day. `.explorer/` is created on the first upload only, with a `.explorer/.gitignore` containing `*` so git ignores the whole folder without touching the user's own `.gitignore`.
   - `.explorer/` at the served root is hidden from listings and refused by `/raw/`, editing, rename and delete.
   - One file per upload; uploaded from the **+** modal.
   - An existing name: ask first (overwrite or cancel).
   - Endpoints, in the flat style chosen in step 3 (not `/api/create`, which only makes empty files and folders):
     - `POST /api/upload` `{path, size}` → `{id}`
     - `PUT /api/upload/<id>?offset=N` with the chunk bytes → `{received}`
     - `GET /api/upload/<id>` → `{received}`, to resume after a drop
     - `POST /api/upload/<id>/finish` `{overwrite}` → `{path}`; answers `exists` when the name is taken and `overwrite` is false, so the app can ask and retry
     - `POST /api/upload/<id>/cancel`

## Later

- **TLS**
  - `--tls` generates a self-signed certificate once and reuses it; `--tls-cert` / `--tls-key` use your own.
  - Stored under Go's `os.UserConfigDir()` + `explorer/tls/` (`~/.config/explorer/tls/` on Linux); `--tls-dir` overrides it (needed in Docker). All TLS flags appear in `--help` with the default directory.
  - The certificate covers `localhost`, `127.0.0.1`, the machine's IPs and its hostname (bare and `.local`); `--tls-host <name>` adds more and can be repeated.
  - Reuse while the saved certificate covers every needed name and has not expired (one-year validity); otherwise generate a new one.
  - Private key and folder readable only by the user; print the certificate fingerprint at startup.
  - Turn on the cookie's `Secure` attribute under TLS.
  - Not in the served folder's `.explorer/`: the key is machine-wide and sensitive, would travel with the folder when its parent is served, synced or zipped, would differ per folder (a new browser warning each time), and read-only folders could not hold it.
  - Without TLS, a password only produces a startup warning; TLS is never turned on automatically.
- **Phone login shortcut**: a QR code or one-time login link printed in the terminal.
- **Logout button and a login indicator.**
- **Move** files and folders between folders.
- **Upload several files at once** (multi-select in the picker) and **drag-and-drop** on desktop.
- **Per-IP lockout** for repeated failed logins (today: one global slow-down).
- **`--allowed-origin`** for reverse proxies that rewrite `Host`.
