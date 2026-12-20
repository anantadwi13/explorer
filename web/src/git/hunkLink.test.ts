import { describe, expect, it } from 'vitest'
import type { GitFileHeader, GitHunk } from '../api/types'
import { hunkLink } from './hunkLink'

const file = (path: string, over: Partial<GitFileHeader> = {}) =>
  ({ status: 'M', old_path: path, new_path: path, ...over }) as GitFileHeader
const hunk = (old_start: number, old_lines: number, new_start: number, new_lines: number) =>
  ({ old_start, old_lines, new_start, new_lines, header: '', lines: [] }) as GitHunk

describe('hunkLink', () => {
  it('pins a commit hunk', () => {
    expect(hunkLink(file('main.go'), hunk(3, 4, 3, 6), 'commit', 'abc')).toBe('/view/main.go?view=code&ref=abc#L3-L8')
  })

  it('links the parent for a deleted file', () => {
    const deleted = file('old.go', { status: 'D', new_path: null })
    expect(hunkLink(deleted, hunk(1, 5, 0, 0), 'commit', 'abc')).toBe('/view/old.go?view=code&ref=abc%5E#L1-L5')
  })

  it('links the working tree for unstaged hunks, but not deletions', () => {
    expect(hunkLink(file('a.md'), hunk(10, 3, 10, 3), 'unstaged')).toBe('/view/a.md?view=code#L10-L12')
    expect(hunkLink(file('a.md'), hunk(1, 2, 0, 0), 'unstaged')).toBeNull()
  })

  it('writes a one-line range as one line and encodes the path', () => {
    expect(hunkLink(file('d/c# ?.cs'), hunk(1, 1, 7, 1), 'staged')).toBe('/view/d/c%23%20%3F.cs?view=code#L7')
  })

  it('gives images no link', () => {
    expect(hunkLink(file('i.svg'), hunk(1, 1, 1, 1), 'commit', 'abc')).toBeNull()
  })
})
