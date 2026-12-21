import { useEffect, useId, useRef, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import './Dialog.css'

export interface DialogAction {
  label: string
  primary?: boolean
  danger?: boolean
  disabled?: boolean
  onClick: () => void
  // To move focus to this button later.
  buttonRef?: Ref<HTMLButtonElement>
}

interface DialogProps {
  title: string
  // A line of text under the title; use children for anything richer.
  message?: ReactNode
  children?: ReactNode
  actions: DialogAction[]
  onEscape: () => void
  // `alertdialog` (default) for questions that need an answer, `dialog` for forms.
  role?: 'dialog' | 'alertdialog'
  // The primary action button (else the first) takes focus on open unless the content (a text
  // field) takes it itself.
  focusFirstAction?: boolean
  // Enter inside the content runs this (a form's default action).
  onSubmit?: () => void
  // Extra class on the dialog box (a wider box that scrolls its content).
  className?: string
  // A control at the end of the title row (a close button).
  headerAction?: ReactNode
}

// A modal dialog: it moves focus in on open, closes on Escape (capture phase,
// so the app's own Escape shortcut never sees the key), keeps Tab inside and
// gives focus back to what had it before it opened.
export default function Dialog({
  title,
  message,
  children,
  actions,
  onEscape,
  role = 'alertdialog',
  focusFirstAction = true,
  onSubmit,
  className,
  headerAction,
}: DialogProps) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const first = useRef<HTMLButtonElement | null>(null)
  // Initial focus: the primary action when it is enabled, else the first button.
  const focusIdx = Math.max(
    0,
    actions.findIndex((a) => a.primary && !a.disabled),
  )

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    if (focusFirstAction) first.current?.focus()
    return () => {
      if (opener && opener.isConnected) opener.focus()
    }
    // Once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onEscape()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onEscape])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && onSubmit && (e.target as HTMLElement).tagName === 'INPUT') {
      e.preventDefault()
      onSubmit()
      return
    }
    if (e.key !== 'Tab' || !box.current) return
    const items = Array.from(
      box.current.querySelectorAll<HTMLElement>('button:not([disabled]), input, a[href], [tabindex]:not([tabindex="-1"])'),
    )
    if (items.length === 0) return
    const firstEl = items[0]
    const lastEl = items[items.length - 1]
    if (e.shiftKey && document.activeElement === firstEl) {
      e.preventDefault()
      lastEl.focus()
    } else if (!e.shiftKey && document.activeElement === lastEl) {
      e.preventDefault()
      firstEl.focus()
    }
  }

  return createPortal(
    <div className="dialog-scrim">
      <div
        ref={box}
        className={className ? `dialog ${className}` : 'dialog'}
        role={role}
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={message ? `${id}-msg` : undefined}
        onKeyDown={onKeyDown}
      >
        {headerAction ? (
          <div className="dialog-head">
            <h2 id={`${id}-title`}>{title}</h2>
            {headerAction}
          </div>
        ) : (
          <h2 id={`${id}-title`}>{title}</h2>
        )}
        {message && <p id={`${id}-msg`}>{message}</p>}
        {children}
        <div className="dialog-actions">
          {actions.map((a, i) => (
            <button
              key={a.label}
              ref={(el) => {
                if (i === focusIdx) first.current = el
                if (typeof a.buttonRef === 'function') a.buttonRef(el)
                else if (a.buttonRef) a.buttonRef.current = el
              }}
              className={`btn${a.primary ? ' primary' : ''}${a.danger ? ' danger' : ''}`}
              disabled={a.disabled}
              onClick={a.onClick}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  )
}
