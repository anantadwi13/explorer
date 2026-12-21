import type { ApiError, ApiResult } from '../../api/types'

// The chunk loop of an upload, without any DOM or React: it sends the file in
// slices from where the server says it is, and survives a flaky connection.

export const CHUNK_SIZE = 4 * 1024 * 1024
// Waits before the first, second and third retry of a failed chunk.
export const RETRY_DELAYS_MS = [1000, 2000, 4000]

export interface EngineApi {
  chunk(id: string, offset: number, body: Blob, signal: AbortSignal): Promise<ApiResult<{ received: number }>>
  status(id: string): Promise<ApiResult<{ path: string; size: number; received: number }>>
}

export interface Sliceable {
  size: number
  slice(start: number, end: number): Blob
}

export type SendOutcome =
  | { kind: 'sent' } // every byte is on the server
  | { kind: 'paused' } // retries ran out
  | { kind: 'gone' } // the server no longer knows the upload
  | { kind: 'aborted' }
  | { kind: 'failed'; error: ApiError }

export interface SendOptions {
  api: EngineApi
  id: string
  file: Sliceable
  received: number
  signal: AbortSignal
  onProgress: (received: number) => void
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  chunkSize?: number
}

export function sleepFor(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    const t = setTimeout(done, ms)
    function done() {
      clearTimeout(t)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done)
  })
}

// A network error (status 0) or a server error is worth trying again.
function isTransient(status: number): boolean {
  return status === 0 || status >= 500
}

export async function sendChunks(o: SendOptions): Promise<SendOutcome> {
  const { api, id, file, signal, onProgress } = o
  const sleep = o.sleep ?? sleepFor
  const chunkSize = o.chunkSize ?? CHUNK_SIZE
  let received = o.received
  let retries = 0
  let conflicts = 0
  // After a failure, ask the server where it is before sending again.
  let needStatus = false

  while (received < file.size) {
    if (signal.aborted) return { kind: 'aborted' }

    let failure: { status: number; error: ApiError } | null = null

    if (needStatus) {
      const st = await api.status(id)
      if (signal.aborted) return { kind: 'aborted' }
      if (st.ok) {
        received = Math.min(st.data.received, file.size)
        onProgress(received)
        needStatus = false
        if (received >= file.size) break
      } else {
        failure = st
      }
    }

    if (!failure) {
      const end = Math.min(received + chunkSize, file.size)
      const res = await api.chunk(id, received, file.slice(received, end), signal)
      if (signal.aborted) return { kind: 'aborted' }
      if (res.ok) {
        received = res.data.received
        onProgress(received)
        retries = 0
        conflicts = 0
        continue
      }
      failure = res
    }

    if (failure.error.error === 'not_found') return { kind: 'gone' }
    if (failure.error.error === 'conflict' && failure.status === 409) {
      // The server has fewer bytes than we thought: ask, then continue.
      if (++conflicts > 3) return { kind: 'failed', error: failure.error }
      needStatus = true
      continue
    }
    if (!isTransient(failure.status)) return { kind: 'failed', error: failure.error }
    if (retries >= RETRY_DELAYS_MS.length) return { kind: 'paused' }
    await sleep(RETRY_DELAYS_MS[retries++], signal)
    if (signal.aborted) return { kind: 'aborted' }
    needStatus = true
  }
  return { kind: 'sent' }
}
