## Context

In wrap-off mode, the diff and blame surfaces each render multiple independent scroll containers — one per hunk (`.diff-hunk-body`) and one per blame chunk (`.blame-chunk-body`). When a user scrolls one hunk right to inspect a long line, all other hunks in the same file stay at their own scroll positions. This makes cross-hunk column alignment impossible and is the core problem to solve.

The SPA is a React + TypeScript + Vite app embedded in a Go binary. The diff surface uses `DiffHunk` + `FileDiffCard`; the blame surface uses `BlameView` + `ChunkRow`. Both have an existing `wrap` prop driven by the shared `useWrap` hook. Existing sticky-gutter logic (`position: sticky; left: …`) assumes the scroll container is the immediate hunk/chunk body.

## Goals / Non-Goals

**Goals:**
- All hunks within one `FileDiffCard` share a single horizontal scroll position in wrap-off mode.
- All blame chunks within one `BlameView` share a single horizontal scroll position in wrap-off mode.
- Sticky gutters (diff: old/new line numbers + marker; blame: line-number gutter + meta column) remain pinned to the left while the code scrolls horizontally.
- One scrollbar per file replaces one scrollbar per hunk/chunk.
- No JavaScript scroll-sync event plumbing.

**Non-Goals:**
- Cross-file scroll synchronisation (separate `FileDiffCard` instances are independent).
- Wrap-on mode is unchanged.
- Go server, API types, and non-git SPA pages are untouched.

## Decisions

### Decision 1 — Single scroll container (CSS-only) over JS sync

**Chosen**: Move `overflow-x: auto` from each hunk/chunk body up to the parent container (`filediff-body` for diff, `.blame-view` for blame). All children share one scroll position by virtue of being in the same scroll context.

**Alternative considered**: Keep per-hunk `overflow-x: auto` and synchronise `scrollLeft` via scroll event listeners + `requestAnimationFrame`. Rejected because it requires feedback-loop prevention boilerplate, introduces one-frame scroll jitter, leaves one scrollbar per hunk, and adds ongoing event-listener overhead. The CSS approach is strictly simpler: zero JS, native browser scrollbar, no jitter.

### Decision 2 — Gutter width normalisation across hunks in diff

**Chosen**: `FileDiffCard` tracks the maximum old and new line numbers seen across all loaded hunks, derives normalised gutter widths (`--gutter-old-w`, `--gutter-new-w`), and passes them as props to every `DiffHunk`. `DiffHunk` accepts an optional `gutterStyle` prop that overrides its own computed style.

**Why**: In a shared scroll container, each hunk's code text column starts at offset `(--gutter-old-w + --gutter-new-w + marker-width)`. If hunks compute their own gutter widths independently, a 3-digit-number hunk and a 4-digit-number hunk would place their code text at different horizontal offsets — scrolling to column 80 would land at different characters in different hunks. Normalisation ensures all code text aligns on a shared column grid.

**Lazy-load caveat**: hunks load 3 at a time. If a later batch reveals larger line numbers, `FileDiffCard` recomputes the max and passes updated widths to all rendered hunks. This may cause a small layout shift on "Load more" — acceptable; the shift is ≤1ch and happens at an explicit user interaction.

### Decision 3 — Blame meta-column sticky offset

**Chosen**: On desktop (≥768px), `--blame-meta-w: 240px` is set on `.blame-chunk` and used for both the metadata column track and the gutter's sticky `left`, so the two cannot disagree. A `minmax(180px, 240px)` track was rejected: it shrinks to 180px when code overflows, leaving a 60px gap before the gutter.

In wrap-off mode `.blame-chunks` is `width: max-content; min-width: 100%`, so every chunk is as wide as the longest line. A sticky element cannot leave its parent, so viewport-wide chunks would let the metadata and gutter scroll away. The stacked mobile metadata header and the status banner are sticky at `left: 0` with `width: 100cqi`.

### Decision 4 — `.blame-view` as the scroll container (not `.blame-chunks`)

**Chosen**: The `overflow-x: auto` moves to `.blame-view` (the outermost blame element), not `.blame-chunks`. On desktop, `.blame-chunk` is a two-column CSS grid (`meta | body`). For the meta column's `position: sticky; left: 0` to occlude scrolled content, the sticky ancestor must be the scroll container. `.blame-view` is that ancestor; `.blame-chunks` is inside it.

## Risks / Trade-offs

- **Row tint right-edge truncation**: In wrap-off mode the `1fr` filler track in `.diff-hunk-lines` / `.blame-chunk-lines` absorbs remaining width up to the *visible* viewport, not the full scroll extent. For hunks narrower than the widest, the add/del row tint will end at the right edge of the hunk's content rather than stretching to the full scroll width. This is a minor visual imperfection and is accepted — the alternative (JS to compute and set an explicit min-width on each hunk) is disproportionate to the issue.

- **Layout shift on lazy hunk load**: When "Load more" adds hunks with larger line numbers than the current batch, `FileDiffCard` recomputes gutter widths and all hunks' code columns shift by ≤1ch. Mitigation: this only occurs at an explicit "Load more" click, not during passive reading.

- **Mobile font-size caveat unchanged**: `.diff-hunk-body` must still carry `font-size: 0.75rem` (not its children) so `ch` resolves from one font-size context for grid column widths and sticky `left` offsets. This constraint is unaffected by moving the scroll container upward.
