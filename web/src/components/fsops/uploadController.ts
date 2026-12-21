import { cancelUpload, finishUpload, putChunk, startUpload, uploadStatus } from '../../api/fsops'
import type { ApiError } from '../../api/types'
import { fsErrorMessage } from './messages'
import { joinPath } from './paths'
import { sendChunks, type Sliceable } from './uploadEngine'
import { forgetUpload, recallUpload, rememberUpload, uploadKey } from './uploadStorage'

// One file's upload, as a small state machine outside React (so that a
// re-render, or React's double effects in development, can never start it
// twice). The panel subscribes to `view` and calls the actions below.

export type UploadView =
  | { t: 'starting' }
  | { t: 'sending'; received: number }
  | { t: 'finishing' }
  | { t: 'replace' } // the name is taken: Replace or Cancel
  | { t: 'paused'; received: number }
  | { t: 'toomany' }
  | { t: 'error'; message: string }
  | { t: 'done' }

export interface UploadFile extends Sliceable {
  name: string
  lastModified: number
}

export interface UploadOptions {
  file: UploadFile
  folder: string
  // The upload is over and the dialog should go (cancelled by the user).
  onDismiss: () => void
  // The file is in place at `path`.
  onDone: (path: string) => void
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}

export function uploadErrorMessage(error: ApiError, name: string): string {
  switch (error.error) {
    case 'not_regular':
      return `${name} is a folder or a link there, so it cannot be replaced. Rename the file and try again.`
    case 'not_found':
      return 'That folder no longer exists.'
    case 'conflict':
    case 'bad_request':
      return error.message || 'The upload could not continue.'
    default:
      return fsErrorMessage(error)
  }
}

export class UploadController {
  view: UploadView = { t: 'starting' }
  readonly name: string
  readonly size: number
  readonly target: string

  private listeners = new Set<() => void>()
  private id: string | null = null
  private key: string
  private abort: AbortController | null = null
  private dead = false
  // Where the "name taken" answer came from: the start or the finish.
  private replaceStage: 'start' | 'finish' = 'start'
  // Whether the start asked to overwrite. The finish decides on its own flag,
  // so a Replace the user has already confirmed is repeated there.
  private startOverwrite = false

  private o: UploadOptions

  constructor(o: UploadOptions) {
    this.o = o
    this.name = o.file.name
    this.size = o.file.size
    this.target = joinPath(o.folder, o.file.name)
    this.key = uploadKey(this.target, o.file)
  }

  // --- store for useSyncExternalStore ---

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  getSnapshot = () => this.view

  private set(v: UploadView) {
    if (this.dead && v.t !== 'done') return
    this.view = v
    this.listeners.forEach((fn) => fn())
  }

  // True while bytes are in flight: the dialog cannot be dismissed then.
  get sending(): boolean {
    const t = this.view.t
    return t === 'starting' || t === 'sending' || t === 'finishing'
  }

  // --- actions ---

  start(): void {
    void this.begin(false)
  }

  // From the "too many unfinished uploads" view, once there is room.
  retryStart(): void {
    void this.begin(this.startOverwrite)
  }

  replace(): void {
    if (this.replaceStage === 'start') void this.begin(true)
    else void this.finish(true)
  }

  resume(): void {
    void this.continueFromServer()
  }

  async cancel(): Promise<void> {
    this.abort?.abort()
    this.dead = true
    const id = this.id
    this.forget()
    if (id) await cancelUpload(id)
    this.o.onDismiss()
  }

  // --- the flow ---

  private forget() {
    forgetUpload(this.key)
  }

  private async begin(overwrite: boolean): Promise<void> {
    this.set({ t: 'starting' })
    this.startOverwrite = overwrite

    // An upload of this very file may be waiting on the server (after a reload).
    const known = recallUpload(this.key)
    if (known) {
      const st = await uploadStatus(known)
      if (this.dead) return
      if (st.ok && st.data.path === this.target && st.data.size === this.size) {
        this.id = known
        return this.run(st.data.received)
      }
      if (!st.ok && st.error.error !== 'not_found') {
        return this.set({ t: 'error', message: uploadErrorMessage(st.error, this.name) })
      }
      this.forget()
    }

    const res = await startUpload(this.target, this.size, overwrite)
    if (this.dead) return
    if (res.ok) {
      this.id = res.data.id
      rememberUpload(this.key, res.data.id)
      return this.run(res.data.received)
    }
    switch (res.error.error) {
      case 'exists':
        this.replaceStage = 'start'
        return this.set({ t: 'replace' })
      case 'conflict':
        return this.set({ t: 'toomany' })
      default:
        return this.set({ t: 'error', message: uploadErrorMessage(res.error, this.name) })
    }
  }

  private async run(received: number): Promise<void> {
    const id = this.id!
    const abort = (this.abort = new AbortController())
    this.set({ t: 'sending', received })
    const out = await sendChunks({
      api: { chunk: putChunk, status: uploadStatus },
      id,
      file: this.o.file,
      received,
      signal: abort.signal,
      onProgress: (r) => this.set({ t: 'sending', received: r }),
      sleep: this.o.sleep,
    })
    if (this.dead) return
    switch (out.kind) {
      case 'sent':
        return this.finish(this.startOverwrite)
      case 'paused':
        return this.set({ t: 'paused', received: this.view.t === 'sending' ? this.view.received : 0 })
      case 'gone':
        this.forget()
        return this.set({ t: 'error', message: 'The upload is no longer on the server. Choose the file again to start over.' })
      case 'failed':
        return this.set({ t: 'error', message: uploadErrorMessage(out.error, this.name) })
    }
  }

  private async continueFromServer(): Promise<void> {
    const id = this.id
    if (!id) return
    this.set({ t: 'starting' })
    const st = await uploadStatus(id)
    if (this.dead) return
    if (st.ok) return this.run(st.data.received)
    if (st.error.error === 'not_found') {
      this.forget()
      return this.set({ t: 'error', message: 'The upload is no longer on the server. Choose the file again to start over.' })
    }
    this.set({ t: 'paused', received: 0 })
  }

  private async finish(overwrite: boolean, again = true): Promise<void> {
    const id = this.id!
    this.set({ t: 'finishing' })
    const res = await finishUpload(id, overwrite)
    if (this.dead) return
    if (res.ok) {
      this.forget()
      this.dead = true
      this.set({ t: 'done' })
      this.o.onDone(res.data.path)
      return
    }
    switch (res.error.error) {
      case 'exists':
        this.replaceStage = 'finish'
        return this.set({ t: 'replace' })
      case 'conflict':
        // The server has fewer bytes than the file has: send the rest.
        if (again) {
          const st = await uploadStatus(id)
          if (this.dead) return
          if (st.ok && st.data.received < this.size) return this.run(st.data.received)
        }
        return this.set({ t: 'error', message: uploadErrorMessage(res.error, this.name) })
      case 'not_found':
        this.forget()
        return this.set({ t: 'error', message: 'The upload is no longer on the server. Choose the file again to start over.' })
      default:
        // The upload is kept on the server, so choosing the file again continues it.
        if (res.status === 0 || res.status >= 500) {
          return this.set({ t: 'paused', received: this.size })
        }
        return this.set({ t: 'error', message: uploadErrorMessage(res.error, this.name) })
    }
  }
}
