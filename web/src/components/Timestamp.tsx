import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatRFC3339Local } from './format'
import './Timestamp.css'

interface Props {
  iso: string | null | undefined
  // hoverOnly is for labels inside a link: no tap handling and no tab stop, so
  // the surrounding link behaves as if the label were plain text.
  hoverOnly?: boolean
  children: React.ReactNode
}

// Space kept between the tooltip and both its label and the viewport edge.
const GAP = 6
const EDGE = 8

// Closes whichever tooltip is currently open, so that at most one shows.
let closeOpenTooltip: (() => void) | null = null

export default function Timestamp({ iso, hoverOnly = false, children }: Props) {
  const full = formatRFC3339Local(iso)
  const [open, setOpen] = useState(false)
  const labelRef = useRef<HTMLTimeElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  // Set between pointerdown and click. It tells a tap apart from a mouse click,
  // and pointer-driven focus apart from keyboard focus.
  const pointer = useRef<string | null>(null)
  const id = useId()

  useLayoutEffect(() => {
    const label = labelRef.current
    const tip = tipRef.current
    if (!open || !label || !tip) return
    const at = label.getBoundingClientRect()
    const { width, height } = tip.getBoundingClientRect()
    const viewport = document.documentElement.clientWidth
    const left = Math.max(EDGE, Math.min(at.left + at.width / 2 - width / 2, viewport - width - EDGE))
    const above = at.top - height - GAP
    tip.style.left = `${left}px`
    tip.style.top = `${above >= EDGE ? above : at.bottom + GAP}px`
  }, [open, full])

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    closeOpenTooltip?.()
    closeOpenTooltip = close

    const onPointerDown = (e: PointerEvent) => {
      if (!labelRef.current?.contains(e.target as Node)) close()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', close)
    // Attached a frame late: focusing an off-screen label scrolls it into view,
    // and that scroll must not close the tooltip the focus just opened.
    const frame = requestAnimationFrame(() => window.addEventListener('scroll', close, true))
    return () => {
      if (closeOpenTooltip === close) closeOpenTooltip = null
      cancelAnimationFrame(frame)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [open])

  if (!full) return <>{children}</>

  const tapHandlers = hoverOnly
    ? {}
    : {
        tabIndex: 0,
        onPointerDown: (e: React.PointerEvent) => {
          pointer.current = e.pointerType
        },
        onClick: (e: React.MouseEvent) => {
          const type = pointer.current
          pointer.current = null
          if (type === 'touch' || type === 'pen') setOpen((v) => !v)
          e.stopPropagation()
        },
        onFocus: () => {
          if (!pointer.current) setOpen(true)
        },
        onBlur: () => {
          pointer.current = null
          setOpen(false)
        },
      }

  return (
    <>
      <time
        ref={labelRef}
        className={hoverOnly ? 'timestamp' : 'timestamp timestamp-tappable'}
        dateTime={iso!}
        aria-describedby={open ? id : undefined}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') setOpen(true)
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') setOpen(false)
        }}
        {...tapHandlers}
      >
        {children}
      </time>
      {open &&
        createPortal(
          <div ref={tipRef} id={id} role="tooltip" className="timestamp-tooltip">
            {full}
          </div>,
          document.body,
        )}
    </>
  )
}
