import type { ApiResult } from './types'
import { rawFetch } from './session'

// File management (write mode): create, rename, delete, the folder count and
// the resumable upload.
// Paths are slash-separated and relative to the served folder, as everywhere
// else. Every call goes through rawFetch, so `unauthorized` is handled once.

async function failure(resp: Response): Promise<ApiResult<never>> {
  let error
  try {
    error = await resp.json()
  } catch {
    error = { error: 'internal_error', message: resp.statusText }
  }
  return { ok: false, status: resp.status, error }
}

async function send<T>(url: string, body?: unknown, method?: 'POST'): Promise<ApiResult<T>> {
  let resp: Response
  try {
    resp =
      body === undefined && !method
        ? await rawFetch(url)
        : body === undefined
          ? await rawFetch(url, { method })
          : await rawFetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          })
  } catch (e) {
    return { ok: false, status: 0, error: { error: 'internal_error', message: String(e) } }
  }
  if (!resp.ok) return failure(resp)
  if (resp.status === 204) return { ok: true, data: undefined as T }
  return { ok: true, data: (await resp.json()) as T }
}

export function createEntry(path: string, type: 'file' | 'folder'): Promise<ApiResult<{ path: string }>> {
  return send('/api/create', { path, type })
}

export function renameEntry(path: string, name: string): Promise<ApiResult<{ path: string }>> {
  return send('/api/rename', { path, name })
}

export function deleteEntry(path: string, confirm: string): Promise<ApiResult<void>> {
  return send('/api/delete', { path, confirm })
}

export interface CountResponse {
  files: number
  capped: boolean
}

export function countFiles(path: string): Promise<ApiResult<CountResponse>> {
  return send(`/api/count?path=${encodeURIComponent(path)}`)
}

// --- resumable upload ---

// The largest file the server accepts (and the SPA offers to send).
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024

export interface UploadStatus {
  path: string
  size: number
  received: number
}

export interface UploadInfo extends UploadStatus {
  id: string
  // RFC 3339: when bytes last arrived.
  updated: string
}

export function startUpload(path: string, size: number, overwrite: boolean): Promise<ApiResult<{ id: string; received: number }>> {
  return send('/api/upload', { path, size, overwrite })
}

export function uploadStatus(id: string): Promise<ApiResult<UploadStatus>> {
  return send(`/api/upload/${id}`)
}

export function finishUpload(id: string, overwrite: boolean): Promise<ApiResult<{ path: string }>> {
  return send(`/api/upload/${id}/finish`, { overwrite })
}

export function cancelUpload(id: string): Promise<ApiResult<void>> {
  return send(`/api/upload/${id}/cancel`, undefined, 'POST')
}

export function listUploads(): Promise<ApiResult<{ uploads: UploadInfo[] }>> {
  return send('/api/upload')
}

// putChunk sends one chunk at `offset`. A network error comes back as status 0;
// an aborted request comes back the same way, and the caller looks at its signal.
export async function putChunk(
  id: string,
  offset: number,
  body: Blob,
  signal?: AbortSignal,
): Promise<ApiResult<{ received: number }>> {
  let resp: Response
  try {
    resp = await rawFetch(`/api/upload/${id}?offset=${offset}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body,
      signal,
    })
  } catch (e) {
    return { ok: false, status: 0, error: { error: 'internal_error', message: String(e) } }
  }
  if (!resp.ok) return failure(resp)
  return { ok: true, data: (await resp.json()) as { received: number } }
}
