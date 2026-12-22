# explorer

[![Go version](https://img.shields.io/github/go-mod/go-version/anantadwi13/explorer)](go.mod)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A single-binary local directory browser — point it at a folder, open the URL, read everything in place from your phone on the same Wi-Fi.

> ⚠ **Playground / personal use only.** No auth by default, no TLS, no security audit. Run it on loopback (the default) or a trusted LAN — never on the public internet, behind a tunnel, or on a shared host. See the [security model](docs/security.md).

<p align="center">
  <img src="docs/desktop.gif" alt="explorer on the desktop: browse a git repo, open a markdown file, switch to dark theme, preview a binary, drill into a commit diff, and inspect per-file blame from the file viewer" width="820"/>
</p>

<p align="center">
  <img src="docs/mobile.gif" alt="explorer on mobile: open a markdown file, scroll, browse the tree, jump to the commits list via the branch picker, and switch a text file to its blame view" width="320"/>
</p>

## Features

- Read-only by default; `--write` adds an in-browser editor, create/rename/delete and resumable uploads
- Markdown (GFM), syntax highlighting for 35+ languages, inline images, PDF reading, download for everything else
- Mobile-first layout, deep-linkable URLs, light / dark / system theme
- Git browsing when the folder is a repo: commits, branches/tags, diffs, status, file history, blame
- Optional password login
- Single static binary — no runtime dependencies, no accounts, no cloud

## Install

Download the latest release for your OS and CPU (Linux / macOS):

```bash
TAG=$(curl -sI https://github.com/anantadwi13/explorer/releases/latest | grep -i '^location:' | sed 's|.*/tag/||' | tr -d '\r')
OS=$(uname -s | tr '[:upper:]' '[:lower:]')
ARCH=$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')
curl -fL -o explorer "https://github.com/anantadwi13/explorer/releases/download/$TAG/explorer_${TAG}_${OS}_${ARCH}"
chmod +x explorer
./explorer .
```

Windows binaries and every other build are on the [Releases page](https://github.com/anantadwi13/explorer/releases).

Or with Go 1.27+:

```bash
go install github.com/anantadwi13/explorer/cmd/explorer@latest
```

Archives, checksums, macOS/Windows first-launch warnings, Docker and building from source: see [docs/install.md](docs/install.md).

## Quick start

```bash
explorer .                                   # serve the current folder on http://127.0.0.1:8080
explorer ~/docs --port 9000                  # another folder and port
EXPLORER_PASSWORD='a-long-passphrase' \
  explorer . --host 0.0.0.0                  # reachable on your LAN, behind a password
explorer . --write                           # allow editing (always needs a login)
```

Or run it with Docker, without installing anything:

```bash
docker run --rm -p 127.0.0.1:8080:8080 -v "$PWD:/data:ro" \
  ghcr.io/anantadwi13/explorer:latest /data --host 0.0.0.0
```

This serves the current folder, read-only, on http://127.0.0.1:8080. Keep `--host 0.0.0.0`: without it the server is unreachable from outside the container.

| Flag / env | Default | Description |
|------------|---------|-------------|
| `--port` | `8080` | TCP port to listen on |
| `--host` | `127.0.0.1` | Address to bind to |
| `--write` | off | Allow changing files; generates a password if `EXPLORER_PASSWORD` is unset |
| `--version`, `-v` | — | Print version and exit |
| `EXPLORER_PASSWORD` | unset | Require this password (≥ 10 characters) to log in |

## Documentation

- [Installation](docs/install.md) — every download option, verification, Docker, troubleshooting
- [Usage](docs/usage.md) — flags, password login, serving on a network
- [Write mode](docs/write-mode.md) — editing, file management, uploads
- [Git browsing](docs/git.md) — what appears when the folder is a git repo
- [Security model](docs/security.md) — what is and isn't protected
- [Development](docs/development.md) — building, testing, contributing

## License

[MIT](LICENSE) © anantadwi13
