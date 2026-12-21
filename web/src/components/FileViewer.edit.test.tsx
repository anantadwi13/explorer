import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { forwardRef, createRef, useImperativeHandle, useRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter, Link, RouterProvider } from 'react-router-dom'
import type { ApiResult, MetaResponse, SaveResponse } from '../api/types'
import { LayoutContext } from './LayoutContext'
import { CapabilitiesProvider } from '../capabilities/CapabilitiesContext'
import FileViewer from './FileViewer'

const hoisted = vi.hoisted(() => ({ editorLoaded: vi.fn() }))

const metaMock = vi.fn<(path: string, ref?: string) => Promise<ApiResult<MetaResponse>>>()
const capsMock = vi.fn<() => Promise<ApiResult<{ write: boolean }>>>()
const saveMock = vi.fn<(path: string, text: string, ifMatch: string) => Promise<ApiResult<SaveResponse>>>()

vi.mock('../api/client', () => ({
  INLINE_CAP: 5 * 1024 * 1024,
  meta: (path: string, ref?: string) => metaMock(path, ref),
  getCapabilities: () => capsMock(),
  saveFile: (path: string, text: string, ifMatch: string) => saveMock(path, text, ifMatch),
  rawUrl: (path: string, ref?: string) => '/raw/' + encodeURI(path) + (ref ? '?ref=' + encodeURIComponent(ref) : ''),
  getGitInfo: vi.fn().mockResolvedValue({ ok: true, data: { is_repo: false } }),
  getGitStatus: vi.fn().mockResolvedValue({ ok: true, data: { staged: [], unstaged: [], untracked: [] } }),
  getGitCommits: vi.fn().mockResolvedValue({ ok: true, data: { commits: [], next_cursor: null } }),
  getGitBlame: vi.fn().mockResolvedValue({
    ok: true,
    data: { path: '', ref: '', sha: '', total_lines: 0, dirty: false, chunks: [] },
  }),
}))

// jsdom cannot run CodeMirror's layout code, so the editor chunk is replaced
// by a textarea with the same handle. The real editor has its own test.
vi.mock('./editor/CodeEditor', () => {
  hoisted.editorLoaded()
  const Fake = forwardRef<
    { snapshot(): { text: string; markSaved: () => void }; focus(): void },
    { initialText: string; onDirtyChange: (d: boolean) => void; onSave: () => void; wrap: boolean }
  >(function Fake({ initialText, onDirtyChange, onSave, wrap }, ref) {
    const [value, setValue] = useState(initialText)
    const baseline = useRef(initialText)
    const valueRef = useRef(value)
    valueRef.current = value
    useImperativeHandle(ref, () => ({
      snapshot() {
        const text = valueRef.current
        return {
          text,
          markSaved: () => {
            baseline.current = text
            onDirtyChange(valueRef.current !== text)
          },
        }
      },
      focus() {},
    }))
    return (
      <textarea
        aria-label="editor"
        data-wrap={wrap}
        value={value}
        onChange={(e) => {
          setValue(e.target.value)
          onDirtyChange(e.target.value !== baseline.current)
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 's') {
            e.preventDefault()
            onSave()
          }
        }}
      />
    )
  })
  return { default: Fake }
})

const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  metaMock.mockReset()
  capsMock.mockReset().mockResolvedValue({ ok: true, data: { write: true } })
  saveMock.mockReset()
  fetchMock.mockReset()
  hoisted.editorLoaded.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  localStorage.clear()
})
afterEach(() => vi.unstubAllGlobals())

function rawResponse(body: string | Uint8Array, etag = '"v1"'): Response {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body
  return new Response(bytes.buffer as ArrayBuffer, { status: 200, headers: { ETag: etag } })
}

const mdMeta = { size: 12, mtime: '2026-01-01T00:00:00Z', mime: 'text/markdown', kind: 'markdown' } as const
const goMeta = { size: 12, mtime: '2026-01-01T00:00:00Z', mime: 'text/x-go', kind: 'text' } as const

function renderViewer(path: string, opts: { pinnedRef?: string; showToast?: (m: string) => void } = {}) {
  const layoutValue = {
    search: '',
    setSearch: () => {},
    searchRef: createRef<HTMLInputElement>(),
    isFileRoute: true,
    showToast: opts.showToast ?? (() => {}),
    closeSidebar: () => {},
    isDesktop: true,
  }
  const router = createMemoryRouter(
    [
      {
        path: '/view/*',
        element: (
          <CapabilitiesProvider>
            <LayoutContext.Provider value={layoutValue}>
              <Link to="/view/other.txt">go-other</Link>
              <FileViewer path={path} pinnedRef={opts.pinnedRef} />
            </LayoutContext.Provider>
          </CapabilitiesProvider>
        ),
      },
    ],
    { initialEntries: [`/view/${path}`] },
  )
  const utils = render(<RouterProvider router={router} />)
  return { ...utils, router }
}

async function openEditor(path = 'notes.md', body = 'hello\n', etag = '"v1"') {
  metaMock.mockResolvedValue({ ok: true, data: path.endsWith('.go') ? goMeta : mdMeta })
  fetchMock.mockImplementation(async () => rawResponse(body, etag))
  const utils = renderViewer(path)
  const edit = await screen.findByRole('button', { name: 'Edit' })
  await act(async () => {
    fireEvent.click(edit)
  })
  const textarea = (await screen.findByLabelText('editor')) as HTMLTextAreaElement
  return { ...utils, textarea }
}

const type = (ta: HTMLTextAreaElement, value: string) => fireEvent.change(ta, { target: { value } })

describe('Edit button', () => {
  it('is absent when the server is read-only', async () => {
    capsMock.mockResolvedValue({ ok: true, data: { write: false } })
    metaMock.mockResolvedValue({ ok: true, data: mdMeta })
    fetchMock.mockResolvedValue(rawResponse('# hi'))
    const { container } = renderViewer('notes.md')
    await waitFor(() => expect(container.querySelector('.file-detail')).not.toBeNull())
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  })

  it('is absent when the capabilities request fails', async () => {
    capsMock.mockResolvedValue({ ok: false, status: 401, error: { error: 'unauthorized', message: '' } })
    metaMock.mockResolvedValue({ ok: true, data: mdMeta })
    fetchMock.mockResolvedValue(rawResponse('# hi'))
    const { container } = renderViewer('notes.md')
    await waitFor(() => expect(container.querySelector('.file-detail')).not.toBeNull())
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  })

  it('shows for markdown and text files in write mode', async () => {
    metaMock.mockResolvedValue({ ok: true, data: mdMeta })
    fetchMock.mockResolvedValue(rawResponse('# hi'))
    const a = renderViewer('notes.md')
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeInTheDocument()
    a.unmount()

    metaMock.mockResolvedValue({ ok: true, data: goMeta })
    fetchMock.mockResolvedValue(rawResponse('package main'))
    renderViewer('main.go')
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeInTheDocument()
  })

  it('is absent for images', async () => {
    metaMock.mockResolvedValue({ ok: true, data: { size: 10, mtime: '', mime: 'image/png', kind: 'image' } })
    const { container } = renderViewer('logo.png')
    await waitFor(() => expect(container.querySelector('.file-detail')).not.toBeNull())
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  })

  it('is absent for a file that is not UTF-8', async () => {
    metaMock.mockResolvedValue({ ok: true, data: goMeta })
    fetchMock.mockResolvedValue(rawResponse(new Uint8Array([0xff, 0xfe, 0x00])))
    const { container } = renderViewer('bin.go')
    await waitFor(() => expect(container.querySelector('.vw-fallback')).not.toBeNull())
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  })

  it('is absent for a file over 5 MB', async () => {
    metaMock.mockResolvedValue({ ok: true, data: { ...goMeta, size: 5 * 1024 * 1024 + 1 } })
    const { container } = renderViewer('big.go')
    await waitFor(() => expect(container.querySelector('.vw-fallback')).not.toBeNull())
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  })

  it('is absent when the file is pinned to a ref', async () => {
    metaMock.mockResolvedValue({ ok: true, data: mdMeta })
    fetchMock.mockResolvedValue(rawResponse('# hi'))
    const { container } = renderViewer('notes.md', { pinnedRef: 'main' })
    await waitFor(() => expect(container.querySelector('.file-detail')).not.toBeNull())
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  })
})

describe('editor loading', () => {
  it('is not requested synchronously (the write-mode preload waits for the page to settle) and is loaded by Edit', async () => {
    metaMock.mockResolvedValue({ ok: true, data: mdMeta })
    fetchMock.mockImplementation(async () => rawResponse('# hi'))
    renderViewer('notes.md')
    const edit = await screen.findByRole('button', { name: 'Edit' })
    expect(hoisted.editorLoaded).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(edit)
    })
    await screen.findByLabelText('editor')
    expect(hoisted.editorLoaded).toHaveBeenCalled()
  })

  it('fetches the file again and replaces the content and the viewing actions', async () => {
    const { container } = await openEditor('notes.md', 'fresh\n')
    // one fetch for the viewer, one for Edit
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(screen.getByLabelText('editor')).toHaveValue('fresh\n')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(screen.queryByRole('link', { name: /download/i })).toBeNull()
    // markdown: neither the rendered nor the code view while editing
    expect(container.querySelector('.md-body')).toBeNull()
    expect(container.querySelector('pre.code-block')).toBeNull()
  })

  it('passes the current wrap setting to the editor', async () => {
    localStorage.setItem('explorer.wrap', 'off')
    await openEditor('main.go')
    expect(screen.getByLabelText('editor')).toHaveAttribute('data-wrap', 'false')
  })

  it('tells the user when the file turns out not to be UTF-8', async () => {
    const showToast = vi.fn()
    metaMock.mockResolvedValue({ ok: true, data: mdMeta })
    fetchMock.mockResolvedValueOnce(rawResponse('# hi'))
    renderViewer('notes.md', { showToast })
    const edit = await screen.findByRole('button', { name: 'Edit' })
    fetchMock.mockResolvedValueOnce(rawResponse(new Uint8Array([0xff, 0xfe, 0x00])))
    await act(async () => {
      fireEvent.click(edit)
    })
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('UTF-8'))
    expect(screen.queryByLabelText('editor')).toBeNull()
  })
})

describe('saving', () => {
  it('Ctrl+S saves with the current If-Match, shows Saved and stays open', async () => {
    const showToast = vi.fn()
    metaMock.mockResolvedValue({ ok: true, data: mdMeta })
    fetchMock.mockImplementation(async () => rawResponse('hello\n', '"v1"'))
    renderViewer('notes.md', { showToast })
    const editBtn = await screen.findByRole('button', { name: 'Edit' })
    await act(async () => {
      fireEvent.click(editBtn)
    })
    const ta = (await screen.findByLabelText('editor')) as HTMLTextAreaElement
    saveMock.mockResolvedValue({ ok: true, data: { size: 6, mtime: '2026-02-02T00:00:00Z', etag: '"v2"' } })

    type(ta, 'hello!\n')
    await act(async () => {
      fireEvent.keyDown(ta, { key: 's', ctrlKey: true })
    })
    expect(saveMock).toHaveBeenCalledWith('notes.md', 'hello!\n', '"v1"')
    expect(showToast).toHaveBeenCalledWith('Saved')
    expect(screen.getByLabelText('editor')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()

    // The next save uses the new ETag.
    type(ta, 'hello!!\n')
    await act(async () => {
      fireEvent.keyDown(ta, { key: 's', ctrlKey: true })
    })
    expect(saveMock).toHaveBeenLastCalledWith('notes.md', 'hello!!\n', '"v2"')
  })

  it('Ctrl+S outside the editor still saves and is never left to the browser', async () => {
    const { textarea } = await openEditor()
    saveMock.mockResolvedValue({ ok: true, data: { size: 1, mtime: '', etag: '"v2"' } })
    type(textarea, 'x')
    const ev = new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true })
    await act(async () => {
      window.dispatchEvent(ev)
    })
    expect(ev.defaultPrevented).toBe(true)
    expect(saveMock).toHaveBeenCalledTimes(1)
    // Unchanged: the key is still swallowed, nothing is sent.
    const ev2 = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
    await act(async () => {
      window.dispatchEvent(ev2)
    })
    expect(ev2.defaultPrevented).toBe(true)
    expect(saveMock).toHaveBeenCalledTimes(1)
  })

  it('the Save button saves, and is disabled while the save is in flight', async () => {
    const { textarea } = await openEditor()
    let resolve!: (r: ApiResult<SaveResponse>) => void
    saveMock.mockReturnValue(new Promise((r) => (resolve = r)))
    type(textarea, 'changed')
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeEnabled()
    await act(async () => {
      fireEvent.click(save)
    })
    expect(screen.getByRole('button', { name: 'Saving' })).toBeDisabled()
    await act(async () => {
      resolve({ ok: true, data: { size: 7, mtime: '', etag: '"v2"' } })
    })
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(saveMock).toHaveBeenCalledTimes(1)
  })

  it('keeps a byte-order mark and CRLF line breaks', async () => {
    const original = new TextEncoder().encode('\uFEFFone\r\ntwo\r\n')
    metaMock.mockResolvedValue({ ok: true, data: goMeta })
    fetchMock.mockImplementation(async () => rawResponse(original))
    renderViewer('main.go')
    const editBtn = await screen.findByRole('button', { name: 'Edit' })
    await act(async () => {
      fireEvent.click(editBtn)
    })
    const ta = (await screen.findByLabelText('editor')) as HTMLTextAreaElement
    // the editor sees LF only and no mark
    expect(ta.value).toBe('one\ntwo\n')
    saveMock.mockResolvedValue({ ok: true, data: { size: 1, mtime: '', etag: '"v2"' } })
    type(ta, 'one\ntwo\nthree\n')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
    expect(saveMock).toHaveBeenCalledWith('main.go', '\uFEFFone\r\ntwo\r\nthree\r\n', '"v1"')
  })

  it('saves an LF file without a mark as it is', async () => {
    const { textarea } = await openEditor('main.go', 'a\nb\n')
    saveMock.mockResolvedValue({ ok: true, data: { size: 1, mtime: '', etag: '"v2"' } })
    type(textarea, 'a\nb\nc\n')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
    expect(saveMock).toHaveBeenCalledWith('main.go', 'a\nb\nc\n', '"v1"')
  })

  it('shows the saved content in the viewer after Close, without asking', async () => {
    const { textarea, container } = await openEditor('main.go', 'old\n')
    saveMock.mockResolvedValue({ ok: true, data: { size: 4, mtime: '2026-03-03T00:00:00Z', etag: '"v2"' } })
    type(textarea, 'brand new\n')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    })
    expect(screen.queryByText('Discard changes?')).toBeNull()
    expect(screen.queryByLabelText('editor')).toBeNull()
    expect(container.querySelector('pre.code-block')?.textContent).toContain('brand new')
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
  })

  it('shows other errors in the editor and keeps the text', async () => {
    const { textarea } = await openEditor()
    saveMock.mockResolvedValue({
      ok: false,
      status: 413,
      error: { error: 'too_large', message: 'file is larger than 5 MB' },
    })
    type(textarea, 'changed')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
    expect(screen.getByRole('alert')).toHaveTextContent(/5 MB/)
    expect(screen.getByLabelText('editor')).toHaveValue('changed')
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  })

  it('explains an expired session without leaving the editor', async () => {
    const { textarea } = await openEditor()
    saveMock.mockResolvedValue({ ok: false, status: 401, error: { error: 'unauthorized', message: 'login required' } })
    type(textarea, 'changed')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
    expect(screen.getByRole('alert')).toHaveTextContent(/session has expired/)
    expect(screen.getByLabelText('editor')).toHaveValue('changed')
  })
})

describe('conflict', () => {
  const conflictResult: ApiResult<SaveResponse> = {
    ok: false,
    status: 412,
    error: { error: 'conflict', message: 'the file changed since it was opened' },
  }

  it('Overwrite saves again with If-Match: *', async () => {
    const { textarea } = await openEditor()
    saveMock.mockResolvedValueOnce(conflictResult)
    type(textarea, 'mine')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
    expect(screen.getByText('This file changed on disk since you opened it.')).toBeInTheDocument()

    saveMock.mockResolvedValueOnce({ ok: true, data: { size: 4, mtime: '', etag: '"v9"' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Overwrite' }))
    })
    expect(saveMock).toHaveBeenLastCalledWith('notes.md', 'mine', '*')
    expect(screen.queryByText('This file changed on disk since you opened it.')).toBeNull()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('Cancel keeps the edited text in the editor', async () => {
    const { textarea } = await openEditor()
    saveMock.mockResolvedValueOnce(conflictResult)
    type(textarea, 'mine')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    })
    expect(screen.queryByText('This file changed on disk since you opened it.')).toBeNull()
    expect(screen.getByLabelText('editor')).toHaveValue('mine')
    expect(saveMock).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  })
})

describe('unsaved changes', () => {
  it('asks before an in-app navigation; Keep editing stays with the text intact', async () => {
    const { textarea, router } = await openEditor()
    type(textarea, 'unsaved')
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'go-other' }))
    })
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText('Discard changes?')).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(router.state.location.pathname).toBe('/view/notes.md')
    expect(screen.getByLabelText('editor')).toHaveValue('unsaved')
  })

  it('Discard continues the navigation', async () => {
    const { textarea, router } = await openEditor()
    type(textarea, 'unsaved')
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'go-other' }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    })
    expect(router.state.location.pathname).toBe('/view/other.txt')
  })

  it('does not ask when nothing changed, or after the changes were saved', async () => {
    const { textarea, router } = await openEditor()
    saveMock.mockResolvedValue({ ok: true, data: { size: 1, mtime: '', etag: '"v2"' } })
    type(textarea, 'saved')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'go-other' }))
    })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(router.state.location.pathname).toBe('/view/other.txt')
  })

  it('Close with changes asks; Discard returns to the viewer with the old content', async () => {
    const { textarea, container } = await openEditor('main.go', 'orig\n')
    type(textarea, 'edited')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    })
    expect(screen.getByText('Discard changes?')).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    })
    expect(screen.getByLabelText('editor')).toHaveValue('edited')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    })
    expect(screen.queryByLabelText('editor')).toBeNull()
    expect(container.querySelector('pre.code-block')?.textContent).toContain('orig')
  })

  it('Close without changes returns to the viewer without asking', async () => {
    await openEditor()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.queryByLabelText('editor')).toBeNull()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
  })

  it('Escape in the prompt means Keep editing', async () => {
    const { textarea } = await openEditor()
    type(textarea, 'x')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    })
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' })
    })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByLabelText('editor')).toHaveValue('x')
  })

  it('arms the browser leave-page warning only while there are unsaved changes', async () => {
    const { textarea } = await openEditor()
    const clean = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(clean)
    expect(clean.defaultPrevented).toBe(false)

    type(textarea, 'dirty')
    const dirty = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirty)
    expect(dirty.defaultPrevented).toBe(true)
  })

  it('removes the leave-page warning once the editor is closed', async () => {
    const { textarea } = await openEditor()
    type(textarea, 'dirty')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    })
    const ev = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(false)
  })
})

describe('Actions menu in the file header', () => {
  it('shows after Download in write mode and is hidden while editing', async () => {
    metaMock.mockResolvedValue({ ok: true, data: mdMeta })
    fetchMock.mockImplementation(async () => rawResponse('# hi'))
    renderViewer('notes/todo.md')
    const actions = await screen.findByRole('button', { name: 'Actions for todo.md' })
    const download = screen.getByTitle('Download')
    // after Download in the DOM
    expect(download.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(actions)
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    })
    await screen.findByLabelText('editor')
    expect(screen.queryByRole('button', { name: /Actions for/ })).toBeNull()
  })

  it('is absent when the server is read-only', async () => {
    capsMock.mockResolvedValue({ ok: true, data: { write: false } })
    metaMock.mockResolvedValue({ ok: true, data: mdMeta })
    fetchMock.mockImplementation(async () => rawResponse('# hi'))
    const { container } = renderViewer('notes.md')
    await waitFor(() => expect(container.querySelector('.file-detail')).not.toBeNull())
    await act(async () => {})
    expect(screen.queryByRole('button', { name: /Actions for/ })).toBeNull()
  })
})
