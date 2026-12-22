import { PDFDataRangeTransport } from 'pdfjs-dist/legacy/build/pdf.min.mjs'
import { rawFetch } from '../../api/session'

export type RangeFailure = 'changed' | 'failed'

// Feeds PDF.js from /raw/ by byte range. Going through rawFetch keeps the one
// `unauthorized` handler, and comparing validators stops a file that changed
// while open from being read as a mix of two versions.
export class RawRangeTransport extends PDFDataRangeTransport {
  private readonly url: string
  private readonly onFail: (failure: RangeFailure) => void
  private readonly controller = new AbortController()
  private etag: string | null = null

  constructor(url: string, length: number, onFail: (failure: RangeFailure) => void) {
    super(length, null)
    this.url = url
    this.onFail = onFail
  }

  requestDataRange(begin: number, end: number): void {
    void this.read(begin, end)
  }

  abort(): void {
    this.controller.abort()
  }

  private async read(begin: number, end: number): Promise<void> {
    try {
      const r = await rawFetch(this.url, {
        headers: { Range: `bytes=${begin}-${end - 1}` },
        signal: this.controller.signal,
      })
      if (r.status !== 206) {
        // 200: not the range asked for. 404/416: gone or now shorter.
        this.fail([200, 404, 416].includes(r.status) ? 'changed' : 'failed')
        return
      }
      const etag = r.headers.get('ETag')
      const total = Number(r.headers.get('Content-Range')?.split('/')[1])
      this.etag ??= etag
      if (etag !== this.etag || total !== this.length) {
        this.fail('changed')
        return
      }
      const chunk = new Uint8Array(await r.arrayBuffer())
      if (!this.controller.signal.aborted) this.onDataRange(begin, chunk)
    } catch {
      this.fail('failed')
    }
  }

  private fail(failure: RangeFailure): void {
    if (this.controller.signal.aborted) return
    this.controller.abort()
    this.onFail(failure)
  }
}
