import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { anchorAt, clampZoom, scrollFor, wheelFactor, type Anchor, type Box, type Point } from './zoom'

export function pageBoxes(root: HTMLElement): Box[] {
  return Array.from(root.querySelectorAll<HTMLElement>('.pdf-page'), (el) => ({
    left: el.offsetLeft,
    top: el.offsetTop,
    width: el.offsetWidth,
    height: el.offsetHeight,
  }))
}

// Zoom state of the scroll box `ref`: buttons, ctrl+wheel (also a trackpad
// pinch) and two-finger pinch, each keeping one spot of the document still.
// `boxWidth` is the width the pages are laid out for.
export function useZoom(ref: RefObject<HTMLDivElement | null>, ready: boolean, boxWidth: number) {
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(1)
  const pending = useRef<{ anchor: Anchor; point: Point } | null>(null)

  // Zoom to `next`, moving the spot now at `from` to `to`. Both are viewport
  // coordinates of the scroll box and default to its centre.
  const zoomTo = useCallback(
    (next: number, from?: Point, to?: Point) => {
      const root = ref.current
      const value = clampZoom(next)
      if (!root) return
      const centre = { x: root.clientWidth / 2, y: root.clientHeight / 2 }
      const source = from ?? centre
      const anchor = anchorAt(pageBoxes(root), { x: root.scrollLeft, y: root.scrollTop }, source)
      if (value === zoomRef.current) {
        // Already at a limit: a two-finger drag still moves the view.
        if (anchor && to) {
          const moved = scrollFor(pageBoxes(root)[anchor.page], anchor, to)
          root.scrollLeft = moved.x
          root.scrollTop = moved.y
        }
        return
      }
      pending.current = anchor && { anchor, point: to ?? source }
      zoomRef.current = value
      setZoom(value)
    },
    [ref],
  )

  // Call before the box width changes (rotation, sidebar): remembers the spot
  // at the top of the view so the reader stays where they were.
  const keepPosition = useCallback(() => {
    const root = ref.current
    if (!root) return
    const point = { x: root.clientWidth / 2, y: 0 }
    const anchor = anchorAt(pageBoxes(root), { x: root.scrollLeft, y: root.scrollTop }, point)
    pending.current = anchor && { anchor, point }
  }, [ref])

  useLayoutEffect(() => {
    const root = ref.current
    const move = pending.current
    pending.current = null
    if (!root || !move) return
    const page = pageBoxes(root)[move.anchor.page]
    if (!page) return
    const { x, y } = scrollFor(page, move.anchor, move.point)
    root.scrollLeft = x
    root.scrollTop = y
  }, [zoom, boxWidth, ref])

  useEffect(() => {
    const root = ref.current
    const content = root?.firstElementChild as HTMLElement | null | undefined
    if (!ready || !root || !content) return

    const local = (clientX: number, clientY: number): Point => {
      const r = root.getBoundingClientRect()
      return { x: clientX - r.left, y: clientY - r.top }
    }

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      zoomTo(zoomRef.current * wheelFactor(e.deltaY), local(e.clientX, e.clientY))
    }

    let pinch: { distance: number; start: Point; end: Point; factor: number } | null = null
    const measure = ({ touches: [a, b] }: TouchEvent) => ({
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      centre: local((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2),
    })
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return
      const { distance, centre } = measure(e)
      if (!distance) return
      pinch = { distance, start: centre, end: centre, factor: 1 }
      content.style.transformOrigin = `${root.scrollLeft + centre.x}px ${root.scrollTop + centre.y}px`
    }
    const onMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length < 2) return
      e.preventDefault()
      const { distance, centre } = measure(e)
      pinch.end = centre
      pinch.factor = clampZoom(zoomRef.current * (distance / pinch.distance)) / zoomRef.current
      // While the fingers move the drawing is only stretched; it is laid out
      // and redrawn on release.
      content.style.transform =
        `translate(${centre.x - pinch.start.x}px, ${centre.y - pinch.start.y}px) scale(${pinch.factor})`
    }
    const onEnd = (e: TouchEvent) => {
      if (!pinch || e.touches.length >= 2) return
      const { start, end, factor } = pinch
      pinch = null
      content.style.transform = ''
      zoomTo(zoomRef.current * factor, start, end)
    }
    // iOS Safari zooms the whole page from its own gesture events.
    const stop = (e: Event) => e.preventDefault()

    root.addEventListener('wheel', onWheel, { passive: false })
    root.addEventListener('touchstart', onStart, { passive: true })
    root.addEventListener('touchmove', onMove, { passive: false })
    root.addEventListener('touchend', onEnd)
    root.addEventListener('touchcancel', onEnd)
    root.addEventListener('gesturestart', stop)
    root.addEventListener('gesturechange', stop)
    return () => {
      root.removeEventListener('wheel', onWheel)
      root.removeEventListener('touchstart', onStart)
      root.removeEventListener('touchmove', onMove)
      root.removeEventListener('touchend', onEnd)
      root.removeEventListener('touchcancel', onEnd)
      root.removeEventListener('gesturestart', stop)
      root.removeEventListener('gesturechange', stop)
      content.style.transform = ''
    }
  }, [ref, ready, zoomTo])

  return { zoom, zoomTo, keepPosition }
}
