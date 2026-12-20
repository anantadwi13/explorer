import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { useLineSelection } from '../hooks/useLineSelection'
import CodeBlock from './CodeBlock'
import { formatLineHash, parseLineHash } from './lines'

describe('line hash', () => {
  it('parses single lines and ranges in either order', () => {
    expect(parseLineHash('#L3')).toEqual({ start: 3, end: 3 })
    expect(parseLineHash('#L3-L9')).toEqual({ start: 3, end: 9 })
    expect(parseLineHash('#L9-L3')).toEqual({ start: 3, end: 9 })
  })

  it('ignores other hashes', () => {
    for (const hash of ['', '#install', '#L0', '#L', '#L3-', '#l3']) {
      expect(parseLineHash(hash)).toBeNull()
    }
  })

  it('formats', () => {
    expect(formatLineHash(3)).toBe('#L3')
    expect(formatLineHash(9, 3)).toBe('#L3-L9')
  })
})

function Harness() {
  const location = useLocation()
  const { selection, selectLine } = useLineSelection(true)
  return (
    <>
      <CodeBlock code={'a\nb\nc\nd\n'} language={null} selection={selection} onSelectLine={selectLine} />
      <output>{location.search + location.hash}</output>
    </>
  )
}

function setup(entry = '/view/x.txt?view=code') {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Harness />
    </MemoryRouter>,
  )
  const line = (n: number) => screen.getByRole('link', { name: `Line ${n}` })
  const selected = () => [...document.querySelectorAll('.line-text.is-selected')].map((e) => e.textContent)
  const url = () => screen.getByRole('status').textContent
  return { line, selected, url }
}

describe('line selection', () => {
  it('selects a line, then a range with shift', () => {
    const { line, selected, url } = setup()
    fireEvent.click(line(3))
    expect(url()).toBe('?view=code#L3')
    expect(selected()).toEqual(['c'])
    fireEvent.click(line(1), { shiftKey: true })
    expect(url()).toBe('?view=code#L1-L3')
    expect(selected()).toEqual(['a', 'b', 'c'])
  })

  it('highlights the lines named in the URL, ignoring ones past the end', () => {
    const { selected } = setup('/view/x.txt#L3-L99')
    expect(selected()).toEqual(['c', 'd'])
  })

  it('leaves modified clicks to the browser', () => {
    const { line, url } = setup()
    expect(fireEvent.click(line(2), { ctrlKey: true })).toBe(true)
    expect(url()).toBe('?view=code')
  })
})
