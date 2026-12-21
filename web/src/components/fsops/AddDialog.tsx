import { useEffect, useRef, useState } from 'react'
import { createEntry, MAX_UPLOAD_BYTES } from '../../api/fsops'
import Dialog from '../Dialog'
import { FileIcon, FolderIcon, UploadIcon } from '../icons'
import { fsErrorMessage } from './messages'
import { joinPath } from './paths'
import { UploadController } from './uploadController'
import UploadPanel from './UploadPanel'
import { useFsEffects } from './useFsEffects'

interface Props {
  // The folder the new item goes into ('' is the served folder).
  folder: string
  onClose: () => void
}

type Kind = 'file' | 'folder'

// "Add to <folder>/": choose New file, New folder or Upload file. The first two
// ask for a name; the third opens the device's file picker and then the upload
// panel.
export default function AddDialog({ folder, onClose }: Props) {
  const [kind, setKind] = useState<Kind | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [upload, setUpload] = useState<UploadController | null>(null)
  const [pickError, setPickError] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const firstChoice = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const { afterCreate } = useFsEffects()

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // so choosing the same file again fires change again
    if (!file) return
    if (file.size > MAX_UPLOAD_BYTES) {
      setPickError(`${file.name} is larger than 100 MB, the most that can be uploaded.`)
      return
    }
    setPickError(null)
    const c = new UploadController({
      file,
      folder,
      onDismiss: onClose,
      onDone: (path) => {
        onClose()
        afterCreate(path, 'file')
      },
    })
    setUpload(c)
    c.start()
  }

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

  if (upload) return <UploadPanel controller={upload} folder={folder} onClose={onClose} />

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
          <button type="button" className="btn" onClick={() => picker.current?.click()}>
            <UploadIcon /> Upload file
          </button>
          <input ref={picker} type="file" hidden tabIndex={-1} aria-label="File to upload" onChange={onPick} />
        </div>
        {pickError && (
          <p className="dialog-error" role="alert">
            {pickError}
          </p>
        )}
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
        { label: 'Cancel', onClick: onClose },
        { label: 'Create', primary: true, disabled: busy || name === '', onClick: () => void submit() },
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
