## Context

`fileKind` returns "" for `application/pdf`, so the viewer shows the fallback. Every `/raw/` response carries `Content-Security-Policy: sandbox`, under which browser PDF viewers are unreliable, and Android browsers generally do not show PDFs inside a page. The SPA already lazy-loads one heavy dependency (CodeMirror).

## Goals / Non-Goals

**Goals:** read a PDF on phone and desktop; pinch-zoom; bounded memory on long documents; no new way for a served file to act as the logged-in user.

**Non-Goals:** text selection, search, links, thumbnails, `#page=N`, forms, password entry, printing, PDF scripting, XFA.

## Decisions

1. **PDF.js core API, not an iframe or PDF.js's viewer.** An iframe needs `/raw/` hardening relaxed and still fails on Android. The full viewer brings scripting, forms and link handling that are all out of scope. We use `getDocument` and `page.render` to canvas only; no scripting sandbox, annotation layer or XFA, and `quickjs-eval.*` / `pdf.sandbox` are not shipped.

2. **Version `pdfjs-dist` 6.5.438, exact pin, `legacy` build.** Checked 2026-12-22 against GitHub's advisory database: CVE-2024-4367 (fixed 4.2.67), CVE-2026-16633 (fixed 6.2.108) and a 2018 issue do not affect it; `npm audit` reported nothing and the package has no install scripts. Re-check at implementation time. The modern build calls very new JavaScript methods (`Map.getOrInsertComputed`); the legacy build is meant for older browsers.

3. **All of PDF.js stays in one lazy chunk plus its worker**, as CodeMirror does. Only `components/pdf/PdfViewer.tsx` and its helpers import `pdfjs-dist`.

4. **Decoders, character maps and standard fonts are copied into the build** and served from the binary (`/pdfjs/<version>/…`), with `wasmUrl`, `cMapUrl`, `standardFontDataUrl`, `iccUrl` pointing there. No CDN. The version in the path avoids stale cached files after an upgrade. The copy is a build step so it cannot drift from the installed package.

5. **Loading.** Working tree: a `PDFDataRangeTransport` whose requests go through `rawFetch`, with `length` from `/api/meta`, `disableAutoFetch` and `disableStream`. This keeps the single `unauthorized` handler and lets us compare each response's `ETag`: if the file changes while open (or a response is not the requested range), stop and offer Reload instead of mixing two versions. Alternative, letting PDF.js fetch the URL itself, has neither.
   With `?ref=`: one full `rawFetch`, passed as `data`. The server reads the whole git blob for every request, so ranges would re-read it each time.

6. **Rendering.** One placeholder per page, sized before drawing. Only pages near the viewport hold a canvas; others are released. Canvas pixels are capped (`devicePixelRatio` included), trading sharpness at high zoom for not crashing phones. In-flight renders are cancelled when zoom or page changes.

7. **Zoom.** Scale is relative to fit-width, range 0.5x to 4x. Buttons show at every width (touch targets 44px), which also serves people who cannot pinch. Two-finger gestures inside the viewer are handled by the app: CSS transform while the fingers move, redraw on release, keeping the point between the fingers in place. `touch-action: pan-x pan-y` stops the browser zooming the whole page; iOS Safari's `gesture*` events also need preventing. Trackpad pinch (`ctrl`+wheel) maps to the same zoom. One-finger scrolling stays native.

8. **Content Security Policy on SPA static responses** (shell, assets and worker; `/api` and `/raw` unchanged):
   `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: http: https:; font-src 'self' data:; worker-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'`
   The theme script moves to `web/public/theme-init.js`, loaded synchronously in `<head>`, so no inline exception or hash is needed. `'unsafe-inline'` styles are required by CodeMirror and React style attributes. Remote images stay allowed because markdown files use them. `frame-ancestors` is left out: framing is not this threat and adding it could break existing setups.

9. **`npm audit --omit=dev --audit-level=high` in the test workflow.** Production dependencies only, so a test-tool advisory does not block releases. Because `test.yml` also runs for releases, a newly published advisory will block a release until handled; that is intended.

## Risks / Trade-offs

- [A new PDF.js flaw runs script in the app] → pin, CI audit, core API only, CSP blocks inline and remote script.
- [CSP breaks something existing] → e2e check for console violations across editor, markdown, theme and PDF.
- [Legacy build or gestures misbehave on real phones] → spike first on the owner's phone; if pinch is poor, ship buttons and revisit.
- [Memory on large or image-heavy PDFs] → page release, canvas cap, `maxImageSize`.
- [Repo grows with every PDF.js upgrade, since `dist/` is committed] → accepted.
- [The audit cannot see unpublished bugs] → CSP is the backstop, not a guarantee.

## Findings from implementation (2026-12-22)

- `dist/` grew by 5.2 MB: 1.8 MB of code, 3.4 MB of character maps, fonts, profiles and decoders. PDF.js is not in the main chunk.
- Opening a large PDF can read well beyond its first page: PDF.js looks up the page list, and a file that scatters it costs more requests (4 MB of a 9 MB generated file).
- The throwaway spike was skipped in favour of building the viewer and testing it in Chromium, including a touch-emulated phone.

## Open Questions

- None blocking. The owner tested on their phone; the device and browser are not recorded, so behaviour on other phones (including iOS Safari gestures, if not the one tested) is unverified.
