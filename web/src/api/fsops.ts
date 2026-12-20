import type { ApiResult } from './types'
import { rawFetch } from './session'

// File management (write mode): create, rename, delete and the folder count.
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

async function send<T>(url: string, body?: unknown): Promise<ApiResult<T>> {
  let resp: Response
  try {
    resp =
      body === undefined
        ? await rawFetch(url)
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
