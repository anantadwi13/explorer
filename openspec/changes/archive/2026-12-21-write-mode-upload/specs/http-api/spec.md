## ADDED Requirements

### Requirement: Reserved .explorer folder at the served root

The entry named `.explorer` at the served root (compared case-insensitively) is reserved for explorer's own data, in every mode, with or without `--write`. `GET /api/tree` for the served root SHALL leave it out of the listing. Any request whose path has `.explorer` as its first segment, or whose resolved real path is at or inside `<served root>/.explorer`, SHALL be answered with HTTP 403 `forbidden_path` by `/api/tree`, `/api/meta`, `GET` and `PUT /raw/`, `POST /api/create`, `/api/rename`, `/api/delete`, `GET /api/count` and as the target of an upload. A rename to the name `.explorer` in the served root SHALL also answer `forbidden_path`. Requests that read a commit (`?ref=`) are not affected. A `.explorer` entry below the served root (for example `docs/.explorer`) is an ordinary entry.

#### Scenario: Hidden from the root listing

- **WHEN** the served root contains `.explorer/` and `notes.md`
- **THEN** `GET /api/tree?path=` lists `notes.md` and not `.explorer`

#### Scenario: Unfinished uploads not readable

- **WHEN** `.explorer/uploads/<id>.part` exists
- **AND** a client requests `GET /raw/.explorer/uploads/<id>.part`
- **THEN** the response is HTTP 403 with error `forbidden_path`
- **AND** the same happens without `--write` and for `/raw/.EXPLORER/uploads/<id>.part`

#### Scenario: Not reachable through a symlink

- **WHEN** `peek` is a symlink to `.explorer/uploads`
- **AND** a client requests `GET /api/tree?path=peek`
- **THEN** the response is HTTP 403 with error `forbidden_path`

#### Scenario: Cannot be renamed into place

- **WHEN** a client sends `POST /api/rename` with `{"path": "stuff", "name": ".explorer"}` in the served root
- **THEN** the response is HTTP 403 with error `forbidden_path`

#### Scenario: Deeper .explorer is ordinary

- **WHEN** the served root contains `docs/.explorer/readme.txt`
- **THEN** `GET /api/tree?path=docs` lists `.explorer`
- **AND** `GET /raw/docs/.explorer/readme.txt` streams the file
