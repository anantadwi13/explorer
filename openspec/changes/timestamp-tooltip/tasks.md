## 1. Component

- [x] 1.1 Add `formatRFC3339Local` to `web/src/components/format.ts` with tests for positive, negative, half-hour and zero offsets and an invalid value
- [x] 1.2 Add `Timestamp.tsx` and `Timestamp.css` (portal tooltip, theme tokens, hover/focus/tap, dismissal, one open at a time, viewport clamping, `hoverOnly` variant)
- [x] 1.3 Add component tests for mouse, touch, keyboard, dismissal and the `hoverOnly` variant

## 2. Use it

- [x] 2.1 Replace the `title` spans in `CommitsListPage`, `CommitDetailPage`, `BlameView` and `FileLastCommitStrip`
- [x] 2.2 Use it in the `FolderListing` modified column with `hoverOnly`
- [x] 2.3 Use it in the `FileViewer` header (the joined subtitle string becomes elements)

## 3. Verify and ship

- [x] 3.1 Add a Playwright test: tap on a row date opens the file, tap on a header date shows a tooltip that stays inside a narrow viewport
- [x] 3.2 Run `make build`, `make test`, `npm test`, `npm run lint`, e2e
- [x] 3.3 Commit the rebuilt `internal/server/ui/dist` with the source
