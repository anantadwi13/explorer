import { memo, useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'
import { outputScale } from './zoom'

interface Props {
  doc: PDFDocumentProxy
  number: number
  // Size on screen, which follows the zoom at once.
  width: number
  // Width to draw at, which settles a moment later. In between, the previous
  // drawing is stretched.
  drawWidth: number
  // Height over width of the first page: the guess until this one is loaded.
  defaultRatio: number
  near: boolean
}

function release(canvas: HTMLCanvasElement) {
  // A detached canvas keeps its memory until it is collected; phones do not
  // wait that long.
  canvas.width = 0
  canvas.height = 0
  canvas.remove()
}

function PdfPage({ doc, number, width, drawWidth, defaultRatio, near }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const [ratio, setRatio] = useState(defaultRatio)
  const [broken, setBroken] = useState(false)
  const loaded = useRef<PDFPageProxy | null>(null)

  useEffect(() => {
    const el = host.current
    if (!el) return
    if (!near) {
      el.querySelectorAll('canvas').forEach(release)
      // PDF.js also holds the page's drawing instructions and images.
      loaded.current?.cleanup()
      return
    }
    let cancelled = false
    let task: RenderTask | null = null
    const draw = async () => {
      const page = await doc.getPage(number)
      if (cancelled) return
      loaded.current = page
      const natural = page.getViewport({ scale: 1 })
      setRatio(natural.height / natural.width)
      const viewport = page.getViewport({ scale: drawWidth / natural.width })
      const dpr = outputScale(viewport.width, viewport.height, window.devicePixelRatio)
      // A new canvas each time: PDF.js refuses to share one between renders,
      // and the old drawing stays on screen until this one is ready.
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width * dpr)
      canvas.height = Math.floor(viewport.height * dpr)
      task = page.render({ canvas, viewport, transform: [dpr, 0, 0, dpr, 0, 0] })
      await task.promise
      if (cancelled) return
      el.querySelectorAll('canvas').forEach(release)
      el.appendChild(canvas)
      setBroken(false)
    }
    draw().catch((e: unknown) => {
      if (!cancelled && !(e instanceof Error && e.name === 'RenderingCancelledException')) setBroken(true)
    })
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [doc, number, drawWidth, near])

  return (
    <div
      className="pdf-page"
      data-page={number}
      role="img"
      aria-label={`Page ${number}`}
      style={{ width, height: width * ratio }}
    >
      <div ref={host} className="pdf-canvas" />
      {broken && <p className="pdf-page-error">This page could not be drawn.</p>}
    </div>
  )
}

export default memo(PdfPage)
