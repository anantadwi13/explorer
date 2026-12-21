## ADDED Requirements

### Requirement: Pull requests build the container image without publishing it

For every `pull_request` event, CI SHALL build and test a container image for `linux/amd64` and `linux/arm64` from the head commit, with version `v0.0.0-<short-sha>`. It SHALL NOT push the image to any registry and SHALL NOT need a write permission. A failure of the image build or test SHALL fail the `pr-ok` check.

#### Scenario: PR build
- **WHEN** a pull request, from this repository or a fork, has head commit `abc1234...`
- **THEN** the image is built and tested for both platforms and nothing is pushed
- **AND** `--version` in it prints `v0.0.0-abc1234 (commit abc1234, built <yyyy-mm-dd>)`

#### Scenario: Broken Dockerfile
- **WHEN** a pull request breaks the image build
- **THEN** the `pr-ok` check fails

### Requirement: Releases publish a versioned container image

A `v*.*.*` tag SHALL push a `linux/amd64` and `linux/arm64` image to `ghcr.io/anantadwi13/explorer` tagged with the git tag verbatim. It SHALL also move `latest` unless the tag contains `-rc`, `-beta` or `-alpha`. No image SHALL be pushed unless the tests and the binary smoke test succeeded, and no GitHub Release SHALL be published unless the image push succeeded.

#### Scenario: Stable release
- **WHEN** tag `v1.2.0` is pushed and all checks pass
- **THEN** `:v1.2.0` and `:latest` refer to the same image
- **AND** `--version` in it prints `v1.2.0 (commit <short-sha>, built <yyyy-mm-dd>)`

#### Scenario: Pre-release
- **WHEN** tag `v1.3.0-rc1` is pushed
- **THEN** `:v1.3.0-rc1` is pushed and `latest` is unchanged

#### Scenario: Failing test
- **WHEN** a release tag points at a commit that fails a test
- **THEN** no image is pushed and no GitHub Release is created

### Requirement: Container image is tested before it is pushed

On every PR build, and before any release push, CI SHALL run the image on each platform and assert that `--version` prints the expected line and that `GET /` against a served folder returns HTTP 200 with a `text/html` content type.

#### Scenario: Broken embed
- **WHEN** an image is built with an empty SPA
- **THEN** the test fails and the image is not pushed

### Requirement: Local image builds need no build arguments

The `Dockerfile` SHALL build without build arguments, and the resulting binary SHALL report `dev (commit unknown, built unknown)`.

#### Scenario: make docker
- **WHEN** a user runs `make docker`
- **THEN** the build succeeds and `--version` prints `dev (commit unknown, built unknown)`
