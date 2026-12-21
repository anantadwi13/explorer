import { useEffect, useRef, useState } from 'react'
import { cancelUpload, listUploads, type UploadInfo } from '../../api/fsops'
import Dialog from '../Dialog'
import { formatRelative, formatRFC3339Local, formatSize } from '../format'
import { CloseIcon } from '../icons'
import MiddleTruncate from './MiddleTruncate'
import { parentFolder, baseName } from './paths'
import './upload.css'

// The server keeps at most this many unfinished uploads.
const MAX_UNFINISHED = 10

interface Props {
  // Name of the file the user wants to upload.
  fileName: string
  onClose: () => void
  // There is room for one more: start the upload again.
  onRoom: () => void
}

function folderLine(path: string): string {
  const dir = parentFolder(path)
  return dir ? `${dir}/` : '/'
}

function percent(received: number, size: number): number {
  return size <= 0 ? 100 : Math.min(100, Math.floor((received / size) * 100))
}

// The view that replaces the upload panel when the server refuses a start
// because too many unfinished uploads exist: it lists them so the user can
// discard one to make room.
export default function TooManyUploads({ fileName, onClose, onRoom }: Props) {
  const [rows, setRows] = useState<UploadInfo[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const discardButtons = useRef(new Map<string, HTMLButtonElement>())
  const uploadButton = useRef<HTMLButtonElement>(null)
  // Where focus goes after the next change of the list.
  const focusNext = useRef<string | 'upload' | null>(null)
  const roomCalled = useRef(false)

  useEffect(() => {
    let cancelled = false
    void listUploads().then((res) => {
      if (cancelled) return
      if (!res.ok) {
        setFailure(res.error.message || 'Could not load the unfinished uploads.')
        return
      }
      // Someone made room in the meantime: just upload.
      if (res.data.uploads.length < MAX_UNFINISHED && !roomCalled.current) {
        roomCalled.current = true
        onRoom()
        return
      }
      setRows(res.data.uploads)
    })
    return () => {
      cancelled = true
    }
    // Once, when the view opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const target = focusNext.current
    if (target === null) return
    focusNext.current = null
    if (target === 'upload') uploadButton.current?.focus()
    else discardButtons.current.get(target)?.focus()
  }, [rows])

  const discard = async (row: UploadInfo) => {
    if (!rows || busy) return
    setBusy(row.id)
    setRowErrors((e) => {
      const { [row.id]: _gone, ...rest } = e
      void _gone
      return rest
    })
    const res = await cancelUpload(row.id)
    setBusy(null)
    if (!res.ok && res.error.error !== 'not_found') {
      setRowErrors((e) => ({ ...e, [row.id]: res.error.message || 'Could not discard this upload.' }))
      return
    }
    const i = rows.findIndex((r) => r.id === row.id)
    const next = rows[i + 1] ?? rows[i - 1]
    focusNext.current = next ? next.id : 'upload'
    setRows(rows.filter((r) => r.id !== row.id))
  }

  const full = rows !== null && rows.length >= MAX_UNFINISHED
  const loading = rows === null && failure === null

  return (
    <Dialog
      title="Too many unfinished uploads"
      role="dialog"
      className="dialog-wide dialog-scroll"
      focusFirstAction={false}
      onEscape={onClose}
      headerAction={
        <button type="button" className="dialog-x" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
      }
      message={`Discard one to upload ${fileName}. To finish one, upload that file again into its folder.`}
      actions={[
        { label: 'Close', onClick: onClose },
        { label: 'Upload', primary: true, disabled: rows === null || full, onClick: onRoom, buttonRef: uploadButton },
      ]}
    >
      {loading && (
        <p className="upl-loading" role="status">
          Loading unfinished uploads…
        </p>
      )}
      {failure && (
        <p className="dialog-error" role="alert">
          {failure}
        </p>
      )}
      {rows && (
        <ul className="upl-list" aria-label="Unfinished uploads">
          {rows.map((r) => {
            const pct = percent(r.received, r.size)
            const abs = formatRFC3339Local(r.updated) ?? undefined
            return (
              <li key={r.id} className="upl-row" aria-label={r.path}>
                <div className="upl-text">
                  <MiddleTruncate name={baseName(r.path)} title={r.path} className="upl-name" />
                  <div className="upl-sub">
                    <span className="upl-folder">{folderLine(r.path)}</span>
                    <span className="upl-meta-text">
                      {' · '}
                      {formatSize(r.received)} of {formatSize(r.size)} ·{' '}
                      <time dateTime={r.updated} title={abs}>
                        {formatRelative(r.updated)}
                      </time>
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm upl-discard"
                  aria-label={`Discard ${r.path}`}
                  disabled={busy === r.id}
                  ref={(el) => {
                    if (el) discardButtons.current.set(r.id, el)
                    else discardButtons.current.delete(r.id)
                  }}
                  onClick={() => void discard(r)}
                >
                  Discard
                </button>
                <div
                  className="upl-bar upl-bar-thin"
                  role="progressbar"
                  aria-label={`${baseName(r.path)} uploaded`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct}
                >
                  <div className="upl-bar-fill" style={{ width: `${pct}%` }} />
                </div>
                {rowErrors[r.id] && (
                  <p className="upl-row-error" role="alert">
                    {rowErrors[r.id]}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Dialog>
  )
}
