import { useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useCapabilities } from '../../capabilities/CapabilitiesContext'
import { useLayout } from '../LayoutContext'
import { PlusIcon } from '../icons'
import AddDialog from './AddDialog'
import { parentFolder, viewedEntry } from './paths'
import './fsops.css'

// The + button before the settings button. Write mode only, and only where
// there is a folder to add to: not on git views.
export default function AddButton() {
  const { write } = useCapabilities()
  const { isFileRoute } = useLayout()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)

  const cur = viewedEntry(location.pathname)
  if (!write || !cur) return null
  const folder = isFileRoute && cur.path ? parentFolder(cur.path) : cur.path

  return (
    <>
      <button
        ref={button}
        type="button"
        className="icon-btn add-btn"
        aria-label="Add"
        title="Add a file or folder"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <PlusIcon />
      </button>
      {open && <AddDialog folder={folder} onClose={() => setOpen(false)} />}
    </>
  )
}
