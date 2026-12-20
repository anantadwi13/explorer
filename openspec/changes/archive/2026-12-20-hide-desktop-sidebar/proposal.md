## Why

On desktop the folder tree always takes 260px, even when the reader only wants the file or diff. There is no way to give that width back to the content.

## What Changes

- At 800px and wider, a button at the leading edge of the toolbar hides and shows the sidebar.
- The choice is remembered in the browser and applies to every route.
- Mobile is unchanged: the drawer behaves as before and ignores the choice.
- Fix: at exactly 800px the sidebar was rendered off-screen (CSS treated 800px as mobile, the SPA as desktop).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `web-ui`: the desktop layout gains a hideable sidebar.

## Impact

- `web/src/components/`: `Layout`, `LayoutSidebar`, `Toolbar`, `TreeSidebar`, `icons`; a new hook in `web/src/hooks/`.
- `internal/server/ui/dist/` rebuilt, demo GIFs re-recorded. No server, API or dependency changes.
