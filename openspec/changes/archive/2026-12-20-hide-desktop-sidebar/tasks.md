## 1. Implementation

- [x] 1.1 Add `useSidebarHidden` over `useLocalStorageSetting` (`explorer.sidebar`)
- [x] 1.2 Add the toggle button and icon to the desktop toolbar
- [x] 1.3 Hide the sidebar and collapse the grid column when hidden (desktop only)
- [x] 1.4 Defer the tree's scroll-to-active while hidden
- [x] 1.5 Align the `Layout.css` breakpoint with the JS one

## 2. Verification

- [x] 2.1 Unit tests for toggle, persistence, mobile and deferred scroll
- [x] 2.2 `npm test`, `npm run lint`, type check, `make test`
- [x] 2.3 Browser check at desktop, 800px and phone widths
- [x] 2.4 Rebuild the embedded SPA and re-record the demo GIFs
- [x] 2.5 Self-review the diff
