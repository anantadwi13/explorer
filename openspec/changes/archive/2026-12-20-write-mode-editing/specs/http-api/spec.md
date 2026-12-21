## MODIFIED Requirements

### Requirement: Raw file streaming endpoint

The server SHALL expose `GET /raw/<path>` which streams the file's bytes with a `Content-Type` header set from MIME detection. In write mode the same path SHALL also accept `PUT` to save a text file, as defined by the `write-mode` capability's "Saving a text file" requirement; without write mode `PUT` SHALL answer `read_only`. Methods other than `GET`, `HEAD` and `PUT` SHALL answer HTTP 405 with error `bad_request`. Every `/raw/` response, in both modes and including error responses, SHALL carry `Content-Security-Policy: sandbox` and `X-Content-Type-Options: nosniff`. When the served `Content-Type` is `text/html`, `application/xhtml+xml`, `image/svg+xml`, `text/xml` or `application/xml` (ignoring parameters such as `charset`), the response SHALL also carry `Content-Disposition: attachment; filename*=UTF-8''<file's base name, percent-encoded>`. For every other type the endpoint SHALL NOT set `Content-Disposition`. The endpoint SHALL NOT inspect query parameters other than the optional `ref` parameter described below.

When `ref` is absent, the endpoint serves the working-tree file and SHALL apply the path-traversal and symlink-containment rules from the `path-resolver` capability.

The endpoint SHALL accept an OPTIONAL `ref` query parameter following the same syntax and resolution rules as `/api/meta?ref=` (branch name, tag name, full SHA, unambiguous SHA prefix, or any of the above with a `^` suffix for the first parent). When `ref` is present, the endpoint SHALL stream the bytes of the blob at `<path>` in the named commit's tree with `Content-Type` set from MIME detection. The endpoint SHALL bypass the filesystem path-resolver in this mode; containment is guaranteed structurally by git-tree lookup (see the `path-resolver` capability's two-mode containment requirement). The same `not_found` / `unknown_ref` error envelope as `/api/meta` applies.

The endpoint SHALL support byte-range requests in both modes: it advertises `Accept-Ranges: bytes`, answers a satisfiable `Range` with HTTP 206, and sends an `ETag` so that `If-Range` with a stale value yields the whole file (HTTP 200). It SHALL send `Cache-Control: no-cache` so that clients revalidate before reusing a copy.

Two limitations are accepted. A working-tree file that is overwritten in place while a response is being streamed can yield a mix of old and new bytes, because validators are only checked when a request starts. A client whose connection goes silent without closing may stall until it gives up on that connection, which the server cannot force.

#### Scenario: Resuming a paused download

- **WHEN** a client requests `GET /raw/<path>` with `Range: bytes=<offset>-` and `If-Range` set to the earlier `ETag`
- **AND** the file is unchanged
- **THEN** the response is HTTP 206 with a `Content-Range` header and only the bytes from `<offset>`

#### Scenario: File changed while the download was paused

- **WHEN** the same request is made after the file changed
- **THEN** the response is HTTP 200 with the whole new file

#### Scenario: Image bytes for inline display

- **WHEN** an `<img src="/raw/images/logo.png">` element is rendered by the SPA
- **AND** the file exists under the served root
- **THEN** the response is HTTP 200 with `Content-Type: image/png` (or the correct image mime)
- **AND** the body is the raw PNG bytes
- **AND** no `Content-Disposition` header is set
- **AND** `Content-Security-Policy: sandbox` is set

#### Scenario: Bytes for a download link

- **WHEN** the user clicks `<a href="/raw/archive.zip" download="archive.zip">Download</a>`
- **THEN** the same endpoint responds with HTTP 200 and the file bytes
- **AND** the response sets `Content-Type` for the file
- **AND** the browser saves the file to disk because of the `download` attribute on the link

#### Scenario: Direct address-bar access

- **WHEN** a user opens `/raw/<path>` directly in the browser address bar for a type that cannot run scripts
- **THEN** the response is the bare bytes
- **AND** the browser handles them according to its own MIME defaults (display, save, etc.)
- **AND** anything it renders runs sandboxed, without scripts and without explorer's cookies

#### Scenario: Script-capable file is sent as a download

- **WHEN** a client requests `GET /raw/site/index.html`
- **THEN** the response has `Content-Type: text/html; charset=utf-8`
- **AND** `Content-Disposition: attachment; filename*=UTF-8''index.html`
- **AND** `Content-Security-Policy: sandbox`

#### Scenario: SVG at a commit is sent as a download

- **WHEN** a client requests `GET /raw/logo.svg?ref=main` and the blob exists
- **THEN** the response has `Content-Disposition: attachment; filename*=UTF-8''logo.svg`

#### Scenario: Non-ASCII file name

- **WHEN** a client requests `GET /raw/página.html`
- **THEN** the response has `Content-Disposition: attachment; filename*=UTF-8''p%C3%A1gina.html`

#### Scenario: SPA viewers are unaffected

- **WHEN** the SPA loads an `.html` or `.svg` file's text with `fetch('/raw/…')` for the code viewer
- **THEN** the text is shown as before, because `fetch` ignores `Content-Disposition` and the sandbox policy

#### Scenario: Raw bytes at a commit

- **WHEN** the SPA requests `GET /raw/README.md?ref=<full-sha>`
- **AND** the file existed at that commit
- **THEN** the response is HTTP 200 streaming the blob bytes of `README.md` from that commit's tree
- **AND** `Content-Type` is set from MIME detection on those bytes

#### Scenario: Raw bytes at a parent commit (`^` suffix)

- **WHEN** the SPA requests `GET /raw/old/name.md?ref=<sha>%5E`
- **AND** the commit has a parent containing `old/name.md`
- **THEN** the response is HTTP 200 streaming the bytes from the parent's tree

#### Scenario: Raw bytes at a branch tip

- **WHEN** the SPA requests `GET /raw/README.md?ref=main`
- **AND** the branch tip's tree contains `README.md`
- **THEN** the response is HTTP 200 streaming the blob bytes at the branch tip
- **AND** `Content-Type` is set from MIME detection on those bytes

#### Scenario: Raw `ref` on a non-repo root

- **WHEN** the SPA requests `GET /raw/<path>?ref=<sha>` and the served root has no `.git`
- **THEN** the response is a typed `unknown_ref` error (HTTP 404)

#### Scenario: Raw `ref` path-escape is structurally bounded

- **WHEN** the SPA requests `GET /raw/../etc/passwd?ref=<sha>`
- **THEN** the response is a typed `not_found` error (no such path in the git tree)
- **AND** no filesystem access is attempted in the `ref`-scoped code path

### Requirement: Error responses

API endpoints SHALL return typed errors for predictable failure modes so the SPA can render specific messages. Recognised error types: `not_found`, `permission_denied`, `outside_root`, `not_regular`, `too_large`, `not_utf8`, `unknown_ref`, `unauthorized`, `forbidden_origin`, `read_only`, `forbidden_path`, `conflict`. Unknown failures SHALL surface as a generic `internal_error`.

The `unknown_ref` type SHALL be returned when an endpoint that accepts a `ref` parameter receives a value that does not resolve to a commit (unknown SHA, ambiguous prefix, malformed value, or `ref` set on a served root with no git repository). HTTP status for `unknown_ref` is 404.

The `unauthorized` type SHALL be returned with HTTP 401 when a password is configured and a gated request has no valid session, or when a login attempt fails (see the `access-control` capability). The `forbidden_origin` type SHALL be returned with HTTP 403 when a request's `Origin` does not match its `Host`.

#### Scenario: Path does not exist

- **WHEN** a request arrives for a path that does not exist under the served root
- **THEN** the response is a typed `not_found` error (HTTP 404)

#### Scenario: Path exists but is not readable

- **WHEN** a request arrives for a path the server process lacks read permission for
- **THEN** the response is a typed `permission_denied` error (HTTP 403)

#### Scenario: Path resolves to neither file nor directory

- **WHEN** a request resolves to a special file (socket, device, fifo)
- **THEN** the response is a typed `not_regular` error (HTTP 400)

#### Scenario: SPA surfaces typed errors

- **WHEN** the SPA receives any of the typed errors above
- **THEN** the viewer renders a specific message corresponding to the error type
- **AND** does NOT show a generic placeholder

#### Scenario: Unknown ref

- **WHEN** an endpoint that accepts `ref` receives a value that does not resolve to a commit
- **THEN** the response is a typed `unknown_ref` error (HTTP 404)
- **AND** the `error` field of the response body is the string `unknown_ref`

#### Scenario: Request without a session

- **WHEN** a password is configured and a request to `/api/meta?path=README.md` has no valid session
- **THEN** the response is a typed `unauthorized` error (HTTP 401)

#### Scenario: Cross-origin write

- **WHEN** a `POST` request carries an `Origin` whose host differs from `Host`
- **THEN** the response is a typed `forbidden_origin` error (HTTP 403)

The `read_only` type SHALL be returned with HTTP 403 when a request would change a file and the binary was not started with `--write`. The `forbidden_path` type SHALL be returned with HTTP 403 when a change targets a path that can never be written, such as anything inside `.git/`. The `conflict` type SHALL be returned with HTTP 412 when a save's `If-Match` does not match the file's current `ETag`.

#### Scenario: Save on a read-only server

- **WHEN** the binary runs without `--write` and a client sends `PUT /raw/notes.md`
- **THEN** the response is a typed `read_only` error (HTTP 403)

#### Scenario: Save that conflicts

- **WHEN** a save's `If-Match` names an older version of the file
- **THEN** the response is a typed `conflict` error (HTTP 412)

#### Scenario: Unsupported method on raw

- **WHEN** a client sends `DELETE /raw/notes.md`
- **THEN** the response is HTTP 405 with error `bad_request`

