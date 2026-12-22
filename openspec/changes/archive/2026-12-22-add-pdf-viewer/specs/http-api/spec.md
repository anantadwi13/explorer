## ADDED Requirements

### Requirement: Content Security Policy on the SPA

Every response that serves the SPA shell or its static files SHALL carry a `Content-Security-Policy` that allows scripts only from explorer itself (no inline script, no `eval`; WebAssembly compilation allowed), disallows plugins and `<base>`, and still allows remote images. `/raw/` responses SHALL keep their own policy unchanged.

#### Scenario: Shell and assets

- **WHEN** a client requests `/view/README.md` or a file under `/assets/`
- **THEN** the response carries the policy

#### Scenario: Existing features work under the policy

- **WHEN** the user switches theme, views markdown with remote images, edits a file and previews a PDF
- **THEN** the browser reports no policy violation

#### Scenario: Raw responses

- **WHEN** a client requests `/raw/a.pdf`
- **THEN** `Content-Security-Policy` is `sandbox`

## MODIFIED Requirements

### Requirement: File metadata API

The server SHALL expose `GET /api/meta?path=<relative-path>` returning a JSON object describing a single file's metadata: `size` (bytes), `mtime` (RFC 3339), `mime` (detected MIME type), and `kind` (previewability classification: `markdown`, `text`, `image`, `pdf`, or empty for non-previewable). The endpoint SHALL NOT return file content under any circumstance. Requests against a directory SHALL return a typed `not_regular` error. Requests against a path that escapes the served root SHALL return a typed `outside_root` error.

The endpoint SHALL accept an OPTIONAL `ref` query parameter. When `ref` is present and the served root is a git repository, the endpoint SHALL return metadata for the file as it existed at the named commit's tree rather than from the working tree. `ref` SHALL accept the same grammar as `/api/git/blame?ref=`: a branch name, a tag name, a full 40-character commit SHA, an unambiguous SHA prefix (≥4 chars), or any of the above followed by a `^` suffix for the first parent. All three endpoints share one resolution helper. When `ref` is present, the `mtime` field SHALL be the commit's author timestamp (since git blobs have no native mtime). When the file did not exist at the named commit, the endpoint SHALL return a typed `not_found` error. When `ref` does not resolve to a commit (unknown name, ambiguous prefix, `^` walking off a root commit, malformed value), the endpoint SHALL return a typed `unknown_ref` error. When `ref` is present but the served root is not a git repository, the endpoint SHALL return a typed `unknown_ref` error.

When `ref` is absent the endpoint behaves exactly as before (working-tree source, filesystem path containment via the path-resolver capability).

#### Scenario: Markdown file metadata

- **WHEN** the SPA requests `GET /api/meta?path=README.md`
- **THEN** the response is HTTP 200 with a JSON body containing `size`, `mtime`, `mime`, and `kind: "markdown"`
- **AND** the response body does NOT contain a content field

#### Scenario: Text or code file metadata

- **WHEN** the SPA requests `GET /api/meta?path=src/main.go`
- **THEN** the response is HTTP 200 with `kind: "text"` and `mime` set to a `text/*` value
- **AND** the response body does NOT contain a content field

#### Scenario: Image file metadata

- **WHEN** the SPA requests `GET /api/meta?path=images/logo.png`
- **THEN** the response is HTTP 200 with `kind: "image"` and `mime` set to the detected image MIME
- **AND** the response body does NOT contain a content field

#### Scenario: PDF file metadata

- **WHEN** the SPA requests `GET /api/meta?path=docs/spec.pdf`
- **THEN** the response is HTTP 200 with `mime: "application/pdf"` and `kind: "pdf"`

#### Scenario: Non-previewable file metadata

- **WHEN** the SPA requests `GET /api/meta?path=archive.zip`
- **THEN** the response is HTTP 200 with `size`, `mtime`, `mime` set to the detected MIME
- **AND** the `kind` field is empty or omitted

#### Scenario: Path is a directory

- **WHEN** the SPA requests `GET /api/meta?path=docs`
- **AND** `docs` is a directory under the served root
- **THEN** the response is a typed `not_regular` error (HTTP 400)

#### Scenario: Path does not exist

- **WHEN** the SPA requests `GET /api/meta?path=missing.md` and the file does not exist
- **THEN** the response is a typed `not_found` error (HTTP 404)

#### Scenario: Metadata at a commit SHA

- **WHEN** the SPA requests `GET /api/meta?path=README.md&ref=abc1234567890abcdef1234567890abcdef12345`
- **AND** the file existed at that commit
- **THEN** the response is HTTP 200 with `size`, `mime`, and `kind` reflecting the blob in that commit's tree
- **AND** the `mtime` field is the commit's author timestamp (not the working-tree file's mtime)

#### Scenario: Metadata at a commit SHA prefix

- **WHEN** the SPA requests `GET /api/meta?path=README.md&ref=abc1234`
- **AND** the prefix resolves unambiguously to a single commit
- **THEN** the response is identical to the full-SHA case

#### Scenario: Metadata at a branch name

- **WHEN** the SPA requests `GET /api/meta?path=README.md&ref=main`
- **AND** the branch resolves to a commit whose tree contains `README.md`
- **THEN** the response is HTTP 200 with metadata reflecting the blob at the branch tip
- **AND** the `mtime` field is that commit's author timestamp

#### Scenario: Metadata at a tag name

- **WHEN** the SPA requests `GET /api/meta?path=README.md&ref=v1.0.0`
- **AND** the tag resolves to a commit whose tree contains `README.md`
- **THEN** the response is HTTP 200 with metadata reflecting the blob at the tagged commit

#### Scenario: Metadata at a parent commit via `^` suffix

- **WHEN** the SPA requests `GET /api/meta?path=old/name.md&ref=abc1234%5E`
- **AND** the commit `abc1234` has a parent that contains `old/name.md`
- **THEN** the response is HTTP 200 reflecting the blob in the parent's tree

#### Scenario: File absent at the named commit

- **WHEN** the SPA requests `GET /api/meta?path=README.md&ref=<sha>`
- **AND** the file did not exist in that commit's tree
- **THEN** the response is a typed `not_found` error (HTTP 404)
- **AND** the response is NOT `unknown_ref`

#### Scenario: `ref` does not resolve to a commit

- **WHEN** the SPA requests `GET /api/meta?path=README.md&ref=deadbeef00000000000000000000000000000000`
- **AND** no commit with that SHA exists in the repository
- **THEN** the response is a typed `unknown_ref` error (HTTP 404)

#### Scenario: `ref` on a non-repo root

- **WHEN** the SPA requests `GET /api/meta?path=README.md&ref=<sha>` and the served root has no `.git`
- **THEN** the response is a typed `unknown_ref` error (HTTP 404)

#### Scenario: Path-escape attempt with `ref` set

- **WHEN** the SPA requests `GET /api/meta?path=../../etc/passwd&ref=<sha>`
- **THEN** the response is a typed `not_found` error (the git tree has no such entry)
- **AND** no filesystem access is attempted
