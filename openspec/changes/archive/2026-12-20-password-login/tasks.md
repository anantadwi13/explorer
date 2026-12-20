## 1. Server: access control

- [x] 1.1 Add `internal/server/auth`: password holder (SHA-256 + constant-time compare), in-memory session store (32-byte tokens, 30-day sliding expiry, sweep), serialised login check with a 1 s delay on failure (delay injectable for tests)
- [x] 1.2 Let `server.New` take options (password); keep `server.New(root)` behaviour when none is given
- [x] 1.3 Add `POST /api/login` (JSON body, 204 + cookie, 401, 400, 404 without a password)
- [x] 1.4 Wrap the mux: `Origin`/`Host` check for non-`GET`/`HEAD`/`OPTIONS`, then the session gate for `/api/*` and `/raw/*` except `POST /api/login`
- [x] 1.5 Add `unauthorized` and `forbidden_origin` to `errors.go`
- [x] 1.6 Go tests for every `access-control` scenario, including unknown `/api/` paths, forged cookies, restart, parallel failed logins, IP and `.local` hosts, `Origin: null`

## 2. Server: `/raw/` headers

- [x] 2.1 In `serveRaw`, set `Content-Security-Policy: sandbox` and `X-Content-Type-Options: nosniff`, and set them on `/raw/` error responses too
- [x] 2.2 Set `Content-Disposition: attachment; filename*=UTF-8''…` for HTML, XHTML, SVG and XML, in both working-tree and `?ref=` modes
- [x] 2.3 Update `TestRaw*` expectations and add tests for each script-capable type, a non-ASCII name, and an image without the header

## 3. CLI

- [x] 3.1 Read `EXPLORER_PASSWORD` in `main.go` (unset or empty = no password) and pass it to the server
- [x] 3.2 Banner, lock line, plain-HTTP warning and non-loopback wording as in the `cli` delta; never print the password
- [x] 3.3 Add the `Environment:` section to `--help`
- [x] 3.4 Tests for startup output with no password, an empty one and a set one, and for `--help`

## 4. SPA

- [x] 4.1 Add `unauthorized` and `forbidden_origin` to `ApiError` in `web/src/api/types.ts`; add a `login(password)` call
- [x] 4.2 Redirect to `/login?next=…` from the API client on `unauthorized` (one place, history replace)
- [x] 4.3 Add the `/login` page (outside `Layout`), with safe `next` handling, disabled button while pending, error state, theme and touch targets
- [x] 4.4 Unit tests for the login page and the redirect, including the `next` rejection cases

## 5. End-to-end

- [x] 5.1 Add a Playwright project that runs the binary with `EXPLORER_PASSWORD` on its own port
- [x] 5.2 E2E: logged-out deep link → login → back to the file; wrong password; `/raw/` without a session is 401
- [x] 5.3 E2E (existing projects): an `.html` file still shows as code in the viewer; its `/raw/` response has the attachment and sandbox headers

## 6. Docs

- [x] 6.1 README: usage with `EXPLORER_PASSWORD`, security model (no longer "no authentication"; plain-HTTP caveat), `/raw/` download behaviour for HTML/SVG
- [x] 6.2 `docker-compose.yml`: commented `EXPLORER_PASSWORD` example
- [x] 6.3 CLAUDE.md: replace "never sets `Content-Disposition`", mention the gate and the `access-control` spec

## 7. Verification

- [x] 7.1 `make build`, `make test`, web `npm test`, `npm run lint`, `npx tsc -b`, `make e2e`
- [x] 7.2 Manual check on a phone over the network with a password: login, browse, deep link, wrong password delay
- [x] 7.3 Re-record the demo GIFs with the existing timelines (no new scene for login)
- [x] 7.4 Self-review the diff against the specs, then `openspec validate password-login`
