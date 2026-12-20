export interface LineSelection {
  start: number
  end: number
}

// parseLineHash reads `#L10` or `#L10-L20`. Any other hash is not a selection.
export function parseLineHash(hash: string): LineSelection | null {
  const m = /^#L(\d+)(?:-L(\d+))?$/.exec(hash)
  if (!m) return null
  const a = Number(m[1])
  const b = m[2] ? Number(m[2]) : a
  if (a < 1 || b < 1) return null
  return { start: Math.min(a, b), end: Math.max(a, b) }
}

export function formatLineHash(a: number, b: number = a): string {
  const start = Math.min(a, b)
  const end = Math.max(a, b)
  return start === end ? `#L${start}` : `#L${start}-L${end}`
}

export function isSelected(selection: LineSelection | null | undefined, line: number): boolean {
  return !!selection && line >= selection.start && line <= selection.end
}
