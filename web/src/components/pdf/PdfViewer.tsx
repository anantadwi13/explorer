import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { CollapseIcon, ExpandIcon, FitWidthIcon, MinusIcon, PlusIcon } from '../icons'
import { openPdf, type PdfFailure } from './openPdf'
import PdfPage from './PdfPage'
import PdfProblem from './PdfProblem'
import { pageBoxes, useZoom } from './useZoom'
import { currentPage, MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from './zoom'

export interface PdfViewerProps {
  url: string
  size: number
  filename: string
  pinned: boolean
  onReload: () => void
}

interface Opened {
  doc: PDFDocumentProxy
  ratio: number
}

// Space beside a page at fit-width; matches `.pdf-pages` padding.
const PADDING = 12

export default function PdfViewer({ url, size, filename, pinned, onReload }: PdfViewerProps) {
  const [opened, setOpened] = useState<Opened | null>(null)
  const [failure, setFailure] = useState<PdfFailure | null>(null)
  const [boxWidth, setBoxWidth] = useState(0)
  const [near, setNear] = useState<ReadonlySet<number>>(new Set())
  const [page, setPage] = useState(1)
  const scroll = useRef<HTMLDivElement>(null)
  // Full screen is a history entry, so the phone's Back button leaves it.
  const location = useLocation()
  const navigate = useNavigate()
  const full = !!(location.state as { pdfFull?: boolean } | null)?.pdfFull
  const toggleFull = () => {
    if (full) navigate(-1)
    else navigate(location, { state: { ...location.state, pdfFull: true } })
  }
  useEffect(() => {
    if (!full) return
    // Capture, so that Escape does not also go up a folder.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      navigate(-1)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [full, navigate])
  const ready = !!opened && !failure
  const { zoom, zoomTo, keepPosition } = useZoom(scroll, ready, boxWidth)

  useEffect(() => {
    let cancelled = false
    const close = openPdf(
      { url, size, whole: pinned },
      (doc) => {
        doc
          .getPage(1)
          .then((first) => {
            const v = first.getViewport({ scale: 1 })
            if (!cancelled) setOpened({ doc, ratio: v.height / v.width })
          })
          .catch(() => {
            if (!cancelled) setFailure('damaged')
          })
      },
      setFailure,
    )
    return () => {
      cancelled = true
      close()
    }
  }, [url, size, pinned])

  useEffect(() => {
    const root = scroll.current
    if (!root) return
    let last = 0
    const observer = new ResizeObserver(() => {
      if (root.clientWidth === last) return
      last = root.clientWidth
      keepPosition()
      setBoxWidth(last)
    })
    observer.observe(root)
    return () => observer.disconnect()
  }, [failure, keepPosition])

  // Which pages are within a screen of the view, and so worth drawing.
  const pageCount = opened?.doc.numPages ?? 0
  const width = Math.max(0, boxWidth - 2 * PADDING) * zoom
  const [drawWidth, setDrawWidth] = useState(0)
  const laidOut = pageCount > 0 && drawWidth > 0
  useEffect(() => {
    const root = scroll.current
    if (!root || !laidOut) return
    const observer = new IntersectionObserver(
      (entries) => {
        setNear((previous) => {
          const next = new Set(previous)
          for (const e of entries) {
            const n = Number((e.target as HTMLElement).dataset.page)
            if (e.isIntersecting) next.add(n)
            else next.delete(n)
          }
          return next
        })
      },
      { root, rootMargin: '100% 0px' },
    )
    root.querySelectorAll('.pdf-page').forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [laidOut])

  useEffect(() => {
    // The first drawing starts at once; later ones wait for the zoom to settle.
    const timer = setTimeout(() => setDrawWidth(width), drawWidth ? 150 : 0)
    return () => clearTimeout(timer)
  }, [width, drawWidth])

  const onScroll = () => {
    const root = scroll.current
    if (root) setPage(currentPage(pageBoxes(root), root.scrollTop, root.clientHeight, root.scrollHeight))
  }

  if (failure) {
    return <PdfProblem failure={failure} url={url} filename={filename} onReload={onReload} />
  }

  return (
    <div className={`pdf-viewer${full ? ' is-full' : ''}`}>
      <div className="pdf-toolbar">
        <div className="pdf-zoom" role="group" aria-label="Zoom">
          <button
            type="button"
            className="pdf-btn"
            aria-label="Zoom out"
            title="Zoom out"
            disabled={!ready || zoom <= MIN_ZOOM}
            onClick={() => zoomTo(zoom / ZOOM_STEP)}
          >
            <MinusIcon width={16} height={16} />
          </button>
          {/* 100% is fit-width. */}
          <span className="pdf-level">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="pdf-btn"
            aria-label="Zoom in"
            title="Zoom in"
            disabled={!ready || zoom >= MAX_ZOOM}
            onClick={() => zoomTo(zoom * ZOOM_STEP)}
          >
            <PlusIcon width={16} height={16} />
          </button>
        </div>
        <button
          type="button"
          className="pdf-btn pdf-fit"
          aria-label="Fit width"
          title="Fit width"
          disabled={!ready}
          onClick={() => zoomTo(1)}
        >
          <FitWidthIcon width={18} height={18} />
        </button>
        <span className="pdf-end">
          {ready && (
            <span className="pdf-count" aria-live="polite">
              {page} / {pageCount}
            </span>
          )}
          <button
            type="button"
            className="pdf-btn pdf-fit"
            aria-label={full ? 'Exit full screen' : 'Full screen'}
            title={full ? 'Exit full screen' : 'Full screen'}
            onClick={toggleFull}
          >
            {full ? <CollapseIcon width={18} height={18} /> : <ExpandIcon width={18} height={18} />}
          </button>
        </span>
      </div>
      <div className="pdf-frame">
        <div ref={scroll} className="pdf-scroll" tabIndex={0} aria-label="PDF pages" onScroll={onScroll}>
          <div className="pdf-pages">
            {opened &&
              drawWidth > 0 &&
              Array.from({ length: pageCount }, (_, i) => (
                <PdfPage
                  key={i}
                  doc={opened.doc}
                  number={i + 1}
                  width={width}
                  drawWidth={drawWidth}
                  defaultRatio={opened.ratio}
                  near={near.has(i + 1)}
                />
              ))}
          </div>
        </div>
        {!opened && <div className="viewer-state pdf-loading">Loading PDF…</div>}
      </div>
    </div>
  )
}
