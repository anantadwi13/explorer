import { describe, expect, it } from 'vitest'
import { decodeForEdit, detectIndentUnit, displayText, encodeForSave } from './editText'

const bytes = (...parts: (string | number[])[]): ArrayBuffer => {
  const out: number[] = []
  for (const p of parts) {
    if (typeof p === 'string') out.push(...new TextEncoder().encode(p))
    else out.push(...p)
  }
  return new Uint8Array(out).buffer
}

describe('decodeForEdit', () => {
  it('reads plain LF text', () => {
    expect(decodeForEdit(bytes('a\nb\n'))).toEqual({ text: 'a\nb\n', bom: false, eol: '\n' })
  })

  it('remembers a byte-order mark and removes it from the text', () => {
    expect(decodeForEdit(bytes([0xef, 0xbb, 0xbf], 'hi\n'))).toEqual({ text: 'hi\n', bom: true, eol: '\n' })
  })

  it('detects CRLF and turns it into LF for the editor', () => {
    expect(decodeForEdit(bytes('a\r\nb\r\n'))).toEqual({ text: 'a\nb\n', bom: false, eol: '\r\n' })
  })

  it('counts CRLF at least as many as bare LF as a CRLF file', () => {
    expect(decodeForEdit(bytes('a\r\nb\n')).eol).toBe('\r\n')
    expect(decodeForEdit(bytes('a\r\nb\nc\n')).eol).toBe('\n')
  })

  it('keeps LF for a file with no line break', () => {
    expect(decodeForEdit(bytes('single')).eol).toBe('\n')
    expect(decodeForEdit(bytes('')).eol).toBe('\n')
  })

  it('rejects bytes that are not UTF-8', () => {
    expect(() => decodeForEdit(bytes([0xff, 0xfe, 0x00]))).toThrow()
  })
})

describe('encodeForSave', () => {
  it('restores the byte-order mark and CRLF', () => {
    expect(encodeForSave('a\nb\n', true, '\r\n')).toBe('\uFEFFa\r\nb\r\n')
  })

  it('leaves LF files alone', () => {
    expect(encodeForSave('a\nb', false, '\n')).toBe('a\nb')
  })

  it('round-trips a CRLF file with a byte-order mark', () => {
    const original = '\uFEFFline 1\r\nline 2\r\n'
    const d = decodeForEdit(new TextEncoder().encode(original).buffer as ArrayBuffer)
    expect(encodeForSave(d.text, d.bom, d.eol)).toBe(original)
  })
})

describe('displayText', () => {
  it('shows saved content without the byte-order mark', () => {
    expect(displayText('a\nb', '\r\n')).toBe('a\r\nb')
    expect(displayText('a\nb', '\n')).toBe('a\nb')
  })
})

describe('detectIndentUnit', () => {
  it('uses a tab for a tab-indented file', () => {
    expect(detectIndentUnit('a {\n\tb\n\t\tc\n}\n', 'x.txt')).toBe('\t')
  })
  it('uses the common step for space-indented files', () => {
    expect(detectIndentUnit('a:\n    b\n        c\n    d\n', 'x.py')).toBe('    ')
    expect(detectIndentUnit('a:\n  b\n    c\n  d\n', 'x.yml')).toBe('  ')
    expect(detectIndentUnit('a:\n        b\n', 'x.c')).toBe('        ')
  })
  it('falls back by file name when nothing is indented', () => {
    expect(detectIndentUnit('package main\n', 'main.go')).toBe('\t')
    expect(detectIndentUnit('all:\n', 'Makefile')).toBe('\t')
    expect(detectIndentUnit('all:\n', 'dir/GNUmakefile')).toBe('\t')
    expect(detectIndentUnit('hello\n', 'notes.md')).toBe('  ')
  })
  it('ignores blank lines', () => {
    expect(detectIndentUnit('a\n\n    \n    b\n', 'x.txt')).toBe('    ')
  })
})
