import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiResult } from '../../api/types'
import type { UploadInfo, UploadStatus } from '../../api/fsops'
import AddDialog from './AddDialog'
import { FsRefreshProvider } from './RefreshContext'
import { splitName } from './paths'
import MiddleTruncate from './MiddleTruncate'

type R<T> = Promise<ApiResult<T>>
const startMock = vi.fn<(path: string, size: number, overwrite: boolean) => R<{ id: string; received: number }>>()
const statusMock = vi.fn<(id: string) => R<UploadStatus>>()
const chunkMock = vi.fn<(id: string, offset: number, body: Blob) => R<{ received: number }>>()
const finishMock = vi.fn<(id: string, overwrite: boolean) => R<{ path: string }>>()
const cancelMock = vi.fn<(id: string) => R<void>>()
const listMock = vi.fn<() => R<{ uploads: UploadInfo[] }>>()
vi.mock('../../api/fsops', async (orig) => ({
  ...(await orig<typeof import('../../api/fsops')>()),
  startUpload: (p: string, s: number, o: boolean) => startMock(p, s, o),
  uploadStatus: (id: string) => statusMock(id),
  putChunk: (id: string, off: number, body: Blob) => chunkMock(id, off, body),
  finishUpload: (id: string, o: boolean) => finishMock(id, o),
  cancelUpload: (id: string) => cancelMock(id),
  listUploads: () => listMock(),
}))

const err = (status: number, error: string, message = ''): ApiResult<never> => ({ ok: false, status, error: { error, message } }) as ApiResult<never>
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, data })
const MB = 1024 * 1024

// A File of a given size without allocating it.
function fileOf(name: string, size: number, lastModified = 1000): File {
  const f = new File(['x'], name, { lastModified })
  Object.defineProperty(f, 'size', { value: size })
  Object.defineProperty(f, 'slice', { value: (a: number, b: number) => ({ size: b - a }) as Blob })
  return f
}

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}

const onClose = vi.fn()
function renderDialog(folder = 'photos') {
  return render(
    <MemoryRouter>
      <FsRefreshProvider>
        <Where />
        <AddDialog folder={folder} onClose={onClose} />
      </FsRefreshProvider>
    </MemoryRouter>,
  )
}

function pick(file: File) {
  const input = screen.getByLabelText('File to upload') as HTMLInputElement
  fireEvent.change(input, { target: { files: [file] } })
}

// A server that has what it was sent.
function happyServer(received0 = 0) {
  let received = received0
  startMock.mockImplementation(async () => ok({ id: 'u1', received: 0 }))
  chunkMock.mockImplementation(async (_id, off, body) => {
    received = Math.max(received, off + body.size)
    return ok({ received })
  })
  statusMock.mockImplementation(async () => ok({ path: 'photos/cat.jpg', size: 3 * MB, received }))
  finishMock.mockResolvedValue(ok({ path: 'photos/cat.jpg' }))
  cancelMock.mockResolvedValue(ok(undefined as never))
}

beforeEach(() => {
  for (const m of [startMock, statusMock, chunkMock, finishMock, cancelMock, listMock]) m.mockReset()
  onClose.mockReset()
  localStorage.clear()
  cancelMock.mockResolvedValue(ok(undefined as never))
})
afterEach(() => vi.useRealTimers())

describe('Upload file in the + modal', () => {
  it('offers Upload file next to New file and New folder', () => {
    renderDialog()
    const dialog = screen.getByRole('dialog', { name: 'Add to photos/' })
    expect(within(dialog).getByRole('button', { name: 'Upload file' })).toBeInTheDocument()
    const input = within(dialog).getByLabelText('File to upload') as HTMLInputElement
    expect(input.type).toBe('file')
    expect(input.multiple).toBe(false)
  })

  it('Upload file opens the file picker', () => {
    renderDialog()
    const input = screen.getByLabelText('File to upload') as HTMLInputElement
    const click = vi.spyOn(input, 'click').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Upload file' }))
    expect(click).toHaveBeenCalled()
  })

  it('refuses a file over 100 MB without any request', () => {
    renderDialog()
    pick(fileOf('huge.bin', 150 * MB))
    expect(screen.getByRole('alert')).toHaveTextContent('larger than 100 MB')
    expect(startMock).not.toHaveBeenCalled()
    // the choices are still there
    expect(screen.getByRole('button', { name: 'Upload file' })).toBeInTheDocument()
  })

  it('accepts exactly 100 MB', async () => {
    happyServer()
    renderDialog()
    pick(fileOf('edge.bin', 100 * MB))
    await waitFor(() => expect(startMock).toHaveBeenCalledWith('photos/edge.bin', 100 * MB, false))
  })

  it('uploads in 4 MiB chunks, shows progress, and opens the file when done', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    happyServer()
    const base = chunkMock.getMockImplementation()!
    chunkMock.mockImplementation(async (id, off, body) => {
      if (off > 0) await gate
      return base(id, off, body)
    })
    renderDialog()
    pick(fileOf('cat.jpg', 9 * MB))
    const dialog = await screen.findByRole('dialog', { name: 'Uploading to photos/' })
    expect(within(dialog).getByText('cat.jpg', { selector: '.sr-only' })).toBeInTheDocument()
    const bar = await within(dialog).findByRole('progressbar', { name: 'Uploading cat.jpg' })
    await waitFor(() => expect(bar).toHaveAttribute('aria-valuenow', '44'))
    expect(within(dialog).getByText('4.0 MB of 9.0 MB')).toBeInTheDocument()
    expect(within(dialog).getByText('44%')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    release()
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/view/photos/cat.jpg'))
    expect(chunkMock.mock.calls.map((c) => c[1])).toEqual([0, 4 * MB, 8 * MB])
    expect(finishMock).toHaveBeenCalledWith('u1', false)
    expect(onClose).toHaveBeenCalled()
    expect(localStorage.getItem('explorer.uploads')).toBe('{}')
  })

  it('an empty file is started and finished without a chunk', async () => {
    happyServer()
    renderDialog('')
    pick(fileOf('empty.txt', 0))
    await waitFor(() => expect(finishMock).toHaveBeenCalled())
    expect(chunkMock).not.toHaveBeenCalled()
    expect(startMock).toHaveBeenCalledWith('empty.txt', 0, false)
  })

  it('cannot be dismissed with Escape while sending', async () => {
    happyServer()
    chunkMock.mockImplementation(() => new Promise(() => {}))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    const dialog = await screen.findByRole('dialog', { name: 'Uploading to photos/' })
    await within(dialog).findByRole('progressbar')
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: 'Uploading to photos/' })).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    // clicking outside does nothing either
    fireEvent.click(document.querySelector('.dialog-scrim')!)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('warns before the page is left while sending, and not otherwise', async () => {
    happyServer()
    chunkMock.mockImplementation(() => new Promise(() => {}))
    renderDialog()
    const idle = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(idle)
    expect(idle.defaultPrevented).toBe(false)
    pick(fileOf('cat.jpg', 3 * MB))
    await screen.findByRole('progressbar')
    const sending = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(sending)
    expect(sending.defaultPrevented).toBe(true)
  })

  it('Cancel stops sending and cancels the upload on the server', async () => {
    happyServer()
    chunkMock.mockImplementation(() => new Promise(() => {}))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    await screen.findByRole('progressbar')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(cancelMock).toHaveBeenCalledWith('u1'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(localStorage.getItem('explorer.uploads')).toBe('{}')
    expect(finishMock).not.toHaveBeenCalled()
  })

  it('asks before replacing a name that is taken, before any chunk is sent', async () => {
    happyServer()
    startMock.mockResolvedValueOnce(err(409, 'exists'))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('cat.jpg already exists in photos/. Replace it?')
    expect(within(dialog).getByText('cat.jpg').tagName).toBe('STRONG')
    // secondary left, primary right
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancel', 'Replace'])
    expect(chunkMock).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace' }))
    await waitFor(() => expect(startMock).toHaveBeenLastCalledWith('photos/cat.jpg', 3 * MB, true))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/view/photos/cat.jpg'))
    // the confirmed Replace is not asked again at the finish
    expect(finishMock).toHaveBeenCalledWith('u1', true)
  })

  it('Cancel at the first question ends the upload without touching the server', async () => {
    startMock.mockResolvedValue(err(409, 'exists'))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(cancelMock).not.toHaveBeenCalled()
  })

  it('asks again when the name was taken during the upload; Replace finishes with overwrite', async () => {
    happyServer()
    finishMock.mockResolvedValueOnce(err(409, 'exists'))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent(/already exists in photos\//)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace' }))
    await waitFor(() => expect(finishMock).toHaveBeenLastCalledWith('u1', true))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/view/photos/cat.jpg'))
    expect(startMock).toHaveBeenCalledTimes(1)
  })

  it('Cancel at the finish-time question cancels the started upload', async () => {
    happyServer()
    finishMock.mockResolvedValueOnce(err(409, 'exists'))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    fireEvent.click(await within(await screen.findByRole('alertdialog')).findByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(cancelMock).toHaveBeenCalledWith('u1'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('shows a typed error with Close', async () => {
    startMock.mockResolvedValue(err(403, 'forbidden_path', 'the .explorer folder is reserved for explorer'))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    expect(await screen.findByRole('alert')).toHaveTextContent('.explorer folder is reserved')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('a folder at the target is a plain message, not a Replace question', async () => {
    startMock.mockResolvedValue(err(400, 'not_regular'))
    renderDialog()
    pick(fileOf('docs', 3 * MB))
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot be replaced')
    expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull()
  })

  it('announces status to screen readers', async () => {
    happyServer()
    chunkMock.mockImplementation(() => new Promise(() => {}))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    await screen.findByRole('progressbar')
    const live = document.querySelector('[aria-live="polite"]')!
    expect(live.textContent).toMatch(/cat\.jpg/)
  })
})

describe('connection problems', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))

  it('retries after a drop and pauses after three failed retries; Resume continues', async () => {
    happyServer()
    let calls = 0
    const base = chunkMock.getMockImplementation()!
    // the first chunk and its three retries all fail
    chunkMock.mockImplementation(async (id, off, body) => {
      if (++calls <= 4) return err(0, 'internal_error', 'Failed to fetch')
      return base(id, off, body)
    })
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    await screen.findByRole('progressbar')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 100)
    })
    expect(await screen.findByText('Upload paused — connection lost')).toBeInTheDocument()
    expect(calls).toBe(4)
    expect(statusMock).toHaveBeenCalledTimes(3)
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/view/photos/cat.jpg'))
    expect(finishMock).toHaveBeenCalledTimes(1)
  })

  it('Cancel from the paused state cancels the upload', async () => {
    happyServer()
    chunkMock.mockResolvedValue(err(0, 'internal_error', 'Failed to fetch'))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    await screen.findByRole('progressbar')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000)
    })
    await screen.findByText('Upload paused — connection lost')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(cancelMock).toHaveBeenCalledWith('u1'))
  })

  it('a conflict answer asks the server and continues', async () => {
    happyServer()
    const base = chunkMock.getMockImplementation()!
    chunkMock.mockResolvedValueOnce(err(409, 'conflict', 'offset is past the bytes received'))
    chunkMock.mockImplementation(base)
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/view/photos/cat.jpg'))
    expect(statusMock).toHaveBeenCalled()
  })
})

describe('resuming after a reload', () => {
  it('continues a remembered upload from the bytes received', async () => {
    const f = fileOf('big.bin', 8 * MB, 555)
    localStorage.setItem('explorer.uploads', JSON.stringify({ [`photos/big.bin|${8 * MB}|555`]: { id: 'old1' } }))
    statusMock.mockResolvedValue(ok({ path: 'photos/big.bin', size: 8 * MB, received: 4 * MB }))
    chunkMock.mockImplementation(async (_id, off, body) => ok({ received: off + body.size }))
    finishMock.mockResolvedValue(ok({ path: 'photos/big.bin' }))
    renderDialog()
    pick(f)
    await waitFor(() => expect(finishMock).toHaveBeenCalledWith('old1', false))
    expect(startMock).not.toHaveBeenCalled()
    expect(chunkMock.mock.calls.map((c) => c[1])).toEqual([4 * MB]) // only the rest
  })

  it('starts the first bytes at about 50%', async () => {
    const f = fileOf('big.bin', 40 * MB, 555)
    localStorage.setItem('explorer.uploads', JSON.stringify({ [`photos/big.bin|${40 * MB}|555`]: { id: 'old1' } }))
    statusMock.mockResolvedValue(ok({ path: 'photos/big.bin', size: 40 * MB, received: 20 * MB }))
    chunkMock.mockImplementation(() => new Promise(() => {}))
    renderDialog()
    pick(f)
    const bar = await screen.findByRole('progressbar')
    expect(bar).toHaveAttribute('aria-valuenow', '50')
  })

  it('starts a new upload when the server no longer knows the id, or the target differs', async () => {
    happyServer()
    chunkMock.mockImplementation(() => new Promise(() => {}))
    localStorage.setItem('explorer.uploads', JSON.stringify({ [`photos/cat.jpg|${3 * MB}|1000`]: { id: 'gone' } }))
    statusMock.mockResolvedValueOnce(err(404, 'not_found'))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    await waitFor(() => expect(startMock).toHaveBeenCalled())
    expect(JSON.parse(localStorage.getItem('explorer.uploads')!)).toEqual({ [`photos/cat.jpg|${3 * MB}|1000`]: { id: 'u1' } })
  })

  it('starts a new upload for a different size under the same key', async () => {
    happyServer()
    localStorage.setItem('explorer.uploads', JSON.stringify({ [`photos/cat.jpg|${3 * MB}|1000`]: { id: 'other' } }))
    statusMock.mockResolvedValueOnce(ok({ path: 'photos/cat.jpg', size: 9 * MB, received: 1 }))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    await waitFor(() => expect(startMock).toHaveBeenCalled())
  })

  it('remembers a started upload under path, size and last-modified time', async () => {
    happyServer()
    chunkMock.mockImplementation(() => new Promise(() => {}))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB, 4242))
    await screen.findByRole('progressbar')
    expect(JSON.parse(localStorage.getItem('explorer.uploads')!)).toEqual({ [`photos/cat.jpg|${3 * MB}|4242`]: { id: 'u1' } })
  })
})

// ---- the too-many view ----

const rowOf = (i: number, over: Partial<UploadInfo> = {}): UploadInfo => ({
  id: `id${i}`,
  path: `folder${i}/file${i}.bin`,
  size: 10 * MB,
  received: i * MB,
  updated: new Date(Date.now() - i * 3600_000).toISOString(),
  ...over,
})
const tenRows = (): UploadInfo[] => {
  const rows = Array.from({ length: 10 }, (_, i) => rowOf(i + 1))
  rows[0] = rowOf(1, { path: 'scan-of-a-very-long-document-name-2026.pdf' }) // at the root
  rows[1] = rowOf(2, { path: 'photos/2026/trip/day-2/clip.mp4' })
  return rows
}

describe('Too many unfinished uploads', () => {
  it('replaces the panel when the start is refused, and lists the uploads', async () => {
    startMock.mockResolvedValue(err(409, 'conflict', 'too many unfinished uploads (10)'))
    listMock.mockResolvedValue(ok({ uploads: tenRows() }))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    const dialog = await screen.findByRole('dialog', { name: 'Too many unfinished uploads' })
    expect(within(dialog).getByText('Discard one to upload cat.jpg. To finish one, upload that file again into its folder.')).toBeInTheDocument()
    const items = await within(dialog).findAllByRole('listitem')
    expect(items).toHaveLength(10)
    // accessible name and tooltip carry the full path
    expect(within(dialog).getByRole('listitem', { name: 'scan-of-a-very-long-document-name-2026.pdf' })).toBeInTheDocument()
    expect(items[0].querySelector('[title="scan-of-a-very-long-document-name-2026.pdf"]')).not.toBeNull()
    // the folder line: / for the root, the folder otherwise
    expect(within(items[0]).getByText('/')).toBeInTheDocument()
    expect(within(items[1]).getByText('photos/2026/trip/day-2/')).toBeInTheDocument()
    expect(within(items[0]).getByText(/1\.0 MB of 10\.0 MB/)).toBeInTheDocument()
    expect(within(items[0]).getByText('1h ago')).toBeInTheDocument()
    expect(within(items[0]).getByText('1h ago').getAttribute('title')).toMatch(/^\d{4}-\d\d-\d\dT/)
    expect(within(items[0]).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '10')
    expect(within(dialog).getByRole('button', { name: 'Upload' })).toBeDisabled()
    // Discard is the secondary style, not the danger style
    const discard = within(items[0]).getByRole('button', { name: 'Discard scan-of-a-very-long-document-name-2026.pdf' })
    expect(discard.className).not.toMatch(/danger|primary/)
  })

  it('splits a name so the tail keeps the extension and 8 characters before it', () => {
    expect(splitName('scan-of-a-very-long-document-name-2026.pdf')).toEqual({
      head: 'scan-of-a-very-long-document-n',
      tail: 'ame-2026.pdf',
    })
    expect(splitName('Makefile')).toEqual({ head: '', tail: 'Makefile' })
    expect(splitName('.env')).toEqual({ head: '', tail: '.env' })
    expect(splitName('archive.tar.gz')).toEqual({ head: 'arc', tail: 'hive.tar.gz' })
  })

  it('fits a long name in the middle: no gap, the extension is whole', () => {
    const name = 'scan-of-a-very-long-document-name-2026.pdf'
    // 10px per character, 200px wide
    const sw = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return (this.textContent ?? '').length * 10
    })
    const cw = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(200)
    try {
      render(<MiddleTruncate name={name} />)
      const shown = document.querySelector('.mid-trunc-text')!.textContent!
      expect(shown.length).toBeLessThanOrEqual(20)
      expect(shown).toMatch(/^scan-.*…ame-2026\.pdf$/)
      expect(shown).not.toMatch(/\s/)
      // the full name stays available to assistive technology
      expect(screen.getByText(name, { selector: '.sr-only' })).toBeInTheDocument()
      expect(document.querySelector('[title]')).toHaveAttribute('title', name)
    } finally {
      sw.mockRestore()
      cw.mockRestore()
    }
  })

  it('shows a short name whole', () => {
    render(<MiddleTruncate name="cat.jpg" />)
    expect(document.querySelector('.mid-trunc-text')!.textContent).toBe('cat.jpg')
  })

  it('Discard cancels without a question, removes the row, moves focus, and enables Upload', async () => {
    startMock.mockResolvedValueOnce(err(409, 'conflict'))
    listMock.mockResolvedValue(ok({ uploads: tenRows() }))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    const dialog = await screen.findByRole('dialog', { name: 'Too many unfinished uploads' })
    await within(dialog).findAllByRole('listitem')
    const upload = within(dialog).getByRole('button', { name: 'Upload' })
    expect(upload).toBeDisabled()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard folder3/file3.bin' }))
    await waitFor(() => expect(within(dialog).getAllByRole('listitem')).toHaveLength(9))
    expect(cancelMock).toHaveBeenCalledWith('id3')
    expect(within(dialog).queryByRole('listitem', { name: 'folder3/file3.bin' })).toBeNull()
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Discard folder4/file4.bin' }))
    expect(upload).toBeEnabled()
    expect(screen.queryByText(/Are you sure/)).toBeNull()

    // Upload starts the chosen file in the same dialog
    happyServer()
    startMock.mockImplementation(async () => ok({ id: 'u9', received: 0 }))
    fireEvent.click(upload)
    await waitFor(() => expect(startMock).toHaveBeenLastCalledWith('photos/cat.jpg', 3 * MB, false))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/view/photos/cat.jpg'))
  })

  it('moves focus to Upload when the last row is discarded', async () => {
    startMock.mockResolvedValueOnce(err(409, 'conflict'))
    // 10 refused, but the list shrinks as rows go: keep exactly 10 until the end
    const rows = tenRows()
    listMock.mockResolvedValue(ok({ uploads: rows }))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    const dialog = await screen.findByRole('dialog', { name: 'Too many unfinished uploads' })
    await within(dialog).findAllByRole('listitem')
    for (let i = 10; i >= 1; i--) {
      const row = within(dialog).getAllByRole('listitem').at(-1)!
      fireEvent.click(within(row).getByRole('button', { name: /^Discard/ }))
      await waitFor(() => expect(within(dialog).queryAllByRole('listitem')).toHaveLength(i - 1))
    }
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Upload' }))
  })

  it('keeps the row and says so when a discard fails', async () => {
    startMock.mockResolvedValueOnce(err(409, 'conflict'))
    listMock.mockResolvedValue(ok({ uploads: tenRows() }))
    cancelMock.mockResolvedValueOnce(err(500, 'internal_error', 'disk error'))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    const dialog = await screen.findByRole('dialog', { name: 'Too many unfinished uploads' })
    await within(dialog).findAllByRole('listitem')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard folder3/file3.bin' }))
    const row = within(dialog).getByRole('listitem', { name: 'folder3/file3.bin' })
    expect(await within(row).findByRole('alert')).toHaveTextContent('disk error')
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(10)
    expect(within(dialog).getByRole('button', { name: 'Upload' })).toBeDisabled()
  })

  it('Escape, Close and the x button close it without uploading or discarding', async () => {
    for (const how of ['escape', 'close', 'x'] as const) {
      onClose.mockReset()
      startMock.mockReset().mockResolvedValue(err(409, 'conflict'))
      listMock.mockReset().mockResolvedValue(ok({ uploads: tenRows() }))
      const { unmount } = renderDialog()
      pick(fileOf('cat.jpg', 3 * MB))
      const dialog = await screen.findByRole('dialog', { name: 'Too many unfinished uploads' })
      await within(dialog).findAllByRole('listitem')
      if (how === 'escape') fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
      if (how === 'close') fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1)!)
      if (how === 'x') fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0])
      expect(onClose).toHaveBeenCalledTimes(1)
      expect(cancelMock).not.toHaveBeenCalled()
      expect(startMock).toHaveBeenCalledTimes(1)
      unmount()
    }
  })

  it('shows Loading while the list loads, and starts at once when there is room', async () => {
    let resolve!: (v: ApiResult<{ uploads: UploadInfo[] }>) => void
    happyServer()
    startMock.mockResolvedValueOnce(err(409, 'conflict'))
    listMock.mockReturnValue(new Promise((r) => (resolve = r)))
    renderDialog()
    pick(fileOf('cat.jpg', 3 * MB))
    expect(await screen.findByText('Loading unfinished uploads…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Upload' })).toBeDisabled()
    // somebody made room: nine are left
    startMock.mockImplementation(async () => ok({ id: 'u2', received: 0 }))
    resolve(ok({ uploads: tenRows().slice(0, 9) }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/view/photos/cat.jpg'))
    expect(startMock).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('Too many unfinished uploads')).toBeNull()
  })
})
