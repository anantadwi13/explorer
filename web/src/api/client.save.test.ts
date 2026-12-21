import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getCapabilities, saveFile } from './client'

const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('saveFile', () => {
  it('PUTs the UTF-8 bytes to /raw/<path> with If-Match and returns the new ETag', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ size: 7, mtime: '2026-01-01T00:00:00Z' }), {
        status: 200,
        headers: { ETag: '"abc-7"' },
      }),
    )
    const res = await saveFile('dir/a b.md', '\uFEFFé\r\n', '"old"')
    expect(res).toEqual({ ok: true, data: { size: 7, mtime: '2026-01-01T00:00:00Z', etag: '"abc-7"' } })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/raw/dir/a%20b.md')
    expect(init?.method).toBe('PUT')
    expect((init?.headers as Record<string, string>)['If-Match']).toBe('"old"')
    const body = init?.body as Uint8Array
    expect(Array.from(body)).toEqual([0xef, 0xbb, 0xbf, 0xc3, 0xa9, 0x0d, 0x0a])
  })

  it('returns the typed error and does not redirect on 401', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: 'unauthorized', message: 'login required' }), { status: 401 }),
    )
    const replace = vi.spyOn(window.history, 'replaceState')
    const res = await saveFile('a.md', 'x', '*')
    expect(res).toEqual({ ok: false, status: 401, error: { error: 'unauthorized', message: 'login required' } })
    expect(replace).not.toHaveBeenCalled()
  })

  it('reports a conflict', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'conflict', message: 'changed' }), { status: 412 }))
    const res = await saveFile('a.md', 'x', '"stale"')
    expect(!res.ok && res.error.error).toBe('conflict')
  })

  it('turns a network failure into internal_error', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    const res = await saveFile('a.md', 'x', '*')
    expect(!res.ok && res.error.error).toBe('internal_error')
  })
})

describe('getCapabilities', () => {
  it('reads /api/capabilities', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ write: true }), { status: 200 }))
    expect(await getCapabilities()).toEqual({ ok: true, data: { write: true } })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/capabilities')
  })
})
