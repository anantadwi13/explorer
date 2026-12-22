import { afterEach, describe, expect, it, vi } from 'vitest'
import { RawRangeTransport } from './transport'

// PDF.js itself needs a real browser; only the base class is used here.
vi.mock('pdfjs-dist/legacy/build/pdf.min.mjs', () => ({
  PDFDataRangeTransport: class {
    length: number
    constructor(length: number) {
      this.length = length
    }
    onDataRange() {}
  },
}))

const partial = (etag: string, total: number) =>
  new Response('abcd', { status: 206, headers: { ETag: etag, 'Content-Range': `bytes 0-3/${total}` } })

function setup(...responses: Response[]) {
  const fetchMock = vi.fn<typeof fetch>()
  for (const r of responses) fetchMock.mockResolvedValueOnce(r)
  vi.stubGlobal('fetch', fetchMock)
  const onFail = vi.fn()
  const transport = new RawRangeTransport('/raw/a.pdf', 8, onFail)
  const onData = vi.spyOn(transport, 'onDataRange')
  return { transport, fetchMock, onFail, onData }
}

const settle = () => new Promise((r) => setTimeout(r, 0))

afterEach(() => vi.unstubAllGlobals())

describe('RawRangeTransport', () => {
  it('asks for an inclusive range and passes the bytes on', async () => {
    const { transport, fetchMock, onData, onFail } = setup(partial('"1"', 8))
    transport.requestDataRange(0, 4)
    await settle()
    expect(fetchMock.mock.calls[0][1]?.headers).toEqual({ Range: 'bytes=0-3' })
    expect(onData.mock.calls[0][0]).toBe(0)
    expect(String.fromCharCode(...onData.mock.calls[0][1]!)).toBe('abcd')
    expect(onFail).not.toHaveBeenCalled()
  })

  it.each([
    ['another ETag', [partial('"1"', 8), partial('"2"', 8)]],
    ['another length', [partial('"1"', 8), partial('"1"', 9)]],
    ['the whole file', [partial('"1"', 8), new Response('x', { status: 200 })]],
    ['a deleted file', [partial('"1"', 8), new Response('', { status: 404 })]],
  ])('reports a change on %s, once', async (_name, responses) => {
    const { transport, onData, onFail } = setup(...responses)
    transport.requestDataRange(0, 4)
    await settle()
    transport.requestDataRange(4, 8)
    await settle()
    expect(onFail).toHaveBeenCalledExactlyOnceWith('changed')
    expect(onData).toHaveBeenCalledTimes(1)
  })

  it('reports other errors as a failure', async () => {
    const { transport, onFail } = setup(new Response('', { status: 500 }))
    transport.requestDataRange(0, 4)
    await settle()
    expect(onFail).toHaveBeenCalledWith('failed')
  })

  it('says nothing after abort', async () => {
    const { transport, onFail, onData } = setup(partial('"1"', 8))
    transport.requestDataRange(0, 4)
    transport.abort()
    await settle()
    expect(onData).not.toHaveBeenCalled()
    expect(onFail).not.toHaveBeenCalled()
  })
})
