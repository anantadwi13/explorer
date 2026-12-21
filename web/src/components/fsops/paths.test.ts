import { describe, expect, it } from 'vitest'
import { isSameOrInside, joinPath, parentFolder, stemLength, viewedEntry, viewUrl } from './paths'

describe('paths', () => {
  it('parentFolder and joinPath', () => {
    expect(parentFolder('a/b/c.md')).toBe('a/b')
    expect(parentFolder('c.md')).toBe('')
    expect(joinPath('', 'x')).toBe('x')
    expect(joinPath('a', 'x')).toBe('a/x')
  })
  it('viewUrl encodes names and marks folders', () => {
    expect(viewUrl('', true)).toBe('/')
    expect(viewUrl('my notes/a#b.md', false)).toBe('/view/my%20notes/a%23b.md')
    expect(viewUrl('docs', true)).toBe('/view/docs/')
  })
  it('viewedEntry decodes and reports the trailing slash', () => {
    expect(viewedEntry('/')).toEqual({ path: '', trailingSlash: true })
    expect(viewedEntry('/view/my%20notes/')).toEqual({ path: 'my notes', trailingSlash: true })
    expect(viewedEntry('/view/a/b.md')).toEqual({ path: 'a/b.md', trailingSlash: false })
    expect(viewedEntry('/git/commits')).toBeNull()
  })
  it('isSameOrInside needs a segment boundary', () => {
    expect(isSameOrInside('a/b', 'a/b')).toBe(true)
    expect(isSameOrInside('a/b/c', 'a/b')).toBe(true)
    expect(isSameOrInside('a/bc', 'a/b')).toBe(false)
  })
  it('stemLength leaves the extension and dotfiles whole', () => {
    expect(stemLength('report.final.md', false)).toBe('report.final'.length)
    expect(stemLength('.env', false)).toBe(4)
    expect(stemLength('Makefile', false)).toBe(8)
    expect(stemLength('v1.2', true)).toBe(4)
  })
})
