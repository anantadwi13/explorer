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
3. **File management**
   - New file, new folder, rename, delete.
   - Buttons: a **+** beside the settings icon (desktop and mobile) opens a modal titled "Add to <folder>/" with New file, New folder and Upload files. The target is the current folder, or the viewed file's folder. Rename and Delete sit in a **⋯** menu on each listing row and in the file viewer header. All of it appears only in write mode, when logged in.
   - Rename changes the name only, within the same folder; renaming onto an existing name is refused.
   - Delete is permanent. The dialog asks the user to type the item's relative path (e.g. `notes/2026/todo.md`); for a folder it shows how many files it contains, counting up to 1,000 and then showing "1,000+ files".
   - The API checks it too: `DELETE` carries `path` and `confirm`, and the server refuses unless they match exactly.
   - The served root and `.git` cannot be renamed or deleted.
   - Delete and rename act on the entry itself, never on a symlink's target. The path resolver follows links, so these need their own resolution step.
   - Creating new names needs a resolver step for paths that do not exist yet, just as strict as the existing one.
4. **Upload**
   - Up to 100 MB per file.
   - Resumable: start (name, size) → upload id; send chunks with offsets; ask how much arrived; finish renames into place. After a reload the user picks the same file again and it continues.
   - Unfinished uploads live in `<served dir>/.explorer/uploads/` and are deleted after one day. `.explorer/` is created on the first upload only, with a `.explorer/.gitignore` containing `*` so git ignores the whole folder without touching the user's own `.gitignore`.
   - `.explorer/` at the served root is hidden from listings and refused by `/raw/`, editing, rename and delete.
   - One file per upload; uploaded from the **+** modal.
   - An existing name: ask first (overwrite or cancel).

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
