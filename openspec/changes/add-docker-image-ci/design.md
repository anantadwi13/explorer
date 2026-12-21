## Context

`pr-build.yml` and `release.yml` build binaries and share `test.yml`. The `Dockerfile` is used only locally (`make docker`, `docker compose`) and sets no version ldflags, so an image reports `dev (commit unknown, built unknown)`.

## Goals / Non-Goals

**Goals:** published multi-platform images for releases, tested before push; the same build and test on every PR.

**Non-Goals:** images from pull requests; Docker Hub; moving `v1` / `v1.2` tags; image signing; changes to the image's entrypoint or default flags.

## Decisions

1. **One reusable workflow, `docker.yml`**, with inputs `ref`, `tags`, `version`, `commit`, `build-date` and `push`. Same pattern as `test.yml`, so the image a PR tests is built the same way as a released one. Copying the steps into both workflows was rejected for that reason.
2. **Cross-compile, do not emulate the build.** The web and Go stages run on `$BUILDPLATFORM`; Go uses `TARGETOS`/`TARGETARCH`. Running `npm ci` under QEMU would be much slower. QEMU is used only to run the arm64 image in the smoke test.
3. **Build args default to `dev` / `unknown` / `unknown`**, so local builds behave as they do now.
4. **Test, then push.** Each platform is built and loaded, then checked for the exact `--version` line and a `200 text/html` answer to `GET /`. The push step reuses the build cache.
5. **Permissions.** Only the release `docker` job gets `packages: write`; `pr-build` keeps `contents: read`. `docker.yml` declares no permissions of its own and inherits the caller's.
6. **PRs call the same workflow with `push: false`**, so there is no login and fork PRs behave like any other. `pr-ok` needs the job.
7. **PR builds use `v0.0.0-<short-sha>`** as the version, matching the PR binaries.
8. **Release ordering.** The image job needs `test` and `smoke-test`; the GitHub Release job also needs the image job, so no release appears without its image. `latest` follows the existing `make_latest` output.

## Risks / Trade-offs

- [Reviewers cannot pull an image of a PR] → accepted for now; they can build it locally with `make docker`.
- [The release push is not exercised by PRs] → try it first with an `-rc` tag.
- [A patch tag on an older line would move `latest`] → same behaviour as the GitHub Release "latest" mark today.
- [A registry outage now blocks the GitHub Release] → re-run the failed jobs.
- [A new GHCR package is private] → the owner sets it to public once, after the first push.
