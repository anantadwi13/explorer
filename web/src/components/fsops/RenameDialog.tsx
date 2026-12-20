import { useEffect, useRef, useState } from 'react'
import { renameEntry } from '../../api/fsops'
import Dialog from '../Dialog'
import { fsErrorMessage } from './messages'
import { joinPath, parentFolder, stemLength } from './paths'
import { useFsEffects } from './useFsEffects'

interface Props {
  path: string
  name: string
  isDir: boolean
  onClose: () => void
}

export default function RenameDialog({ path, name, isDir, onClose }: Props) {
  const [value, setValue] = useState(name)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const { afterRename } = useFsEffects()

  useEffect(() => {
    const el = input.current
    if (!el) return
    el.focus()
    el.setSelectionRange(0, stemLength(name, isDir))
  }, [name, isDir])

  const submit = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    const res = await renameEntry(path, value)
    setBusy(false)
    if (!res.ok) {
      setError(fsErrorMessage(res.error))
      return
    }
    onClose()
    afterRename(path, joinPath(parentFolder(path), value))
  }

  return (
    <Dialog
      title={`Rename ${name}`}
      role="dialog"
      focusFirstAction={false}
      onEscape={onClose}
      onSubmit={() => void submit()}
      actions={[
        { label: 'Rename', primary: true, disabled: busy || value === '', onClick: () => void submit() },
        { label: 'Cancel', onClick: onClose },
      ]}
    >
      <div className="dialog-field">
        <label htmlFor="rename-name">New name</label>
        <input
          id="rename-name"
          ref={input}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'rename-error' : undefined}
        />
      </div>
      {error && (
        <p className="dialog-error" id="rename-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
