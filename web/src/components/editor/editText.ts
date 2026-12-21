// Turning a file's bytes into editor text and back, keeping the details that
// the editor itself cannot: a leading byte-order mark and the kind of line
// break the file uses.

export interface EditableText {
  // The text with every CRLF turned into LF and the byte-order mark removed.
  text: string
  bom: boolean
  eol: '\n' | '\r\n'
}

// decodeForEdit throws when the bytes are not valid UTF-8.
export function decodeForEdit(buf: ArrayBuffer): EditableText {
  // ignoreBOM keeps U+FEFF in the output, so it can be remembered.
  let text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf)
  const bom = text.startsWith('\uFEFF')
  if (bom) text = text.slice(1)
  const crlf = (text.match(/\r\n/g) ?? []).length
  const bareLf = (text.match(/\n/g) ?? []).length - crlf
  // At least as many CRLF as bare LF means a CRLF file; a file without any
  // line break stays LF.
  const eol = crlf > 0 && crlf >= bareLf ? '\r\n' : '\n'
  return { text: text.replace(/\r\n/g, '\n'), bom, eol }
}

// encodeForSave is the inverse: the string to send (the server stores its
// UTF-8 bytes as they are).
export function encodeForSave(text: string, bom: boolean, eol: '\n' | '\r\n'): string {
  return (bom ? '\uFEFF' : '') + (eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text)
}

// displayText is what the read-only viewer shows for saved content: the same
// bytes without the byte-order mark.
export function displayText(text: string, eol: '\n' | '\r\n'): string {
  return eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text
}

// detectIndentUnit picks what Tab inserts from how the file is already
// indented: a tab if tab-indented lines outnumber space-indented ones,
// otherwise the most common step (2, 4 or 8 spaces) between neighbouring lines.
// A file with no indentation gets a tab for Go and Makefiles, two spaces for
// anything else.
export function detectIndentUnit(text: string, filename: string): string {
  let tabLines = 0
  let spaceLines = 0
  let minSpaces = Infinity
  const steps: Record<number, number> = { 2: 0, 4: 0, 8: 0 }
  let prev = 0
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    if (line[0] === '\t') {
      tabLines++
      continue
    }
    const n = line.length - line.trimStart().length
    if (n > 0) {
      spaceLines++
      minSpaces = Math.min(minSpaces, n)
    }
    const d = Math.abs(n - prev)
    if (d in steps) steps[d]++
    prev = n
  }
  if (tabLines > 0 && tabLines >= spaceLines) return '\t'
  if (spaceLines > 0) {
    let best = 0
    for (const w of [2, 4, 8]) if (steps[w] > best) best = steps[w]
    if (best > 0) return ' '.repeat([2, 4, 8].find((w) => steps[w] === best)!)
    return ' '.repeat(minSpaces === 2 || minSpaces === 4 || minSpaces === 8 ? minSpaces : 2)
  }
  const base = filename.split('/').pop() ?? filename
  if (/\.go$/i.test(base) || /^(GNU|BSD)?makefile$/i.test(base) || /\.mk$/i.test(base)) return '\t'
  return '  '
}
