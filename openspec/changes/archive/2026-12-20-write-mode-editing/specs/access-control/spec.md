## MODIFIED Requirements

### Requirement: Optional password

The server SHALL require a login when, and only when, a password is configured. The password comes from the `EXPLORER_PASSWORD` environment variable, read once at startup. An unset variable, or one set to the empty string, SHALL mean no password. A non-empty variable SHALL be used as the password exactly as given. When the binary is started with `--write` (see the `write-mode` capability) and `EXPLORER_PASSWORD` is unset or empty, the binary SHALL generate a password at startup: 12 characters drawn with a cryptographic random source, without bias, from the 32 characters `23456789abcdefghijkmnpqrstuvwxyz`, formatted as three groups of four joined by `-`; the formatted string, dashes included, is the password. A password SHALL never be generated without `--write`. Without a password the server SHALL behave as if this capability did not exist: no route answers `unauthorized` and no cookie is required.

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
