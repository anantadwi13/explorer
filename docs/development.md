# Development

Requires Go 1.27+ and Node 22+.

Two-process dev workflow: Go server on `:8080` + Vite dev server on `:5173` proxying API/raw paths to the Go server.

```bash
make build            # full build: SPA → embed → ./explorer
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

## Embedded SPA

`internal/server/ui/dist/` is committed to source control so module-proxy installs (`go install`, `go run`) ship a working SPA. **Run `make web-commit` whenever you change anything under `web/src/`** and include the regenerated `dist/` in the same commit, so `go install` users never get an outdated frontend against an updated API.

## End-to-end tests

The `make e2e` target builds the binary, regenerates the sample-repo fixture (deterministic SHAs), and runs Playwright against several instances of the binary — one pointed at the sample repo, one at a non-repo directory, one behind a password, and three with `--write` serving throwaway folders in the OS temp directory (editing, file management, and upload) — to exercise the git surface, the login and the editor end to end.

On a fresh machine run `make e2e-deps` once to install the browser system libraries (this uses `sudo`). The Playwright workspace lives under `e2e/` and is independent of the SPA's `package.json` so SPA builds don't pull Playwright as a transitive dev dep.

## Specs

Behaviour contracts live under [`openspec/specs/`](../openspec/specs/). Release notes for maintainers are in [RELEASING.md](RELEASING.md).

## Contributing

Issues and pull requests are welcome.

- Run `make test` before submitting a PR.
- If your PR touches `web/src/`, run `make web-commit` (see [Embedded SPA](#embedded-spa)).

## Out of scope (for now)

These are intentionally deferred:

- File watcher / live reload
- Search across files
- README auto-render in folder listings
- Tree pagination per folder
- Multi-user accounts (a single optional shared password exists)
- Uploading several files or folders at once, drag-and-drop, moving between folders and a trash (saving, creating, renaming, deleting and uploading one file with `--write` exist)
- Office, video, audio preview
- PDF text selection, search, links and password entry (PDFs can be read, not interacted with)
