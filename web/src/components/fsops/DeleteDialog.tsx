import { useEffect, useRef, useState } from 'react'
import { countFiles, deleteEntry } from '../../api/fsops'
import Dialog from '../Dialog'
import { fsErrorMessage } from './messages'
import { useFsEffects } from './useFsEffects'

interface Props {
  path: string
  name: string
  isDir: boolean
  onClose: () => void
}

type Count = { state: 'loading' } | { state: 'failed' } | { state: 'done'; files: number; capped: boolean }

function countText(c: Count): string {
  if (c.state === 'loading') return 'Counting files…'
  if (c.state === 'failed') return 'The number of files could not be counted.'
  if (c.capped) return 'contains 1,000+ files'
  return `contains ${c.files.toLocaleString('en-US')} ${c.files === 1 ? 'file' : 'files'}`
}

export default function DeleteDialog({ path, name, isDir, onClose }: Props) {
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [count, setCount] = useState<Count>({ state: 'loading' })
  const input = useRef<HTMLInputElement>(null)
  const { afterDelete } = useFsEffects()

  useEffect(() => {
    input.current?.focus()
  }, [])

  useEffect(() => {
    if (!isDir) return
    let cancelled = false
    countFiles(path).then((res) => {
      if (cancelled) return
      setCount(res.ok ? { state: 'done', files: res.data.files, capped: res.data.capped } : { state: 'failed' })
    })
    return () => {
      cancelled = true
    }
  }, [path, isDir])

  const matches = typed === path

  const submit = async () => {
    if (busy || !matches) return
    setBusy(true)
    setError(null)
    const res = await deleteEntry(path, typed)
    setBusy(false)
    if (!res.ok) {
      setError(fsErrorMessage(res.error))
      return
    }
    onClose()
    afterDelete(path)
  }

  return (
    <Dialog
      title={`Delete ${name} permanently?`}
      message={
        <>
          <code>{path}</code>
          <span className="dialog-sub">
            {isDir ? `${countText(count)}. ` : ''}This cannot be undone.
          </span>
        </>
      }
      focusFirstAction={false}
      onEscape={onClose}
      onSubmit={() => void submit()}
      actions={[
        { label: 'Delete', primary: true, danger: true, disabled: !matches || busy, onClick: () => void submit() },
        { label: 'Cancel', onClick: onClose },
      ]}
    >
      <div className="dialog-field">
        <label htmlFor="delete-confirm">Type {path} to confirm</label>
        <input
          id="delete-confirm"
          ref={input}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'delete-error' : undefined}
        />
      </div>
      {error && (
        <p className="dialog-error" id="delete-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
