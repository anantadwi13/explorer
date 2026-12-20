import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useBlocker } from 'react-router-dom'
import * as api from '../../api/client'
import type { ApiError } from '../../api/types'
import { useLayout } from '../LayoutContext'
import { displayText, encodeForSave, type EditableText } from './editText'
import type { CodeEditorHandle } from './CodeEditor'
import { loadCodeEditor } from './loadCodeEditor'
import './EditSession.css'

// The editor and CodeMirror behind it are fetched on demand (or preloaded in
// the background in write mode, see CapabilitiesProvider).
const newLazyEditor = () => lazy(loadCodeEditor)

// Catches a failed load of the editor chunk (typically the server was
// restarted with a new build, so the page asks for a file that is gone) so
// that only the editor area shows an error and the rest of the app keeps working.
class EditorLoadBoundary extends Component<
  { onRetry: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="vw-fallback" role="alert">
        <strong>Couldn&apos;t load the editor.</strong>
        <p>The editor files could not be fetched. Check the connection, or reload if the server was updated.</p>
        <div className="dialog-actions">
          <button className="btn btn-sm" onClick={this.props.onRetry}>Try again</button>
          <button className="btn btn-sm" onClick={() => window.location.reload()}>Reload page</button>
        </div>
      </div>
    )
  }
}

export interface SavedInfo {
  // The content as the viewer shows it (no byte-order mark).
  text: string
  size: number
  mtime: string
}

export interface EditActions {
  dirty: boolean
  saving: boolean
  onSave: () => void
  onClose: () => void
}

interface Props {
  path: string
  filename: string
  initial: EditableText
  etag: string
  wrap: boolean
  onSaved: (info: SavedInfo) => void
  onClose: () => void
  // The file header differs between viewing and editing, so the viewer draws
  // it and this component hands over the editing actions.
  renderHead: (actions: EditActions) => ReactNode
}

function saveErrorMessage(error: ApiError): string {
  switch (error.error) {
    case 'unauthorized':
      return 'Your session has expired. Log in again in another tab, then press Save; your text is kept here.'
    case 'read_only':
      return 'The server is read-only.'
    case 'forbidden_path':
      return 'Files inside .git cannot be changed.'
    case 'too_large':
      return 'The file is over 5 MB and cannot be saved.'
    default:
      return error.message || 'Saving failed.'
  }
}

// Everything that happens while a file is open in the editor: saving, the
// conflict and discard prompts, and the guards against losing changes.
export default function EditSession({ path, filename, initial, etag, wrap, onSaved, onClose, renderHead }: Props) {
  const { showToast } = useLayout()
  const editor = useRef<CodeEditorHandle>(null)
  // A lazy component caches a rejected promise, so a retry needs a new one. A
  // browser may also cache the failed import() of the same URL; when a retry
  // cannot succeed for that reason, Reload page is the way out.
  const [CodeEditor, setCodeEditor] = useState(newLazyEditor)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const retryLoad = () => {
    setCodeEditor(newLazyEditor)
    setLoadAttempt((n) => n + 1)
  }
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The ETag of the version being edited; a save moves it forward.
  const etagRef = useRef(etag)
  const savingRef = useRef(false)

  const save = useCallback(
    async (ifMatch?: string) => {
      const ed = editor.current
      if (!ed || savingRef.current) return
      savingRef.current = true
      setSaving(true)
      setError(null)
      const snap = ed.snapshot()
      const body = encodeForSave(snap.text, initial.bom, initial.eol)
      const res = await api.saveFile(path, body, ifMatch ?? etagRef.current)
      savingRef.current = false
      setSaving(false)
      if (res.ok) {
        etagRef.current = res.data.etag
        snap.markSaved()
        onSaved({ text: displayText(snap.text, initial.eol), size: res.data.size, mtime: res.data.mtime })
        showToast('Saved')
      } else if (res.error.error === 'conflict') {
        setConflict(true)
      } else {
        setError(saveErrorMessage(res.error))
      }
    },
    [path, initial, onSaved, showToast],
  )

  // Ctrl/Cmd+S while the editor is open never reaches the browser's "Save
  // page". Inside the editor its own keymap has already handled the key.
  const dirtyRef = useRef(dirty)
  useEffect(() => {
    dirtyRef.current = dirty
  })
  const saveRef = useRef(save)
  useEffect(() => {
    saveRef.current = save
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 's') return
      if (e.defaultPrevented) return
      e.preventDefault()
      if (dirtyRef.current) void saveRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Reloading or closing the tab: the browser's own warning.
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  // Any navigation inside the app that changes the page waits for an answer.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  )

  const requestClose = () => {
    if (dirty) setConfirmClose(true)
    else onClose()
  }

  const onEditorSave = useCallback(() => {
    if (dirtyRef.current) void saveRef.current()
  }, [])

  const onSaveClick = () => void save()

  const asking = confirmClose || blocker.state === 'blocked'

  return (
    <div className="file-detail">
      <HeadSlot render={renderHead} dirty={dirty} saving={saving} onSave={onSaveClick} onClose={requestClose} />
      {error && (
        <div className="editor-error" role="alert">
          {error}
        </div>
      )}
      <EditorLoadBoundary key={loadAttempt} onRetry={retryLoad}>
        <Suspense fallback={<div className="viewer-state">Loading editor…</div>}>
          <CodeEditor
            ref={editor}
            initialText={initial.text}
            filename={filename}
            wrap={wrap}
            onDirtyChange={setDirty}
            onSave={onEditorSave}
          />
        </Suspense>
      </EditorLoadBoundary>

      {conflict && (
        <Dialog
          title="File changed on disk"
          message="This file changed on disk since you opened it."
          actions={[
            {
              label: 'Overwrite',
              primary: true,
              onClick: () => {
                setConflict(false)
                void save('*')
              },
            },
            { label: 'Cancel', onClick: () => setConflict(false) },
          ]}
          onEscape={() => setConflict(false)}
        />
      )}
      {asking && !conflict && (
        <Dialog
          title="Discard changes?"
          message="You have unsaved changes in this file."
          actions={[
            {
              label: 'Discard',
              primary: true,
              onClick: () => {
                if (blocker.state === 'blocked') blocker.proceed()
                else onClose()
              },
            },
            {
              label: 'Keep editing',
              onClick: () => {
                setConfirmClose(false)
                if (blocker.state === 'blocked') blocker.reset()
              },
            },
          ]}
          onEscape={() => {
            setConfirmClose(false)
            if (blocker.state === 'blocked') blocker.reset()
          }}
        />
      )}
    </div>
  )
}

function HeadSlot({ render, ...actions }: EditActions & { render: Props['renderHead'] }) {
  return <>{render(actions)}</>
}

interface DialogProps {
  title: string
  message: string
  actions: { label: string; primary?: boolean; onClick: () => void }[]
  onEscape: () => void
}

function Dialog({ title, message, actions, onEscape }: DialogProps) {
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    first.current?.focus()
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onEscape()
    }
    // Capture, so the app's own Escape shortcut never sees the key.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onEscape])
  return (
    <div className="dialog-scrim">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" aria-describedby="dialog-msg">
        <h2 id="dialog-title">{title}</h2>
        <p id="dialog-msg">{message}</p>
        <div className="dialog-actions">
          {actions.map((a, i) => (
            <button
              key={a.label}
              ref={i === 0 ? first : undefined}
              className={`btn${a.primary ? ' primary' : ''}`}
              onClick={a.onClick}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
