import { Component, lazy, Suspense, type ReactNode } from 'react'
import PdfProblem from './PdfProblem'
import type { PdfViewerProps } from './PdfViewer'
import './PdfViewer.css'

// Everything that imports PDF.js stays behind this import.
const PdfViewer = lazy(() => import('./PdfViewer'))

// A browser may cache a failed import() of the same URL, so the way out is to
// reload the page rather than the file.
class LoadBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

export default function PdfPreview(props: PdfViewerProps) {
  const { url, filename } = props
  return (
    <LoadBoundary
      fallback={
        <PdfProblem failure="load" url={url} filename={filename} onReload={() => window.location.reload()} />
      }
    >
      <Suspense fallback={<div className="viewer-state">Loading PDF…</div>}>
        <PdfViewer {...props} />
      </Suspense>
    </LoadBoundary>
  )
}
