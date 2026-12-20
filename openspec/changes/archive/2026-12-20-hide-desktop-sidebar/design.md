## Context

`Layout` renders a two-column grid on desktop and a slide-in drawer below 800px. `TreeSidebar` holds the expanded folders and loaded levels in component state, and scrolls to the active row once per path.

## Goals / Non-Goals

**Goals:** hide and show the sidebar on desktop, remember the choice, keep the tree's state.

**Non-Goals:** resizing the sidebar, a keyboard shortcut, any change to the mobile drawer.

## Decisions

- **One button, fixed position.** It sits at the leading edge of the toolbar's controls row in both states, so the pointer does not move between hide and show. A button inside the sidebar head was rejected: it disappears with the sidebar, so a second control would be needed. The path row stays breadcrumbs only.
- **Persist with `useLocalStorageSetting`** under `explorer.sidebar` (`shown` | `hidden`, default `shown`), like the wrap setting. The value is read during the first render, so there is no flash and no `index.html` boot script.
- **Hide with `display: none`, keep it mounted.** Expanded folders and loaded levels survive, and the hidden tree leaves the tab order and accessibility tree. Unmounting would lose that state.
- **Defer the scroll-to-active while hidden.** A hidden element cannot be scrolled to, so `TreeSidebar` takes a `hidden` flag, skips the scroll (without marking the path as done) and performs it when shown.
- **Breakpoint.** `Layout.css` uses `max-width: 799.98px`, matching `Toolbar.css` and the JS `(min-width: 800px)`.

## Risks / Trade-offs

- With the sidebar hidden, the "Explorer" brand is not on screen → accepted; the breadcrumb still shows the location.
- Hidden tree still fetches levels for the active path → accepted; one small request per level, and it is ready when shown.
