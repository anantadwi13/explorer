## Context

Step 1 (`password-login`, archived) added an optional password: with `EXPLORER_PASSWORD` set, every `/api/` and `/raw/` request needs a session, requests that change state must pass an `Origin`/`Host` check, and `/raw/` responses are sandboxed. Nothing can write yet.

This step adds the first write: saving a text file from the browser. Decisions already taken with the owner (see `openspec/ROADMAP.md`): the flag is `--write`; `--write` without `EXPLORER_PASSWORD` generates a password; the editor is CodeMirror 6, loaded only when **Edit** is pressed; editing is capped at 5 MB like viewing; Save button plus `Ctrl/Cmd+S`; a "Discard changes?" prompt; refuse non-UTF-8; keep line endings; warn when the file changed on disk; never write inside `.git/`.

Relevant code today:

- `cmd/explorer/main.go` splits argv itself and, for any `-x`, takes the next non-dash argument as its value. `explorer --write .` would therefore lose the directory.
- `FileViewer` loads text with `rawFetch` and decodes it with a fatal UTF-8 `TextDecoder` (which drops a leading BOM). `/raw/` already sends an `ETag` of `"<mtime-ns hex>-<size hex>"`.
- `App.tsx` uses `<BrowserRouter>`, which cannot block navigation (`useBlocker` needs a data router).
- `Layout` has global shortcuts (Escape, Backspace, `/`) that skip `INPUT`, `TEXTAREA` and content-editable targets.

## Goals / Non-Goals

**Goals:**

- `explorer <dir>` without `--write` behaves exactly as after step 1.
- With `--write`, a logged-in user can edit and save any UTF-8 text or markdown file up to 5 MB, on desktop and phone.
- A save never silently overwrites someone else's change, never leaves a half-written file, and never touches `.git/`.
- The editor costs nothing until it is opened.

**Non-Goals:**

- New file/folder, rename, delete (step 3); upload (step 4).
- Editing at a git ref, images, or files over 5 MB.
- Collaborative editing, autosave, undo history across sessions.
- Preserving mixed line endings inside one file (see Risks).

## Decisions

### `--write` and the boolean-flag fix

`--write` is a boolean flag. The argv splitter learns which flags are boolean (`--write`, `--version`, `-v`, `-h`, `--help`) and never gives them the next argument; `--flag=value` keeps working. Without `--write`, every write path answers `403 read_only`.

*Alternative:* require `--write=true`. Rejected: surprising, and the bug would remain for `--version`.

### Generated password

`auth.GeneratePassword()` returns 12 characters from `23456789abcdefghijkmnpqrstuvwxyz` (lowercase letters and digits without `0 1 l o`; 32 symbols, so each random byte maps with `b & 31` and no bias), formatted `xxxx-xxxx-xxxx`, about 60 bits. `main.go` calls it only when `--write` is given and `EXPLORER_PASSWORD` is unset or empty. A new one is made on each start, which logs browsers out; setting `EXPLORER_PASSWORD` avoids that.

Startup with `--write`:

```
explorer (playground build — password login, no audit; do not expose publicly)
explorer serving /path
  → http://0.0.0.0:8080
  🔒 password: k7qm-2xvd-9prt (generated; set EXPLORER_PASSWORD to keep one)
  ✎ write mode: files can be changed after login
  ⚠ the password is sent over plain HTTP — fine on a trusted network, not on public Wi-Fi.
  ⚠ host is not loopback — anyone on this network can reach the login page.
```

With `EXPLORER_PASSWORD` set, the lock line stays `🔒 password required (EXPLORER_PASSWORD)` and the password is not printed.

### Capabilities endpoint

`GET /api/capabilities` → `{"write": true|false}`. It sits under `/api/`, so it is gated by the step 1 login. The SPA fetches it once in a `CapabilitiesProvider` placed beside `GitInfoProvider` (inside the app routes, so logging in remounts it and fetches again).

*Alternative:* add `write` to `/api/meta`. Rejected: the folder listing and toolbar will also need it in step 3, and it is a property of the server, not of a file.

### Save is `PUT /raw/<path>`

The same URL that serves a file's bytes accepts new bytes:

```
PUT /raw/notes/todo.md
If-Match: "1880f3c2a9b7e400-2a1"      ← the ETag from the GET that loaded the editor
Content-Type: text/plain; charset=utf-8
<body: the whole file>

200  ETag: "<new>"   {"size": 673, "mtime": "…"}
```

Checks, in order, each answering the error envelope:

| Check | Error | Status |
|---|---|---|
| write mode off | `read_only` | 403 |
| (step 1) Origin, then session | `forbidden_origin` / `unauthorized` | 403 / 401 |
| path resolves (resolver), is a regular file | resolver errors / `not_regular` | as today |
| path, before or after resolving symlinks, has a `.git` segment (case-insensitive) | `forbidden_path` | 403 |
| current file's kind is `text` or `markdown` | `bad_request` | 400 |
| no `If-Match` header | `bad_request` | 400 |
| `If-Match` is not `*` and differs from the current ETag | `conflict` | 412 |
| body over 5 MB | `too_large` | 413 |
| body not valid UTF-8 | `not_utf8` | 400 |

The body is read through `http.MaxBytesReader(5 MB + 1)`. Requiring `If-Match` makes a blind overwrite something the client must ask for (`If-Match: *`), which is what the conflict prompt's **Overwrite** sends.

*Why `/raw/`:* reading and writing a file use one address, and `/raw/` already has the sandbox headers and the gate. *Alternative:* `PUT /api/file?path=`. Equivalent; rejected for having two URLs per file.

### Atomic replace

Saves are serialised by one server-wide mutex (they are rare and small). The handler writes the body to a temporary file in the target's directory (`.<name>.explorer-<random>.tmp`), `fsync`s it, gives it the original file's permission bits, and renames it over the resolved path. On any error the temporary file is removed. The response carries the new ETag computed from a fresh `stat`.

Because the rename targets the resolved path, a symlink inside the root keeps pointing at its (now updated) target.

*Alternative:* write in place (`O_TRUNC`). Rejected: a crash or full disk would leave a truncated file.

### Editor

- `web/src/components/editor/CodeEditor.tsx` is loaded with `React.lazy`, so `codemirror` and its languages stay out of the main bundle. Languages come from `@codemirror/language-data` by file name (`LanguageDescription.matchFilename`), each loaded on demand; unknown types edit as plain text.
- One shared `loadCodeEditor = () => import('./CodeEditor')` (`editor/loadCodeEditor.ts`) feeds both `React.lazy` and a background preload, so there is a single chunk. When `CapabilitiesProvider` learns `write: true` it calls `preloadCodeEditor()`, which schedules the import with `requestIdleCallback` (timeout 2 s), or `setTimeout` 1.5 s where that is missing, at most once per page load, and swallows errors. Read-only sessions and `/login` (outside the provider) never preload; the language grammars are not preloaded. A failed load when Edit is pressed is caught by a small error boundary local to the editor ("Couldn't load the editor.", **Try again** with a fresh `lazy`, **Reload page**); the rest of the app is unaffected. A failed preload leaves the normal lazy load and its "Loading editor…" fallback untouched.
- Look: an `EditorView.theme` built from the existing CSS custom properties, so light and dark follow the theme without a second palette; line numbers on; `EditorView.lineWrapping` when the wrap setting is on.
- **Edit** fetches the file again with `rawFetch` to get fresh bytes and the `ETag`, so the editor never starts from a stale copy. Decoding: fatal UTF-8 with `ignoreBOM: true`; a leading U+FEFF is removed from the document and remembered.
- Line endings: if the file has at least as many `\r\n` as bare `\n`, the editor's `EditorState.lineSeparator` is `"\r\n"`, otherwise `"\n"`. `doc.toString()` then produces that ending everywhere. The remembered BOM is prepended on save; the text is encoded with `TextEncoder`.
- Toolbar in the file header while editing: **Save** (disabled while unchanged or saving), **Close**. `Ctrl/Cmd+S` saves through a CodeMirror keymap and a window listener that is active only while the editor is open (it always prevents the browser's "Save page"). After a successful save the editor stays open, the new ETag replaces the old one, a short "Saved" toast appears, and the viewer's content is refreshed for when the editor closes.
- **Conflict** (412): a modal "This file changed on disk since you opened it." with **Overwrite** (re-sends with `If-Match: *`) and **Cancel** (keeps editing).
- **Unsaved changes**: `App.tsx` moves from `<BrowserRouter>` to `createBrowserRouter` + `<RouterProvider>` with the same route tree, so the editor can use `useBlocker`. Any in-app navigation while dirty (links, tree, breadcrumbs, Escape, Back) opens "Discard changes?" with **Discard** and **Keep editing**. **Close** while dirty asks the same. A `beforeunload` handler covers reload and closing the tab.
- Global shortcuts: CodeMirror's content is content-editable, so `Layout`'s Escape/Backspace/`/` already skip it; a test pins that down.
- **Edit** shows only when: capabilities say `write`, the file is `text` or `markdown`, it loaded as UTF-8 within 5 MB, and no `?ref=` is pinned. On a markdown file it replaces both the rendered and the code view while editing.

## Risks / Trade-offs

- [Rename-based save gives the file a new inode: hard links to it stop sharing content, and ownership becomes the server's user] → acceptable for a personal tool; documented in README.
- [A file with mixed line endings is saved with one kind] → the dominant kind is kept; called out in README.
- [An external change between the ETag check and the rename is lost] → the window is a few milliseconds and saves are serialised; accepted.
- [ETag from mtime + size misses a same-size change within one mtime tick] → very unlikely on current filesystems (nanosecond mtime); accepted.
- [CodeMirror adds weight] → lazy chunk only fetched on **Edit**; the main bundle must not grow by more than a few kB (checked in tasks).
- [Moving to a data router could change routing behaviour] → same route tree; the existing unit and e2e suites cover routing.
- [Generated password visible in terminal scrollback and logs] → it changes on every start; users who care set `EXPLORER_PASSWORD`.

## Migration Plan

No data to migrate. Without `--write` nothing visible changes; the SPA's capabilities call answers `write: false` and no Edit button appears. Rollback is the previous binary.

## Open Questions

None.
