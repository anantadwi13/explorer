# access-control Specification

## Purpose
The optional password that protects a running `explorer`. When `EXPLORER_PASSWORD` is set, every `/api/` and `/raw/` request needs a session obtained from `POST /api/login`; the SPA shell stays public and shows a login screen. Defines the session cookie, the failed-login slow-down, and the `Origin` check that refuses cross-origin requests that change state.
## Requirements
### Requirement: Optional password

The server SHALL require a login when, and only when, a password is configured. The password comes from the `EXPLORER_PASSWORD` environment variable, read once at startup. An unset variable, or one set to the empty string, SHALL mean no password. A non-empty variable SHALL be used as the password exactly as given; it SHALL have at least 10 characters (Unicode code points), and a shorter one SHALL make the binary print `error: EXPLORER_PASSWORD must be at least 10 characters` to stderr and exit with status 1 without serving, and without printing the value. When the binary is started with `--write` (see the `write-mode` capability) and `EXPLORER_PASSWORD` is unset or empty, the binary SHALL generate a password at startup: 12 characters drawn with a cryptographic random source, without bias, from the 32 characters `23456789abcdefghijkmnpqrstuvwxyz`, formatted as three groups of four joined by `-`; the formatted string, dashes included, is the password. A password SHALL never be generated without `--write`. Without a password the server SHALL behave as if this capability did not exist: no route answers `unauthorized` and no cookie is required.

#### Scenario: Password too short

- **WHEN** the binary starts with `EXPLORER_PASSWORD=short`
- **THEN** it prints `error: EXPLORER_PASSWORD must be at least 10 characters` to stderr and exits with status 1
- **AND** it does not listen on any port

#### Scenario: No password configured

- **WHEN** the binary starts without `EXPLORER_PASSWORD`
- **AND** a client requests `GET /api/tree?path=` with no cookie
- **THEN** the response is HTTP 200 with the listing

#### Scenario: Empty variable counts as unset

- **WHEN** the binary starts without `--write` and with `EXPLORER_PASSWORD` set to the empty string
- **AND** a client requests `GET /api/tree?path=` with no cookie
- **THEN** the response is HTTP 200 with the listing

#### Scenario: Password configured

- **WHEN** the binary starts with `EXPLORER_PASSWORD=s3cret-long-phrase`
- **AND** a client requests `GET /api/tree?path=` with no cookie
- **THEN** the response is HTTP 401 with error `unauthorized`

#### Scenario: Write mode without a password generates one

- **WHEN** the binary starts with `--write` and without `EXPLORER_PASSWORD`
- **THEN** a request to a gated path with no cookie answers HTTP 401 with error `unauthorized`
- **AND** logging in with the password printed at startup succeeds

#### Scenario: Generated passwords differ per start

- **WHEN** the binary is started twice with `--write` and without `EXPLORER_PASSWORD`
- **THEN** the two printed passwords differ
- **AND** each matches `^[2-9a-kmnp-z]{4}-[2-9a-kmnp-z]{4}-[2-9a-kmnp-z]{4}$`

#### Scenario: Write mode with an own password

- **WHEN** the binary starts with `--write` and `EXPLORER_PASSWORD=s3cret-long-phrase`
- **THEN** that password logs in
- **AND** no password is generated

### Requirement: Gated and public routes

When a password is configured, every request whose path starts with `/api/` or `/raw/` SHALL require a valid session, except `POST /api/login`. This SHALL hold for `/api/` paths that match no handler. Paths served by the static SPA handler (the SPA shell, client routes such as `/view/*` and `/git/*`, and built assets) SHALL be served without a session, because they contain no file data. A request without a valid session to a gated path SHALL receive HTTP 401 with the `unauthorized` error envelope, never a redirect.

#### Scenario: Raw bytes need a session

- **WHEN** a password is configured
- **AND** a client requests `GET /raw/README.md` with no cookie
- **THEN** the response is HTTP 401 with error `unauthorized`
- **AND** the body does not contain any of the file's bytes

#### Scenario: Git endpoints need a session

- **WHEN** a password is configured and the served root is a git repository
- **AND** a client requests `GET /api/git/commits` with no cookie
- **THEN** the response is HTTP 401 with error `unauthorized`

#### Scenario: Unknown API path needs a session

- **WHEN** a password is configured
- **AND** a client requests `GET /api/does-not-exist` with no cookie
- **THEN** the response is HTTP 401 with error `unauthorized`

#### Scenario: SPA shell is public

- **WHEN** a password is configured
- **AND** a client requests `GET /view/notes/todo.md` with no cookie
- **THEN** the response is HTTP 200 with the SPA's `index.html`

#### Scenario: Session grants access

- **WHEN** a password is configured
- **AND** a client requests `GET /api/tree?path=` with a valid session cookie
- **THEN** the response is HTTP 200 with the listing

### Requirement: Login endpoint and session cookie

The server SHALL expose `POST /api/login` accepting a JSON body `{"password": "<string>"}`. The password SHALL be compared in constant time. On a match the server SHALL create a session identified by at least 32 random bytes from a cryptographic source, and SHALL answer HTTP 204 with a cookie named `explorer_session` that has `Path=/`, `HttpOnly`, `SameSite=Strict` and `Max-Age=2592000`. A session SHALL stay valid until 30 days after its last use or until the server stops; sessions SHALL be kept in memory only. On a mismatch the server SHALL answer HTTP 401 with error `unauthorized` and SHALL NOT set a cookie. A malformed body SHALL answer HTTP 400 with error `bad_request`. When no password is configured, `POST /api/login` SHALL answer HTTP 404 with error `not_found`.

#### Scenario: Correct password

- **WHEN** a password is configured
- **AND** a client sends `POST /api/login` with the correct password
- **THEN** the response is HTTP 204
- **AND** it sets `explorer_session` with `HttpOnly`, `SameSite=Strict`, `Path=/`

#### Scenario: Wrong password

- **WHEN** a client sends `POST /api/login` with a wrong password
- **THEN** the response is HTTP 401 with error `unauthorized`
- **AND** no `Set-Cookie` header is sent

#### Scenario: Forged cookie

- **WHEN** a client requests a gated path with `explorer_session` set to a value the server never issued
- **THEN** the response is HTTP 401 with error `unauthorized`

#### Scenario: Sessions end on restart

- **WHEN** the server restarts
- **AND** a client sends a cookie issued before the restart
- **THEN** the response to a gated path is HTTP 401 with error `unauthorized`

#### Scenario: Login without a configured password

- **WHEN** no password is configured
- **AND** a client sends `POST /api/login`
- **THEN** the response is HTTP 404 with error `not_found`

### Requirement: Failed logins are slowed down

The server SHALL check the login attempts of one client one at a time. A client is the peer address of the connection: an IPv4 address (an IPv4-mapped IPv6 address counts as IPv4), or the /64 prefix of an IPv6 address. Forwarding headers such as `X-Forwarded-For` SHALL be ignored. A failed attempt SHALL delay its own response by at least one second, and no other attempt from the same client SHALL be checked during that delay. Attempts from other clients SHALL NOT wait for it. A successful attempt SHALL NOT be delayed beyond waiting for earlier attempts from the same client to finish. Clients behind one shared address are one client.

#### Scenario: One wrong password

- **WHEN** a client sends a wrong password
- **THEN** the `401` response arrives no sooner than one second after the request

#### Scenario: Parallel guesses are serialised

- **WHEN** one client sends five wrong passwords at the same moment
- **THEN** the last of the five responses arrives no sooner than five seconds after the requests

#### Scenario: Other clients are not locked out

- **WHEN** a client at `203.0.113.7` keeps sending wrong passwords
- **AND** a client at `198.51.100.2` sends the right password
- **THEN** the second client's `204` response arrives without waiting for the first client's delays

### Requirement: Cross-origin writes are refused

For every request whose method is not `GET`, `HEAD` or `OPTIONS`, the server SHALL compare the host and port in the `Origin` header, when the header is present, with the request's `Host` header, case-insensitively and ignoring the scheme. When they differ, or when `Origin` is `null`, the server SHALL answer HTTP 403 with error `forbidden_origin` without running the handler. A request without an `Origin` header SHALL be allowed through to the normal session check. This check SHALL apply whether or not a password is configured.

#### Scenario: Same origin

- **WHEN** a request `POST /api/login` arrives with `Host: my-explorer.local:8080` and `Origin: http://my-explorer.local:8080`
- **THEN** the request is handled normally

#### Scenario: IP address origin

- **WHEN** a request `POST /api/login` arrives with `Host: 192.168.1.10:8080` and `Origin: http://192.168.1.10:8080`
- **THEN** the request is handled normally

#### Scenario: Another website

- **WHEN** a request `POST /api/login` arrives with `Host: 192.168.1.10:8080` and `Origin: https://evil.example`
- **THEN** the response is HTTP 403 with error `forbidden_origin`

#### Scenario: Opaque origin

- **WHEN** a request `POST /api/login` arrives with `Origin: null`
- **THEN** the response is HTTP 403 with error `forbidden_origin`

#### Scenario: Non-browser client

- **WHEN** a request `POST /api/login` arrives with no `Origin` header
- **THEN** the request is handled normally

