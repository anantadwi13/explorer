// Zoom arithmetic for the PDF preview. A zoom of 1 is fit-width.
export const MIN_ZOOM = 0.5
export const MAX_ZOOM = 4
export const ZOOM_STEP = 1.25

// Largest canvas drawn for one page, in device pixels. Phones run out of
// canvas memory long before desktops do; above this a page gets softer.
export const MAX_CANVAS_PIXELS = 8_000_000

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

// Device pixels per CSS pixel to draw a page at, within the canvas limit.
export function outputScale(cssWidth: number, cssHeight: number, devicePixelRatio: number): number {
  return Math.min(devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / (cssWidth * cssHeight)))
}

// The factor for one `ctrl`+wheel event. A mouse wheel notch reports far larger
// deltas than a trackpad pinch, hence the limit.
export function wheelFactor(deltaY: number): number {
  return Math.exp(-Math.max(-25, Math.min(25, deltaY)) / 100)
}

// A spot on one page, as fractions of that page's size.
export interface Anchor {
  page: number
  fx: number
  fy: number
}

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

// The spot under `point` (viewport coordinates of the scroll box), taken from
// the first page that reaches down to it.
export function anchorAt(pages: Box[], scroll: Point, point: Point): Anchor | null {
  if (pages.length === 0) return null
  const y = scroll.y + point.y
  let i = pages.findIndex((p) => p.top + p.height >= y)
  if (i < 0) i = pages.length - 1
  const p = pages[i]
  if (!p.width || !p.height) return null
  return { page: i, fx: (scroll.x + point.x - p.left) / p.width, fy: (y - p.top) / p.height }
}

// The scroll position that puts the anchored spot back under `point`.
export function scrollFor(page: Box, anchor: Anchor, point: Point): Point {
  return {
    x: page.left + anchor.fx * page.width - point.x,
    y: page.top + anchor.fy * page.height - point.y,
  }
}

// The page number to show: the one crossing the middle of the view, or the last
// one once the end is reached.
export function currentPage(pages: Box[], scrollTop: number, viewHeight: number, scrollHeight: number): number {
  if (pages.length === 0) return 1
  if (scrollTop > 0 && scrollTop + viewHeight >= scrollHeight - 1) return pages.length
  const middle = scrollTop + viewHeight / 2
  const i = pages.findIndex((p) => p.top + p.height >= middle)
  return i < 0 ? pages.length : i + 1
}
