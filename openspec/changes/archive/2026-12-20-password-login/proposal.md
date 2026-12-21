## Why

Explorer is meant to be opened from a phone over the home network, but anyone who can reach the port can read every served file. The planned write mode (edit, rename, delete, upload) makes that unacceptable, so a login has to exist first, and be tested on its own, before anything can change files.

This is the first of four changes: password login, then `--write` with editing, then file management, then upload. See `openspec/ROADMAP.md`.

## What Changes

- Setting the `EXPLORER_PASSWORD` environment variable turns on login. An empty value counts as unset. Every API route and `/raw/` then answer `401 unauthorized` until the browser has logged in. The SPA shell and its static assets stay public, because they contain no file data.
- Without `EXPLORER_PASSWORD`, `explorer <dir>` behaves exactly as today: no login.
- New `POST /api/login` takes the password and sets an `HttpOnly`, `SameSite=Strict` session cookie. Sessions are kept in memory and end when the server restarts.
- Failed logins are slowed down for everyone (one guess per second at most), not per IP.
- Requests that are not `GET`/`HEAD` are refused when their `Origin` header names a different host than the request's `Host`.
- The SPA shows a login screen when the server answers `unauthorized`, and returns to the page you asked for after login.
- `/raw/` always sends `Content-Security-Policy: sandbox`, and sends `Content-Disposition: attachment` for types that can run scripts (HTML, SVG, XHTML, XML). **BREAKING** for anyone who opened an `.html` or `.svg` file through its `/raw/` address to view it: it now downloads instead.
- Startup output says whether a password is required, and warns that it travels over plain HTTP. `--help` documents `EXPLORER_PASSWORD`. The banner no longer claims "no auth" when a password is set.

Not in this change: `--write` and its generated password (change 2), logout button, TLS (roadmap).

## Capabilities

### New Capabilities

- `access-control`: the optional password, login endpoint, sessions, failed-login slow-down, the gate in front of API and raw routes, and the `Origin` check.

### Modified Capabilities

- `cli`: startup output and `--help` describe the password; the banner text depends on it.
- `http-api`: `/raw/` gains the sandbox and attachment headers (replacing "never sets `Content-Disposition`"); the error envelope gains `unauthorized`.
- `web-ui`: a login screen.

## Impact

- Go: new `internal/server/auth` package (sessions, password check, slow-down); `server.New` takes options; middleware in `routes.go`; header changes in `raw.go`; `errors.go`; `cmd/explorer/main.go`. Standard library only.
- SPA: `web/src/api/` (`unauthorized` in the error union, a login call), a new login page and route, redirect on `unauthorized`. Embedded `dist/` rebuilt.
- Tests: Go unit tests, SPA unit tests, a new e2e project running with a password.
- Docs: README security model and usage, `docker-compose.yml` note, CLAUDE.md (the `/raw/` header rule), `openspec/ROADMAP.md`.
