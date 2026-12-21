## 1. Dockerfile

- [x] 1.1 Add `VERSION`, `COMMIT`, `BUILD_DATE` build args (defaults `dev`, `unknown`, `unknown`) and pass them as ldflags
- [x] 1.2 Run the build stages on `$BUILDPLATFORM` and cross-compile with `TARGETOS`/`TARGETARCH`
- [x] 1.3 Verify locally: `make docker`, `--version` with and without build args, `docker compose up --build`, and a build for both platforms

## 2. Workflows

- [x] 2.1 Add `.github/workflows/docker.yml`: build, smoke-test both platforms, push when `push` is true, label the image with the source repository
- [x] 2.2 Call it from `pr-build.yml` with `push: false`
- [x] 2.3 Add the new job to `pr-ok`'s `needs`
- [x] 2.4 Call it from `release.yml` after `test` and `smoke-test`, with `packages: write` on that job only, the release tag, and `latest` when `make_latest` is true
- [x] 2.5 Make the `release` job need the image job
- [x] 2.6 Lint the workflows with `actionlint`

## 3. Docs

- [x] 3.1 Add pull-and-run instructions for the published image to `docs/install.md` and a `docker run` quick start to `README.md`, including `--host 0.0.0.0`

## 4. Verify on GitHub

- [ ] 4.1 Open the PR; confirm `pr-ok` passes and nothing was pushed to GHCR
- [ ] 4.2 After merge, confirm the first release tag (an `-rc` is a safe trial) pushes the expected tags
- [ ] 4.3 Set the GHCR package to public (repository owner), then pull and run the image
