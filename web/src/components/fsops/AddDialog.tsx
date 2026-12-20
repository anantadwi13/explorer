import { useEffect, useRef, useState } from 'react'
import { createEntry } from '../../api/fsops'
import Dialog from '../Dialog'
import { FileIcon, FolderIcon } from '../icons'
import { fsErrorMessage } from './messages'
import { joinPath } from './paths'
import { useFsEffects } from './useFsEffects'

interface Props {
  // The folder the new item goes into ('' is the served folder).
  folder: string
  onClose: () => void
}

type Kind = 'file' | 'folder'

// "Add to <folder>/": choose New file or New folder, then name it. Upload will
// add a third button here.
export default function AddDialog({ folder, onClose }: Props) {
  const [kind, setKind] = useState<Kind | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const firstChoice = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const { afterCreate } = useFsEffects()

  useEffect(() => {
    if (kind === null) firstChoice.current?.focus()
    else input.current?.focus()
  }, [kind])

  const submit = async () => {
    if (!kind || busy) return
    setBusy(true)
    setError(null)
    const target = joinPath(folder, name)
    const res = await createEntry(target, kind)
    setBusy(false)
    if (!res.ok) {
      setError(fsErrorMessage(res.error))
      return
    }
    onClose()
    afterCreate(res.data.path, kind)
  }

  const title = `Add to ${folder}/`

  if (kind === null) {
    return (
      <Dialog
        title={title}
        role="dialog"
        focusFirstAction={false}
        onEscape={onClose}
        actions={[{ label: 'Cancel', onClick: onClose }]}
      >
        <div className="dialog-choices">
          <button ref={firstChoice} type="button" className="btn" onClick={() => setKind('file')}>
            <FileIcon /> New file
          </button>
          <button type="button" className="btn" onClick={() => setKind('folder')}>
            <FolderIcon /> New folder
          </button>
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog
      title={title}
      role="dialog"
      focusFirstAction={false}
      onEscape={onClose}
      onSubmit={() => void submit()}
      actions={[
        { label: 'Create', primary: true, disabled: busy || name === '', onClick: () => void submit() },
        { label: 'Cancel', onClick: onClose },
      ]}
    >
      <div className="dialog-field">
        <label htmlFor="add-name">{kind === 'file' ? 'New file name' : 'New folder name'}</label>
        <input
          id="add-name"
          ref={input}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'add-error' : undefined}
        />
      </div>
      {error && (
        <p className="dialog-error" id="add-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
