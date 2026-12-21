import { beforeEach, describe, expect, it } from 'vitest'
import { forgetUpload, recallUpload, rememberUpload, uploadKey } from './uploadStorage'

beforeEach(() => localStorage.clear())

describe('upload storage', () => {
  it('keys by path, size and last-modified time', () => {
    expect(uploadKey('a/b.bin', { size: 5, lastModified: 7 })).toBe('a/b.bin|5|7')
    expect(uploadKey('a/b.bin', { size: 5, lastModified: 8 })).not.toBe(uploadKey('a/b.bin', { size: 5, lastModified: 7 }))
  })

  it('remembers and forgets under explorer.uploads', () => {
    rememberUpload('k', 'abc')
    expect(recallUpload('k')).toBe('abc')
    expect(JSON.parse(localStorage.getItem('explorer.uploads')!)).toEqual({ k: { id: 'abc' } })
    forgetUpload('k')
    expect(recallUpload('k')).toBeNull()
  })

  it('survives broken storage content', () => {
    localStorage.setItem('explorer.uploads', '{not json')
    expect(recallUpload('k')).toBeNull()
    rememberUpload('k', 'x')
    expect(recallUpload('k')).toBe('x')
    localStorage.setItem('explorer.uploads', '[1]')
    expect(recallUpload('k')).toBeNull()
  })

  it('keeps only the most recent 50', () => {
    for (let i = 0; i < 60; i++) rememberUpload(`k${i}`, `id${i}`)
    expect(recallUpload('k0')).toBeNull()
    expect(recallUpload('k59')).toBe('id59')
    expect(Object.keys(JSON.parse(localStorage.getItem('explorer.uploads')!))).toHaveLength(50)
  })
})
