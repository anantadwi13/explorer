import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { fitMiddle } from './paths'

// A file name that is shortened in the middle when it does not fit, so the
// extension always stays visible: "scan-of-a-very-long-docu…ame-2026.pdf".
// CSS cannot do this without leaving a gap around the ellipsis, so the text is
// fitted by measuring. The full name stays in the accessibility tree and in
// `title`.
interface Props {
  name: string
  // Shown as the tooltip: the full path.
  title?: string
  className?: string
}

export default function MiddleTruncate({ name, title, className }: Props) {
  const text = useRef<HTMLSpanElement>(null)
  const fit = useCallback(() => {
    if (text.current) fitMiddle(text.current, name)
  }, [name])

  useLayoutEffect(fit, [fit])
  useEffect(() => {
    const el = text.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [fit])

  return (
    <span className={`mid-trunc${className ? ` ${className}` : ''}`} title={title ?? name}>
      <span className="sr-only">{name}</span>
      {/* filled in by fitMiddle; React never renders children here */}
      <span ref={text} className="mid-trunc-text" aria-hidden="true" />
    </span>
  )
}
