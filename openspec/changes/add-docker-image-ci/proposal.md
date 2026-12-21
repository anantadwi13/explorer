## Why

Users can only run `explorer` in a container by cloning the repository and building the image themselves. Publishing images from CI gives them a ready-made image per release, and building the image on pull requests catches a broken `Dockerfile` before merge.

## What Changes

- Publish release images to `ghcr.io/anantadwi13/explorer` for `linux/amd64` and `linux/arm64`.
- Pull requests build and test the image but never push it.
- Release tags (`v*.*.*`) push an image tagged with the release tag, plus `latest` unless it is an `-rc`, `-beta` or `-alpha` tag.
- The image is smoke-tested on both platforms on pull requests and before any release push.
- The `Dockerfile` accepts version, commit and build date, so `explorer --version` in an image reports them.
- The README quick start and install docs describe how to pull and run the published image.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `release-distribution`: adds published release images, and image build checks on pull requests.

## Impact

- `.github/workflows/`: new shared `docker.yml`; `pr-build.yml` and `release.yml` call it.
- `Dockerfile`: build arguments and cross-compilation.
- `README.md`, `docs/install.md`: published image usage.
- Repository settings: the GHCR package must be made public once, by hand.
- No application code or new Go/npm dependencies.
