import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { formatLineHash, parseLineHash, type LineSelection } from '../components/lines'

// Height covered by the sticky top bars.
const TOP_BARS = 110

export type SelectLine = (line: number, extend: boolean) => void

// Keeps the line selection in the URL hash. `ready` says the lines are on
// screen; the view scrolls to a selection it was opened on, but not to one the
// user has just clicked.
export function useLineSelection<T extends HTMLElement = HTMLDivElement>(ready: boolean) {
  const location = useLocation()
  const navigate = useNavigate()
  const selection: LineSelection | null = parseLineHash(location.hash)
  const rootRef = useRef<T>(null)
  const clicked = useRef<string | null>(null)

  const selectLine: SelectLine = (line, extend) => {
    const anchor = extend && selection ? selection.start : line
    const hash = formatLineHash(anchor, line)
    clicked.current = hash
    navigate({ pathname: location.pathname, search: location.search, hash }, { replace: true })
  }

  useEffect(() => {
    if (!ready) {
      clicked.current = null
      return
    }
    if (clicked.current === location.hash || !parseLineHash(location.hash)) return
    const line = rootRef.current?.querySelector('[data-first-selected]')
    if (!line) return
    // Leave the page alone when the line is already on screen.
    const { top, bottom } = line.getBoundingClientRect()
    if (top >= TOP_BARS && bottom <= window.innerHeight) return
    // jsdom has no scrollIntoView.
    line.scrollIntoView?.({ block: 'center' })
  }, [ready, location.hash])

  return { selection, selectLine, rootRef }
}
