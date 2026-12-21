# The build stages run on the builder's own platform and cross-compile for the
# target, so multi-platform builds need no emulation.

# Stage 1: Build the React SPA
FROM --platform=$BUILDPLATFORM node:lts-alpine AS web-build
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# Stage 2: Build the Go binary
FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS go-build
WORKDIR /app
COPY go.mod ./
COPY . .
COPY --from=web-build /app/internal/server/ui/dist ./internal/server/ui/dist
ARG TARGETOS
ARG TARGETARCH
ARG VERSION=dev
ARG COMMIT=unknown
ARG BUILD_DATE=unknown
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath \
    -ldflags="-s -w -X main.version=$VERSION -X main.commit=$COMMIT -X main.buildDate=$BUILD_DATE" \
    -o /out/explorer ./cmd/explorer

# Stage 3: Minimal runtime image
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=go-build /out/explorer /explorer
ENTRYPOINT ["/explorer"]
