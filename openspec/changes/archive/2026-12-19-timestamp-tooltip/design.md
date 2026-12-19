## Context

Six places render times using `formatRelative` or `formatDate` (`web/src/components/format.ts`). Four git spans set `title={author_time}`. The server already sends RFC 3339 (`author_time`) and RFC 3339 with fractions (`mtime`), so no API change is needed.

## Goals / Non-Goals

**Goals:** one component for all six places, working with mouse, touch, and keyboard.

**Non-Goals:** changing visible labels; showing dates in places that have none today (grid tiles, committer time, the folder listing below 800px, where the modified column is hidden); a timezone setting.

## Decisions

- **Own component, no library.** `<Timestamp iso={…}>label</Timestamp>` renders `<time dateTime={iso}>`. Native `title` cannot be opened by tap; a tooltip library would add a dependency for one small behaviour.
- **Portal to `document.body` with `position: fixed`.** The last-commit strip uses `overflow: hidden` and the blame view scrolls, so an absolutely positioned child would be clipped. The position is computed from the label's rect and clamped to the viewport; scrolling closes the tooltip rather than tracking it. The native Popover API was considered but is not available in the jsdom tests.
- **Branch on `pointerType`.** Hover opens the tooltip only for a mouse pointer; touch and pen taps toggle it.
- **`hoverOnly` variant for folder rows**, with no tap handler and no `tabIndex`, so the row link behaves as it does today. A focusable control inside a link is invalid nesting. Elsewhere the label is focusable.
- **Formatter** `formatRFC3339Local(iso)` is built from the `Date` local getters and `getTimezoneOffset()`; `toISOString()` is UTC only. An unparseable value renders the label without a tooltip.

## Risks / Trade-offs

- [The project asks for 44px touch targets, but a date in a one-line metadata row cannot be that tall without covering the neighbouring links] → Enlarge the hit area with padding, to at least 24px.
- [Touch and keyboard users cannot open the tooltip from a folder row] → The same timestamp is focusable in the file viewer header.
