## Why

PDFs cannot be previewed: the viewer only offers a Download button, which is awkward on a phone. Users want to read a PDF in the browser, on mobile and desktop, the same way they preview markdown.

## What Changes

- `/api/meta` and `/api/tree` classify `.pdf` files as a new `pdf` kind.
- The file viewer shows PDFs in a Preview tab, rendered by PDF.js (loaded only when a PDF is opened): continuous scroll, fit to width, `−` / `+` / fit buttons, page counter, pinch-zoom on touch screens.
- Reading only: no text selection, search, clickable links, forms, annotations editing or PDF scripting.
- PDFs are not subject to the 5 MiB inline cap; working-tree PDFs are read in ranges.
- Password-protected and damaged PDFs show a message with Download.
- The SPA's static responses gain a `Content-Security-Policy`, as a second line of defence against a malicious file exploiting a renderer.
- CI audits production npm dependencies.
- New web dependency `pdfjs-dist`, pinned to an exact version.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `web-ui`: PDF preview; PDFs leave the non-previewable fallback.
- `http-api`: `pdf` kind in metadata; Content Security Policy on the SPA shell and assets.

## Impact

- Server: `internal/server/api.go` (`fileKind`), `internal/server/static.go` (CSP).
- SPA: `FileViewer.tsx`, new `components/pdf/`, `api/types.ts`, `index.html` (theme script moves to a file so the policy needs no inline exception).
- Build: `internal/server/ui/dist/` grows by an estimated 5 MB (code, fonts, character maps, decoders); not measured yet.
- CI: `.github/workflows/test.yml`.
- Docs: README demo GIFs, only if the recorded scenes change.
- No new Go dependency. `/raw/` headers are unchanged.
