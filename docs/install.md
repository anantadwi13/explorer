# Installing explorer

- [Download the binary](#download-the-binary)
- [Download the archive](#download-the-archive)
- [Verify the download](#verify-the-download)
- [With Go](#with-go)
- [From source](#from-source)
- [Docker / Docker Compose](#docker--docker-compose)
- [Troubleshooting](#troubleshooting)

## Download the binary

Bare binary, no extract step. The quickest way picks the latest release and your OS/CPU automatically:

```bash
# Linux / macOS
TAG=$(curl -sI https://github.com/anantadwi13/explorer/releases/latest | grep -i '^location:' | sed 's|.*/tag/||' | tr -d '\r')
OS=$(uname -s | tr '[:upper:]' '[:lower:]')
ARCH=$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')
curl -fL -o explorer "https://github.com/anantadwi13/explorer/releases/download/$TAG/explorer_${TAG}_${OS}_${ARCH}"
chmod +x explorer && ./explorer ./
```

```powershell
# Windows (PowerShell, amd64)
$TAG = (Invoke-RestMethod https://api.github.com/repos/anantadwi13/explorer/releases/latest).tag_name
Invoke-WebRequest -Uri "https://github.com/anantadwi13/explorer/releases/download/$TAG/explorer_${TAG}_windows_amd64.exe" -OutFile explorer.exe
.\explorer.exe .
```

To pin a version instead, replace `<TAG>` with a release version from the [Releases page](https://github.com/anantadwi13/explorer/releases) (e.g. `v0.6.0`).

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

## Download the archive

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

## Verify the download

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

## With Go

Requires Go 1.27+.

```bash
go install github.com/anantadwi13/explorer/cmd/explorer@latest
```

This drops an `explorer` binary in `$GOBIN` (or `$GOPATH/bin` — make sure it is on your `PATH`). Pin a specific version with `@v0.3.0` instead of `@latest` if you prefer.

To try it without installing:

```bash
go run github.com/anantadwi13/explorer/cmd/explorer@latest <dir>
```

## From source

Requires Go 1.27+ and Node 22+.

```bash
git clone https://github.com/anantadwi13/explorer.git
cd explorer
make build      # builds the SPA, embeds it, produces ./explorer
./explorer <dir>
```

See [development.md](development.md) for the dev workflow.

## Docker / Docker Compose

Each release publishes an image for `linux/amd64` and `linux/arm64` to `ghcr.io/anantadwi13/explorer`, tagged with the release tag. `latest` is the newest stable release. To serve the current directory on `http://localhost:8080`:

```bash
docker run --rm -p 127.0.0.1:8080:8080 -v "$PWD:/data:ro" \
  ghcr.io/anantadwi13/explorer:latest /data --host 0.0.0.0
```

To build the image from a clone of the repository instead:

```bash
docker compose up --build
```

Then open `http://localhost:8080`. The `docker-compose.yml` bind-mounts the current directory into `/data` (read-only) and runs:

```
explorer /data --host 0.0.0.0 --port 8080
```

**`--host 0.0.0.0` is mandatory inside the container.** With the default `127.0.0.1`, the server listens only on the container's loopback interface and Docker's port mapping cannot reach it.

## Troubleshooting

**"connection refused" on port 8080 in Docker**

Make sure the `command` in `docker-compose.yml` includes `--host 0.0.0.0`. The default loopback bind is not reachable through Docker's port mapping.

**`GET /` returns a plain-text 404 (`404 page not found`) after a local build**

The embedded SPA is empty. Run `make build` (not just `go build`) to build the frontend and embed it. If you got the binary via `go install ...@latest` and still see this, the published `internal/server/ui/dist/` is empty — please open an issue, this should not happen.

**Symlink file is missing from listing**

Symlinks whose targets resolve outside the served root are silently omitted from directory listings and return a `400 outside_root` error when accessed directly — this is intentional path-traversal containment. See [security.md](security.md).
