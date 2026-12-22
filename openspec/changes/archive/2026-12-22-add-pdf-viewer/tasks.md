## 1. Spike

- [x] 1.1 Re-check advisories for `pdfjs-dist`; add the exact pinned version to `web/package.json`
- [x] 1.2 Add small sample PDFs to `testdata/`, made by us (no third-party documents): multi-page text with an image, mixed page sizes and orientations, non-Latin text, a long document over 5 MiB (generate at test time if too big to commit), password-protected, and damaged
- [x] 1.3 Throwaway page rendering a few PDFs with the legacy build; owner tries it on their phone (display, memory, pinch feel). Skipped: the real viewer was built directly; covered by 4.3
- [x] 1.4 Measure the added build size; update design.md with the findings

## 2. Server

- [x] 2.1 `fileKind` returns `pdf` for `application/pdf`; tests for meta, tree and `?ref=`
- [x] 2.2 CSP header in `static.go`; tests that shell and assets carry it and `/raw/` still says `sandbox`
- [x] 2.3 Move the theme script to `web/public/theme-init.js`; check no theme flash

## 3. Viewer

- [x] 3.1 Add `pdf` to the TS kinds, `tabsForKind` (Preview only), `rendererClass` and the file icon; skip the text fetch and 5 MiB cap
- [x] 3.2 Build step copying decoders, character maps and fonts to `/pdfjs/<version>/`, without the scripting files
- [x] 3.3 Range transport over `rawFetch` with `ETag` check; full fetch for `?ref=`; unit tests
- [x] 3.4 Lazy `PdfViewer`: page placeholders, draw near-viewport pages only, canvas cap, cancel stale renders, page counter, cleanup on unmount and file change
- [x] 3.5 Loading, password, damaged, changed-file states
- [x] 3.6 Zoom buttons, then pinch and `ctrl`+wheel; unit tests for the scale and anchor maths

## 4. Verify

- [x] 4.1 e2e: PDF on desktop and mobile viewports, zoom, `?ref=`, login on, no CSP violations (including editor and markdown)
- [x] 4.2 Confirm PDF.js is absent from the main chunk
- [x] 4.3 Manual pass on a real phone (confirmed by the owner)
- [x] 4.4 Add `npm audit --omit=dev --audit-level=high` to `.github/workflows/test.yml`

## 5. Ship

- [x] 5.1 `npm run lint`, `npm test`, `make test`, `make build`
- [x] 5.2 `make web-commit` so the embedded `dist/` matches
- [x] 5.3 Update `CLAUDE.md` and docs; regenerate demo GIFs if recorded scenes look different
