import { getDocument, GlobalWorkerOptions, version, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.min.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { rawFetch } from '../../api/session'
import { RawRangeTransport } from './transport'

GlobalWorkerOptions.workerSrc = workerUrl

export type PdfFailure = 'password' | 'damaged' | 'changed' | 'failed'

export interface PdfSource {
  url: string
  size: number
  // Pinned to a commit: the server reads the whole blob on every request, so
  // ranges would only repeat that. Fetch it once instead.
  whole: boolean
}

// Copied into the build by the pdfjsAssets plugin in vite.config.ts.
const assets = `/pdfjs/${version}/`

// Opens a PDF and reports the document or the first failure. The returned
// function releases the document, its worker and any request in flight.
export function openPdf(
  source: PdfSource,
  onOpen: (doc: PDFDocumentProxy) => void,
  onFail: (failure: PdfFailure) => void,
): () => void {
  let closed = false
  let task: ReturnType<typeof getDocument> | null = null
  const controller = new AbortController()

  const close = () => {
    closed = true
    controller.abort()
    void task?.destroy()
  }
  const fail = (failure: PdfFailure) => {
    if (closed) return
    close()
    onFail(failure)
  }

  const run = async () => {
    if (source.size === 0) return fail('damaged')
    const options = {
      cMapUrl: `${assets}cmaps/`,
      standardFontDataUrl: `${assets}standard_fonts/`,
      wasmUrl: `${assets}wasm/`,
      iccUrl: `${assets}iccs/`,
      maxImageSize: 50_000_000,
      enableXfa: false,
    }
    if (source.whole) {
      const r = await rawFetch(source.url, { signal: controller.signal })
      if (!r.ok) return fail('failed')
      const data = await r.arrayBuffer()
      if (closed) return
      task = getDocument({ ...options, data })
    } else {
      const range = new RawRangeTransport(source.url, source.size, fail)
      task = getDocument({ ...options, range, disableAutoFetch: true, disableStream: true })
    }
    const doc = await task.promise
    if (!closed) onOpen(doc)
  }

  run().catch((e: unknown) => {
    const name = e instanceof Error ? e.name : ''
    fail(name === 'PasswordException' ? 'password' : name === 'InvalidPDFException' ? 'damaged' : 'failed')
  })

  return close
}
