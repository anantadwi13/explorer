import type { SelectLine } from '../hooks/useLineSelection'
import { isSelected, type LineSelection } from './lines'

interface Props {
  line: number
  className: string
  selection?: LineSelection | null
  onSelect?: SelectLine
}

// LineNumber is a gutter cell that links to its line. It stays out of the tab
// order: one stop per line would bury the rest of the page.
export default function LineNumber({ line, className, selection, onSelect }: Props) {
  return (
    <a
      className={isSelected(selection, line) ? `${className} is-selected` : className}
      href={`#L${line}`}
      aria-label={`Line ${line}`}
      tabIndex={-1}
      data-first-selected={selection?.start === line ? '' : undefined}
      // Shift-click would otherwise extend the browser's text selection.
      onMouseDown={(e) => {
        if (e.shiftKey) e.preventDefault()
      }}
      onClick={(e) => {
        // Leave "open in new tab" and friends to the browser.
        if (!onSelect || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey) return
        e.preventDefault()
        onSelect(line, e.shiftKey)
      }}
    >
      {line}
    </a>
  )
}
