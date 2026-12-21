import { useEffect, useRef, useSyncExternalStore } from 'react'
import Dialog from '../Dialog'
import { formatSize } from '../format'
import MiddleTruncate from './MiddleTruncate'
import TooManyUploads from './TooManyUploads'
import type { UploadController } from './uploadController'
import './upload.css'

interface Props {
  controller: UploadController
  folder: string
  // Close the dialog without cancelling anything (an error was read).
  onClose: () => void
}

function percent(received: number, size: number): number {
  return size <= 0 ? 100 : Math.min(100, Math.floor((received / size) * 100))
}

// The dialog while a file is being uploaded: progress, the "already exists"
// question, the paused state, errors, and the "too many unfinished uploads"
// view. The upload itself runs in the controller, outside React.
export default function UploadPanel({ controller: c, folder, onClose }: Props) {
  const view = useSyncExternalStore(c.subscribe, c.getSnapshot)
  const where = `${folder}/`
  const resume = useRef<HTMLButtonElement>(null)

  // The browser asks before the page is left while bytes are being sent.
  const sending = view.t === 'starting' || view.t === 'sending' || view.t === 'finishing'
  useEffect(() => {
    if (!sending) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [sending])

  // Paused: focus the safe, primary choice rather than Cancel (the first button).
  const paused = view.t === 'paused'
  useEffect(() => {
    if (paused) resume.current?.focus()
  }, [paused])

  if (view.t === 'toomany') {
    return <TooManyUploads key="toomany" fileName={c.name} onClose={onClose} onRoom={() => c.retryStart()} />
  }

  if (view.t === 'replace') {
    return (
      <Dialog
        key="replace"
        title={`Uploading to ${where}`}
        message={
          <>
            <strong>{c.name}</strong> already exists in {where}. Replace it?
          </>
        }
        onEscape={() => void c.cancel()}
        actions={[
          { label: 'Cancel', onClick: () => void c.cancel() },
          { label: 'Replace', primary: true, onClick: () => c.replace() },
        ]}
      />
    )
  }

  if (view.t === 'error') {
    return (
      <Dialog
        key="error"
        role="dialog"
        title={`Uploading to ${where}`}
        onEscape={onClose}
        actions={[{ label: 'Close', primary: true, onClick: onClose }]}
      >
        <p className="upl-file">
          <MiddleTruncate name={c.name} />
        </p>
        <p className="dialog-error upl-error" role="alert">
          {view.message}
        </p>
      </Dialog>
    )
  }

  const received = view.t === 'sending' || view.t === 'paused' ? view.received : view.t === 'finishing' ? c.size : 0
  const pct = percent(received, c.size)

  if (view.t === 'paused') {
    return (
      <Dialog
        key="paused"
        role="dialog"
        title={`Uploading to ${where}`}
        onEscape={() => {}}
        focusFirstAction={false}
        actions={[
          { label: 'Cancel', onClick: () => void c.cancel() },
          { label: 'Resume', primary: true, onClick: () => c.resume(), buttonRef: resume },
        ]}
      >
        <Progress name={c.name} pct={pct} line={`${formatSize(received)} of ${formatSize(c.size)}`} />
        <p className="upl-paused" role="status">
          Upload paused — connection lost
        </p>
      </Dialog>
    )
  }

  const line =
    view.t === 'starting'
      ? 'Starting…'
      : view.t === 'finishing'
        ? 'Finishing…'
        : `${formatSize(received)} of ${formatSize(c.size)}`
  // Screen readers hear the progress every 25%, not on every chunk.
  const announce =
    view.t === 'starting'
      ? `Starting upload of ${c.name}`
      : view.t === 'finishing'
        ? `Finishing upload of ${c.name}`
        : `Uploading ${c.name}, ${Math.floor(pct / 25) * 25}%`

  return (
    <Dialog
      key="progress"
      role="dialog"
      title={`Uploading to ${where}`}
      onEscape={() => {}}
      actions={[{ label: 'Cancel', disabled: view.t === 'finishing', onClick: () => void c.cancel() }]}
    >
      <Progress name={c.name} pct={pct} line={line} />
      <div className="sr-only" role="status" aria-live="polite">
        {announce}
      </div>
    </Dialog>
  )
}

function Progress({ name, pct, line }: { name: string; pct: number; line: string }) {
  return (
    <div className="upl-progress">
      <div className="upl-file">
        <MiddleTruncate name={name} />
      </div>
      <div className="upl-meta">
        <div
          className="upl-bar"
          role="progressbar"
          aria-label={`Uploading ${name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div className="upl-bar-fill" style={{ width: `${pct}%` }} />
        </div>
        <span className="upl-pct">{pct}%</span>
      </div>
      <div className="upl-line">{line}</div>
    </div>
  )
}
