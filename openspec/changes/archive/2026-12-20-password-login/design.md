## Context

Explorer serves a folder read-only, with no login. Its routes are registered on one `http.ServeMux` in `internal/server/routes.go`: `/api/tree`, `/api/meta`, `/api/git/*`, `/raw/`, and `/` for the embedded SPA (exact asset or `index.html` fallback). `cmd/explorer/main.go` builds the server with `server.New(root)` and prints a banner that says "no auth".

The owner wants to use it from a phone over the network, and to add write access later. Decisions already made with the owner:

| Command | Password | Read | Write |
|---|---|---|---|
| `explorer .` | none | open | off |
| `EXPLORER_PASSWORD=… explorer .` | theirs | login | off |
| `explorer . --write` (change 2) | generated | login | login |
| `EXPLORER_PASSWORD=… explorer . --write` (change 2) | theirs | login | login |

Rule: if there is a password, everything needs login. This change delivers the first two rows. Change 2 adds `--write`, which generates a password when `EXPLORER_PASSWORD` is unset or empty, on top of the same gate.

Constraints: Go standard library only; plain HTTP for now (TLS is on the roadmap); a single user, possibly on several devices.

## Goals / Non-Goals

**Goals:**

- One gate in front of every data route, so no route can be forgotten.
- A password can only be guessed slowly.
- Another website cannot use the login cookie, and a file served from the folder cannot act as the logged-in user.
- The default `explorer <dir>` is unchanged apart from the `/raw/` headers.

**Non-Goals:**

- `--write`, the generated password, and any write endpoint (change 2 onward).
- Logout button and login indicator, TLS, per-IP lockout, `--allowed-origin` for proxies, QR / one-time login link (all in `openspec/ROADMAP.md`).
- Several users or per-folder permissions.

## Decisions

### The gate is middleware around the whole mux, with a short public list

`Server.ServeHTTP` runs the gate before the mux. When a password is configured, a request passes only if it carries a valid session or its path is public:

- public: `POST /api/login`, and everything the static handler serves (`/`, `/view/*`, `/git/*`, `/assets/*`, `index.html`, icons)
- gated: every path starting with `/api/` (including unknown ones), and `/raw/`

A gated request without a session gets `401` with the `unauthorized` error envelope, never a redirect, so `fetch` callers see it plainly.

*Why a deny-by-prefix list rather than wrapping each handler:* a new `/api/…` route is protected without anyone remembering to. *Alternative:* gate the SPA shell too and serve a server-rendered login page. Rejected: the shell holds no file data, and keeping it public lets the SPA own the login screen and the return to the requested page.

### Password from `EXPLORER_PASSWORD`, compared in constant time

`main.go` reads `EXPLORER_PASSWORD` once:

| `EXPLORER_PASSWORD` | Result |
|---|---|
| unset or empty | no password, no login |
| any other value | that value is the password, never printed |

An empty value counts as unset, so `EXPLORER_PASSWORD= explorer .` is a way to switch it off; the startup output always states whether a password is required, so this is never silent. Only `--write` (change 2) generates a password. The server keeps the SHA-256 of the password and compares the SHA-256 of each attempt with `crypto/subtle.ConstantTimeCompare`, which also makes the comparison independent of length.

*Alternative:* a `--password` flag. Rejected: the value would show in the process list. *Alternative:* bcrypt/argon2. Not needed: nothing is stored on disk, and guessing is rate-limited by the slow-down below.

### Sessions: random token in an in-memory map

`POST /api/login` with `{"password": "…"}`. On success: 32 bytes from `crypto/rand`, base64url, stored in a map with an expiry 30 days after last use; reply `204` with

```
Set-Cookie: explorer_session=<token>; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000
```

No `Secure` attribute, because the server speaks plain HTTP (TLS later adds it). Expired entries are dropped when looked up and by an occasional sweep. Sessions vanish on restart, which the owner accepted.

*Why `SameSite=Strict` works here:* a link to explorer from another site arrives without the cookie, but the public SPA shell loads anyway and its own `fetch` calls are same-site, so they carry the cookie. A direct `/raw/` link from elsewhere gets `401`; that is acceptable.

*Alternative:* signed stateless cookies (HMAC). Rejected: in-memory state is simpler and gives revocation on restart for free.

### Failed logins: one global lane, one second per failure

Login checks run one at a time behind a mutex. A wrong password holds the mutex for one second before answering `401 unauthorized` (message "wrong password"). That caps guessing at about one per second from all sources together, about 86,000 a day: enough against a random password of 12+ characters, and the reason the startup output recommends a long one.

*Alternative:* per-IP limits. Deferred (roadmap): behind one router or a proxy every client shares an address, so it is fiddly to get right.

### `Origin` must match `Host` on non-`GET`/`HEAD` requests

For any method other than `GET`, `HEAD` and `OPTIONS`: if the request has an `Origin` header and its `host[:port]` differs from the request's `Host`, answer `403 forbidden_origin`. The scheme is not compared, so a future TLS-terminating proxy does not break it. A request without `Origin` passes (browsers always send it on cross-origin writes; `curl` does not send it and still needs the cookie when a password is set). This applies with or without a password; today it only touches `POST /api/login`, but it is in place for change 2.

Comparing against `Host` rather than the bind address means it works for `127.0.0.1`, a LAN IP, or a name like `my-explorer.local` without configuration. DNS rebinding makes `Origin` and `Host` agree on the attacker's name, but the session cookie belongs to the name the user logged in with, so such requests are not logged in.

### `/raw/` headers: sandbox always, attachment for script-capable types

Every `/raw/` response, working tree or `?ref=`, error or not:

```
Content-Security-Policy: sandbox
X-Content-Type-Options: nosniff
```

and, when the served MIME type is `text/html`, `application/xhtml+xml`, `image/svg+xml`, `text/xml` or `application/xml`:

```
Content-Disposition: attachment; filename*=UTF-8''<percent-encoded base name>
```

The SPA reads `/raw/` with `fetch` and `<img>`, which ignore both headers, so viewing and the Download button are unchanged. Opening such a `/raw/` address directly now downloads HTML/SVG/XML, and anything that does render runs without scripts and without the session. The filename is included so a direct download keeps the file's real name; it is the same name the Download button already uses.

*Why both:* the attachment list covers the types we know; the sandbox covers any type we forget or add later.

### Startup output

With a password:

```
explorer (playground build — password login, no audit; do not expose publicly)
explorer serving /path
  → http://0.0.0.0:8080
  🔒 password required (EXPLORER_PASSWORD)
  ⚠ the password is sent over plain HTTP — fine on a trusted network, not on public Wi-Fi.
  ⚠ host is not loopback — anyone on this network can reach the login page.
```

The non-loopback warning keeps its position; only its ending changes when a password is set ("can reach the login page" instead of "can read these files"). Without a password the output is byte-for-byte what it is today. `--help` gains an `Environment:` section after the flag defaults describing `EXPLORER_PASSWORD`.

### SPA

- `ApiError` gains `unauthorized` and `forbidden_origin`.
- A new `/login` route outside the main layout: one password field (`autocomplete="current-password"`), a submit button, an error line. On success it navigates to `next` (a same-app path only; anything else goes to `/`).
- When any API call answers `unauthorized`, the app navigates to `/login?next=<current path and query>`. This lives in one place in the API client so pages need no changes.
- No logout and no "logged in" indicator yet.

## Risks / Trade-offs

- [Password and cookie readable on an untrusted network over plain HTTP] → startup warning; TLS is the first roadmap item.
- [Someone sending wrong passwords in a loop delays the real user's login by up to a second per queued attempt] → accepted for a personal tool; per-IP lockout is on the roadmap.
- [`/raw/` HTML/SVG opened in a tab now downloads] → intended; the in-app viewer is unchanged. Called out as BREAKING in the proposal.
- [A reverse proxy that rewrites `Host` would trip the `Origin` check on login] → rare by default; `--allowed-origin` is on the roadmap.
- [Many logins create many sessions in memory] → only possible with the password; expired entries are swept.
- [Forgetting that `EXPLORER_PASSWORD` is exported in the shell] → the startup output always states whether a password is required.

## Migration Plan

No data to migrate. Without `EXPLORER_PASSWORD` nothing changes except the `/raw/` headers. Rollback is the previous binary. The demo GIFs do not show `/raw/` addresses or a login, so they stay as they are.

## Open Questions

None.
