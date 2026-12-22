import { describe, expect, it } from 'vitest'
import { anchorAt, clampZoom, currentPage, MAX_CANVAS_PIXELS, outputScale, scrollFor, wheelFactor } from './zoom'

const box = (top: number, width = 100, height = 200) => ({ left: 12, top, width, height })

describe('clampZoom', () => {
  it('stays between half and four times fit-width', () => {
    expect([clampZoom(0.1), clampZoom(1.5), clampZoom(9)]).toEqual([0.5, 1.5, 4])
  })
})

describe('outputScale', () => {
  it('follows the device until the canvas limit', () => {
    expect(outputScale(400, 600, 3)).toBe(3)
    const scale = outputScale(3000, 4000, 3)
    expect(3000 * 4000 * scale * scale).toBeCloseTo(MAX_CANVAS_PIXELS)
  })
})

describe('wheelFactor', () => {
  it('zooms in on negative deltas and limits a mouse notch', () => {
    expect(wheelFactor(-10)).toBeGreaterThan(1)
    expect(wheelFactor(1000)).toBe(wheelFactor(25))
  })
})

describe('zoom anchor', () => {
  it('keeps the spot under the point after the page grows', () => {
    const anchor = anchorAt([box(12), box(224)], { x: 0, y: 200 }, { x: 62, y: 74 })!
    expect(anchor).toEqual({ page: 1, fx: 0.5, fy: 0.25 })
    expect(scrollFor(box(424, 200, 400), anchor, { x: 62, y: 74 })).toEqual({ x: 50, y: 450 })
  })

  it('has nothing to anchor without pages', () => {
    expect(anchorAt([], { x: 0, y: 0 }, { x: 0, y: 0 })).toBeNull()
  })
})

describe('currentPage', () => {
  const pages = [box(12), box(224), box(436, 100, 20)]
  it('is the page across the middle of the view', () => {
    expect(currentPage(pages, 0, 300, 468)).toBe(1)
    expect(currentPage(pages, 100, 300, 600)).toBe(2)
  })
  it('is the last page at the end, however short', () => {
    expect(currentPage(pages, 168, 300, 468)).toBe(3)
  })
})
