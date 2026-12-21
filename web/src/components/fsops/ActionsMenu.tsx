import { useCallback, useEffect, useRef, useState } from 'react'
import { useClickOutside } from '../../hooks/useClickOutside'
import { MoreIcon } from '../icons'
import RenameDialog from './RenameDialog'
import DeleteDialog from './DeleteDialog'
import './fsops.css'

interface Props {
  // Path of the entry, relative to the served folder.
  path: string
  name: string
  isDir: boolean
  className?: string
}

// The ⋯ button of a folder row or the file header: a small menu with Rename
// and Delete, and the dialogs those open. The button is always visible.
export default function ActionsMenu({ path, name, isDir, className }: Props) {
  const [open, setOpen] = useState(false)
  const [up, setUp] = useState(false)
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])
  const ref = useClickOutside<HTMLDivElement>(open, close)

  const toggle = () => {
    if (!open && button.current) {
      // Open upwards when there is no room below.
      setUp(button.current.getBoundingClientRect().bottom + 110 > window.innerHeight)
    }
    setOpen((o) => !o)
  }

  useEffect(() => {
    if (!open) return
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Not the app's own Escape shortcut as well.
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
        button.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, ref])

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length
    items[next]?.focus()
  }

  const choose = (which: 'rename' | 'delete') => {
    // Focus goes back to the button first, so the dialog returns it there.
    button.current?.focus()
    setOpen(false)
    setDialog(which)
  }

  return (
    <div className={`actions-menu${className ? ' ' + className : ''}`} ref={ref}>
      <button
        ref={button}
        type="button"
        className="icon-btn actions-btn"
        aria-label={`Actions for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        <MoreIcon />
      </button>
      {open && (
        <div className={`actions-popover${up ? ' is-up' : ''}`} role="menu" onKeyDown={onMenuKey}>
          <button type="button" role="menuitem" className="actions-item" onClick={() => choose('rename')}>
            Rename
          </button>
          <button type="button" role="menuitem" className="actions-item is-danger" onClick={() => choose('delete')}>
            Delete
          </button>
        </div>
      )}
      {dialog === 'rename' && (
        <RenameDialog path={path} name={name} isDir={isDir} onClose={() => setDialog(null)} />
      )}
      {dialog === 'delete' && (
        <DeleteDialog path={path} name={name} isDir={isDir} onClose={() => setDialog(null)} />
      )}
    </div>
  )
}
