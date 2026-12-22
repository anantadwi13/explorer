import { DownloadIcon } from '../icons'
import type { PdfFailure } from './openPdf'

const MESSAGES: Record<PdfFailure | 'load', string> = {
  password: 'This PDF is password-protected and cannot be previewed.',
  damaged: 'This PDF is damaged and cannot be previewed.',
  changed: 'This file changed while it was open.',
  failed: 'The PDF could not be loaded.',
  load: 'The PDF viewer could not be loaded.',
}

interface Props {
  failure: PdfFailure | 'load'
  url: string
  filename: string
  onReload: () => void
}

// Imports nothing from PDF.js, so it can report that PDF.js failed to load.
export default function PdfProblem({ failure, url, filename, onReload }: Props) {
  return (
    <div className="vw-fallback" role="alert">
      <p>{MESSAGES[failure]}</p>
      {(failure === 'changed' || failure === 'failed' || failure === 'load') && (
        <button type="button" className="btn primary" onClick={onReload}>
          Reload
        </button>
      )}
      <a href={url} download={filename} className="btn">
        <DownloadIcon /> Download
      </a>
    </div>
  )
}
