# explorer

[![Go version](https://img.shields.io/github/go-mod/go-version/anantadwi13/explorer)](go.mod)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> ⚠ **Playground / personal use only.** This is a hobby project, not a
> hardened service. By default there is no authentication, and even with
> the optional password there is no TLS and no security audit. Anyone who
> can reach the port (and, with a password, guess it) can read every file
> under the served directory. Run it on your own machine bound to
> loopback (the default), or on a trusted LAN — never expose it to the
> public internet, behind a tunnel, or on a shared host.

A single-binary local directory browser — point it at a folder, open the URL, read everything in place from your phone on the same Wi-Fi.

<p align="center">
  <img src="docs/desktop.gif" alt="explorer on the desktop: browse a git repo, open a markdown file, switch to dark theme, preview a binary, drill into a commit diff, and inspect per-file blame from the file viewer" width="820"/>
</p>

<p align="center">
  <img src="docs/mobile.gif" alt="explorer on mobile: open a markdown file, scroll, browse the tree, jump to the commits list via the branch picker, and switch a text file to its blame view" width="320"/>
</p>

## Why explorer?

Sometimes you just want to read the markdown notes, text files, and images on your laptop from the couch — on a phone, in a browser, without copying anything anywhere. `explorer` is a single static Go binary that serves a chosen directory over HTTP as a read-only-by-default browser, with markdown rendering, inline images, and deep-linkable URLs. Start it with `--write` to edit text files in the browser. No accounts, no cloud.

## Install

### Download the binary (fastest)

Bare binary, no extract step. Replace `<TAG>` with the latest release version from the [Releases page](https://github.com/anantadwi13/explorer/releases) (e.g. `v0.2.0`).

```bash
# linux/amd64
curl -L -o explorer https://github.com/anantadwi13/explorer/releases/download/<TAG>/explorer_<TAG>_linux_amd64 && chmod +x explorer && ./explorer ./

# linux/arm64
curl -L -o explorer https://github.com/anantadwi13/explorer/releases/download/<TAG>/explorer_<TAG>_linux_arm64 && chmod +x explorer && ./explorer ./

# darwin/amd64 (Intel Macs)
curl -L -o explorer https://github.com/anantadwi13/explorer/releases/download/<TAG>/explorer_<TAG>_darwin_amd64 && chmod +x explorer && ./explorer ./

# darwin/arm64 (Apple Silicon)
curl -L -o explorer https://github.com/anantadwi13/explorer/releases/download/<TAG>/explorer_<TAG>_darwin_arm64 && chmod +x explorer && ./explorer ./
```

Windows (PowerShell):

```powershell
Invoke-WebRequest -Uri https://github.com/anantadwi13/explorer/releases/download/<TAG>/explorer_<TAG>_windows_amd64.exe -OutFile explorer.exe
.\explorer.exe .
```

### Download the archive

Same binary inside an archive. The unix archive preserves the executable bit, so no `chmod` is needed after extracting.

```bash
# linux/amd64
curl -L -o explorer.tar.gz https://github.com/anantadwi13/explorer/releases/download/<TAG>/explorer_<TAG>_linux_amd64.tar.gz && tar -xzf explorer.tar.gz && ./explorer ./

# linux/arm64
curl -L -o explorer.tar.gz https://github.com/anantadwi13/explorer/releases/download/<TAG>/explorer_<TAG>_linux_arm64.tar.gz && tar -xzf explorer.tar.gz && ./explorer ./

# darwin/amd64
curl -L -o explorer.tar.gz https://github.com/anantadwi13/explorer/releases/download/<TAG>/explorer_<TAG>_darwin_amd64.tar.gz && tar -xzf explorer.tar.gz && ./explorer ./

# darwin/arm64
curl -L -o explorer.tar.gz https://github.com/anantadwi13/explorer/releases/download/<TAG>/explorer_<TAG>_darwin_arm64.tar.gz && tar -xzf explorer.tar.gz && ./explorer ./
```

Windows (PowerShell):

```powershell
Invoke-WebRequest -Uri https://github.com/anantadwi13/explorer/releases/download/<TAG>/explorer_<TAG>_windows_amd64.zip -OutFile explorer.zip
Expand-Archive .\explorer.zip -DestinationPath .
.\explorer.exe .
```

### Verify the download

Each release ships a single `checksums.txt` covering both bare binaries and archives. `--ignore-missing` lets the verify step succeed for whichever subset you actually downloaded.

```bash
# linux
sha256sum --ignore-missing -c checksums.txt

# macOS
shasum -a 256 --ignore-missing -c checksums.txt
```

After running the binary, confirm what you have with `./explorer --version` — it prints the embedded tag, short commit, and build date in `<tag> (commit <short-sha>, built <yyyy-mm-dd>)` form.

**macOS Gatekeeper:** the first launch may show *"cannot be opened because the developer cannot be verified"* — these binaries are not signed/notarised. Clear the quarantine attribute once with:

```bash
xattr -d com.apple.quarantine ./explorer
```

This applies to both the bare binary and the binary extracted from the archive.

**Windows SmartScreen:** the first launch may show *"Windows protected your PC"*. Click **More info → Run anyway**. Same caveat applies to both shapes — the binaries are not Authenticode-signed.

### With Go (recommended for users with a Go toolchain)

Requires Go 1.27+.

```bash
go install github.com/anantadwi13/explorer/cmd/explorer@latest
```

This drops an `explorer` binary in `$GOBIN` (or `$GOPATH/bin` — make sure it is on your `PATH`). Pin a specific version with `@v0.3.0` instead of `@latest` if you prefer.

To try it without installing:

```bash
go run github.com/anantadwi13/explorer/cmd/explorer@latest <dir>
```

### From source (for contributors)

Requires Go 1.27+ and Node 22+.

```bash
git clone https://github.com/anantadwi13/explorer.git
cd explorer
make build      # builds the SPA, embeds it, produces ./explorer
./explorer <dir>
```

### Docker / Docker Compose

```bash
docker compose up --build
```

Then open `http://localhost:8080`. The `docker-compose.yml` bind-mounts the current directory into `/data` (read-only) and runs:

```
explorer /data --host 0.0.0.0 --port 8080
```

**`--host 0.0.0.0` is mandatory inside the container.** With the default `127.0.0.1`, the server listens only on the container's loopback interface and Docker's port mapping cannot reach it.

## Quick start

```bash
# Serve the current directory on the default loopback port
explorer .

# Serve /home/alice/docs on port 9000
explorer /home/alice/docs --port 9000

# Expose on all interfaces (LAN-accessible — read the warning below)
explorer . --host 0.0.0.0

# Require a password (log in once per browser; sessions last 30 days)
EXPLORER_PASSWORD='a-long-passphrase' explorer . --host 0.0.0.0

# Allow editing text files (always needs a login; a password is generated if none is set)
explorer . --write
```

With `EXPLORER_PASSWORD` set, every API and `/raw/` request needs a login session; the page shell itself stays public because it contains no file data. An empty value counts as unset (no login); any other value must be at least 10 characters, or `explorer` refuses to start. Prefer a long password: wrong guesses are slowed to about one per second per client address (an IPv4 address or an IPv6 /64), which makes guessing slow but not impossible, and a flood of wrong guesses from one address does not delay logins from others. The password is read from the environment (never a flag, so it stays out of the process list) and is never printed. Sessions live in memory and end when the server restarts. With a password, the startup output looks like this:

```
explorer (playground build — password login, no audit; do not expose publicly)
explorer serving /home/alice/docs
  → http://0.0.0.0:8080
  🔒 password required (EXPLORER_PASSWORD)
  ⚠ the password is sent over plain HTTP — fine on a trusted network, not on public Wi-Fi.
  ⚠ host is not loopback — anyone on this network can reach the login page.
```

### Editing (`--write`)

`--write` turns on write mode: the file viewer gets an **Edit** button for text and markdown files (UTF-8, up to 5 MB, not when viewing a commit). It opens an editor with syntax highlighting, a **Save** button and `Ctrl/Cmd+S`; the editor code is only downloaded when you press **Edit**. Write mode always needs a login. With `EXPLORER_PASSWORD` unset or empty, a password is generated on each start and printed in the terminal (a new one each time, which logs browsers out; set `EXPLORER_PASSWORD` to keep one):

```
explorer (playground build — password login, no audit; do not expose publicly)
explorer serving /home/alice/docs
  → http://127.0.0.1:8080
  🔒 password: k7qm-2xvd-9prt (generated; set EXPLORER_PASSWORD to keep one)
  ✎ write mode: files can be changed after login
  ⚠ the password is sent over plain HTTP — fine on a trusted network, not on public Wi-Fi.
```

What saving does and does not do:

- The file is replaced atomically (temporary file in the same folder, then rename) and keeps its permission bits. A symlink inside the root keeps pointing at its updated target.
- If the file changed on disk after you pressed **Edit**, saving shows "This file changed on disk since you opened it." with **Overwrite** and **Cancel** instead of replacing it silently.
- A leading byte-order mark is kept. Line endings are kept as one kind: a file with at least as many CRLF as bare LF is saved with CRLF everywhere, otherwise with LF everywhere, so a file with mixed line endings comes out uniform.
- The rename gives the file a new inode: hard links to it stop sharing its content, and the file becomes owned by the user running `explorer`.
- Nothing inside a `.git` folder can be written. Names that other file systems treat as `.git` (such as `.git.` or `GIT~1` on Windows) are refused too.
- Leaving the editor with unsaved changes asks "Discard changes?"; closing or reloading the tab triggers the browser's own warning.

#### New files and folders, rename, delete

In write mode a **+** button next to the settings icon opens "Add to <folder>/" with **New file** (an empty file), **New folder** and **Upload file**. Every folder row, and the file header after **Download**, has a **⋯** menu with **Rename** and **Delete**; it is always visible, so it works on a phone.

- **Delete is permanent** (no trash). The dialog shows the item's path and, for a folder, how many files it holds (up to "1,000+"), and **Delete** stays disabled until you type the path exactly. The server checks the same confirmation, so a script cannot delete by accident either.
- **Rename** keeps the item in its folder; moving between folders is not supported. A name that already exists is refused (`exists`), as are names with `/` or `\`, `.`, `..`, longer than 255 bytes, and `.git`.
- **What is protected:** the served folder itself cannot be renamed or deleted, and nothing at or inside `.git` can be created, renamed or deleted. Renaming or deleting a symlink acts on the link, never on what it points to.
- **Containment:** all changes go through Go's `os.Root`, so no path, symlink or race can reach outside the served folder. One change runs at a time.
- The HTTP surface is `POST /api/create`, `POST /api/rename`, `POST /api/delete` and `GET /api/count`. Without `--write` they answer `403 read_only`.

#### Uploading

**Upload file** in the **+** dialog sends one file of up to 100 MB into the folder you are viewing. It goes in 4 MiB chunks, so a dropped connection costs at most one chunk:

- A progress bar shows the bytes sent. After a network error the page asks the server how much arrived and retries (after 1, 2 and 4 seconds); if that fails it shows "Upload paused — connection lost" with **Resume** and **Cancel**.
- **Resuming after a reload or a server restart:** open **Upload file** in the same folder and pick the same file again. It continues from the bytes already received (the page remembers the upload in `localStorage`, keyed by target path, size and the file's last-modified time).
- If the name is taken, you are asked "Replace it?" before anything is sent. The server checks again when the upload finishes, because the name can be taken meanwhile. Only a regular file is ever replaced (never a folder or a symlink), and it keeps its permission bits. The file is moved into place with one rename, so a reader sees the old file or the complete new one.
- Escape and clicking outside do not close the dialog while it sends, and leaving the page shows the browser's warning. **Cancel** stops the upload and throws the received bytes away.
- At most **10 unfinished uploads** can exist at once. When you start an 11th, the dialog turns into a list of the unfinished ones (name, folder, progress, last activity) so you can **Discard** one; to finish one instead, upload that file again into its folder.
- **The `.explorer/` folder:** unfinished uploads live in `<served folder>/.explorer/uploads/`, created by the first upload (mode 0700, files 0600). `.explorer/.gitignore` contains `*`, so git ignores the folder without touching your own `.gitignore`. An upload with no new bytes for 24 hours is deleted (checked when the server starts with `--write` and then hourly). The folder is kept when it is empty.
- **`.explorer` is a reserved name** at the served folder's root, with or without `--write`: it is left out of the listing, and viewing, saving, creating, renaming, deleting and uploading to it answer `403 forbidden_path`. If you keep a folder of your own with that name at the root, it will be hidden. A `.explorer` deeper down (for example `docs/.explorer`) is an ordinary folder.
- The HTTP surface is `POST /api/upload`, `PUT|GET /api/upload/<id>`, `POST /api/upload/<id>/finish`, `POST /api/upload/<id>/cancel` and `GET /api/upload`; see `openspec/specs/write-mode/spec.md`.

When `--host` is not a loopback address, the startup banner prints a warning:

**Output:**
```
explorer (playground build — no auth, no audit; do not expose publicly)
explorer serving /home/alice/docs
  → http://0.0.0.0:8080
  ⚠ host is not loopback — anyone on this network can read these files.
```

## Configuration

| Flag | Default | Description |
|------|---------|-------------|
| `--port` | `8080` | TCP port to listen on |
| `--host` | `127.0.0.1` | Address to bind to |
| `--write` | off | Allow editing text files. Always requires a login: a password is generated when `EXPLORER_PASSWORD` is unset or empty |
| `--version`, `-v` | — | Print `<version> (commit <short-sha>, built <yyyy-mm-dd>)` and exit |

| Environment variable | Description |
|----------------------|-------------|
| `EXPLORER_PASSWORD` | When non-empty, require this password to log in before any file or API request is served; at least 10 characters. Unset or empty means no login. |

## Features

- Serves any local directory over HTTP as a read-only-by-default browser; `--write` adds an in-browser editor for text files
- Embedded React SPA: markdown rendering (GFM), syntax-highlighted text viewer for 35+ languages (Go, TypeScript, Python, Kotlin, Swift, Rust, JSON, TOML, and more), inline images, download button for everything else
- Mobile-first responsive layout; desktop shows a persistent tree sidebar
- Deep-linkable URLs for every folder and file
- Light / dark / system theme toggle
- Single static binary — no runtime dependencies
- **Git browsing** when the served root is a git repository: commit history, branch/tag picker, per-commit diffs (lazy hunk loading), working-tree status, per-file history, and line-by-line blame

## Git browsing

When `explorer` is pointed at a directory whose top level contains a `.git` entry (either a directory or a worktree pointer file), it exposes a small read-only git surface alongside the file browser:

- **Branch picker** in the toolbar (desktop) or drawer header (mobile) — switch between branches and tags, jump to local changes.
- **Commits list** at `/git/commits` (or `/git/commits?ref=<branch-or-tag>`) — paginated by cursor, newest first.
- **Commit detail** at `/git/commits/<sha>` — header, parents, file list (paginated 50 at a time), per-file diffs lazily loaded in 3-hunk batches.
- **Working-tree status** at `/git/status` — staged / unstaged / untracked files; first three diffs auto-expand.
- **Per-file last-commit strip** above every file viewer when the served root is a repo — `short_sha · subject · author · time`, with a `Modified locally` pill when the file is dirty, an `Untracked` pill when it isn't tracked, and a `History` link to the path-filtered commits list.
- **Code | Blame tabs** on text files — switch the file view to `?view=blame` to see per-line authorship grouped into commit chunks. Locally-modified lines are marked as `Working tree · uncommitted` and styled distinctly so the dirty overlay is unambiguous.
- **Path-filtered commits** at `/git/commits?path=<file>` — sticky banner naming the filter with a `[× clear]` affordance; the same `Modified locally` / `Untracked` pill from the file viewer appears as a status row.

The capability is **strictly gated** on a `.git` entry at the served root itself — ancestor `.git` directories are not walked. When the gate is not satisfied, every `/api/git/*` endpoint returns `not_a_repo` and the SPA hides all git affordances, so users of non-repo directories see exactly no change.

The git surface is **read-only**: no `checkout`, `commit`, `stage`, `fetch`, `push`, or any other write operation exists. The implementation uses [go-git](https://github.com/go-git/go-git), so the binary still has no runtime dependency on the `git` CLI.

## Security model

`explorer` is designed for trusted, local use:

- **Read-only by default.** Without `--write` the only way a request could change a file, `PUT /raw/<path>`, answers `403 read_only` and the binary never modifies the served tree. With `--write` a login is always required, saves must pass the same `Origin` check and carry the ETag of the version being replaced, and nothing inside `.git/` can be written. Creating, renaming and deleting (`POST /api/create|rename|delete`) follow the same rules: login, `Origin` check, JSON bodies of at most 4 KB, and every change made through `os.Root` inside the served folder. Uploads (`/api/upload`) follow them too, take chunks of at most 8 MiB, keep their data in a private `.explorer/` folder that is hidden and unreadable through the API, and never replace anything but a regular file.
- **Write mode trusts whoever logs in.** `explorer` never runs any file it serves or writes. But anyone with the password or a session can change, add or replace any file in the served folder outside `.git/` and `.explorer/`, including scripts and their permission bits (an uploaded replacement keeps the old file's execute bit). So they can change what happens the next time you, a cron job, CI or your editor runs something from that folder: `./run.sh`, `make`, `npm run`, `.envrc`, or `.bashrc` if you serve your home folder. Treat the write-mode password like a login to your machine, and serve only the folder you mean to edit.
- **Loopback by default.** `--host` defaults to `127.0.0.1`, so out of the box only your own machine can reach it.
- **Path-traversal containment.** Every path-accepting endpoint resolves the request relative to the served root, rejects `..` and absolute paths, and follows symlinks only if the resolved target stays inside the root. Symlinks pointing outside the root are silently dropped from listings and return `400 outside_root` when accessed directly.
- **Optional password.** Without `EXPLORER_PASSWORD` there is no authentication at all and no per-file ACL. With it, a single shared password gates every `/api/` and `/raw/` route; the session cookie is `HttpOnly` and `SameSite=Strict`, failed logins are slowed per client address, and non-`GET` requests from another origin are refused.
- **Plain HTTP.** The password and the session cookie travel unencrypted. That is fine on a trusted home network and not fine on public Wi-Fi; there is no TLS yet.
- **`/raw/` is sandboxed.** Every `/raw/` response carries `Content-Security-Policy: sandbox` and `X-Content-Type-Options: nosniff`, and HTML, XHTML, SVG and XML files are sent as downloads (`Content-Disposition: attachment`). Opening such a file's `/raw/` address directly therefore downloads it instead of rendering it; the in-app viewer still shows its source.

Without a password, **`--host 0.0.0.0` exposes every file under the served root to anyone who can reach your machine on the network.** Only do this on a network you trust. Do not expose `explorer` to the public internet, with or without a password.

## Development

Two-process dev workflow: Go server on `:8080` + Vite dev server on `:5173` proxying API/raw paths to the Go server.

```bash
make dev-server       # builds and runs the Go binary against ./testdata
make dev-web          # starts the Vite dev server on :5173 (run alongside dev-server)
make test             # go test ./cmd/... ./internal/...
make web-commit       # rebuild the embedded SPA and stage internal/server/ui/dist/
make clean            # remove ./explorer and internal/server/ui/dist

# Git-reader capability
make sample-repo      # (re)generate ./testdata/sample-repo with deterministic commits
make dev-git-server   # run the Go binary against the sample git repo (depends on sample-repo)
make e2e              # build + sample-repo + run Playwright e2e suite (chromium)
make e2e-deps         # one-time: install playwright browser system libs (needs sudo on linux)
```

### End-to-end tests

The `make e2e` target builds the binary, regenerates the sample-repo fixture (deterministic SHAs), and runs Playwright against several instances of the binary — one pointed at the sample repo, one at a non-repo directory, one behind a password, and three with `--write` serving throwaway folders in the OS temp directory (editing, file management, and upload) — to exercise the git surface, the login and the editor end to end. On a fresh machine run `make e2e-deps` once to install the browser system libraries (this uses `sudo`). The Playwright workspace lives under `e2e/` and is independent of the SPA's `package.json` so SPA builds don't pull Playwright as a transitive dev dep.

`internal/server/ui/dist/` is committed to source control so module-proxy installs (`go install`, `go run`) ship a working SPA. **Run `make web-commit` whenever you change anything under `web/src/`** so the embedded build stays in sync.

## Out-of-scope (v1)

These are intentionally deferred:

- File watcher / live reload
- Search across files
- ~~Syntax highlighting for code~~ ✓ shipped — Go, TypeScript, Python, Kotlin, Swift, Rust, and 35+ more languages plus JSON/TOML/GraphQL/Protobuf; see `web/src/components/syntax/grammars.ts` for the full list
- README auto-render in folder listings
- Tree pagination per folder
- Multi-user accounts (a single optional shared password exists)
- Uploading several files or folders at once, drag-and-drop, moving between folders and a trash (saving, creating, renaming, deleting and uploading one file with `--write` exist)
- PDF, Office, video, audio preview

## Troubleshooting

**"connection refused" on port 8080 in Docker**

Make sure the `command` in `docker-compose.yml` includes `--host 0.0.0.0`. The default loopback bind is not reachable through Docker's port mapping.

**`GET /` returns a plain-text 404 (`404 page not found`) after a local build**

The embedded SPA is empty. Run `make build` (not just `go build`) to build the frontend and embed it. If you got the binary via `go install ...@latest` and still see this, the published `internal/server/ui/dist/` is empty — please open an issue, this should not happen.

**Symlink file is missing from listing**

Symlinks whose targets resolve outside the served root are silently omitted from directory listings and return a `400 outside_root` error when accessed directly — this is intentional path-traversal containment.

## Contributing

Issues and pull requests are welcome.

- Run `make test` before submitting a PR.
- If your PR touches `web/src/`, run `make web-commit` and include the regenerated `internal/server/ui/dist/` in the same commit. The embedded SPA is shipped via the Go module proxy, so a stale `dist/` means `go install` users get an outdated frontend against an updated API.

## License

[MIT](LICENSE) © anantadwi13
