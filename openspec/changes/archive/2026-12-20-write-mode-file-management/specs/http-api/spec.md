## MODIFIED Requirements

### Requirement: Error responses

API endpoints SHALL return typed errors for predictable failure modes so the SPA can render specific messages. Recognised error types: `not_found`, `permission_denied`, `outside_root`, `not_regular`, `too_large`, `not_utf8`, `unknown_ref`, `unauthorized`, `forbidden_origin`, `read_only`, `forbidden_path`, `conflict`, `exists`, `invalid_name`. Unknown failures SHALL surface as a generic `internal_error`.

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

#### Scenario: Name already taken

- **WHEN** a create or rename in write mode targets a name that already exists in that folder
- **THEN** the response is a typed `exists` error (HTTP 409)

#### Scenario: Name not allowed

- **WHEN** a create or rename in write mode gives a name such as `a/b`, `..` or `.git`
- **THEN** the response is a typed `invalid_name` error (HTTP 400)
