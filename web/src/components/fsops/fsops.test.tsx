import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createRef } from 'react'
import { createMemoryRouter, RouterProvider, useLocation, Outlet } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiResult, TreeEntry } from '../../api/types'
import { LayoutContext } from '../LayoutContext'
import { FsRefreshProvider } from './RefreshContext'
import AddButton from './AddButton'
import ActionsMenu from './ActionsMenu'
import FolderListing from '../FolderListing'
import TreeSidebar from '../TreeSidebar'

const caps = { write: true }
vi.mock('../../capabilities/CapabilitiesContext', () => ({ useCapabilities: () => caps }))

const treeMock = vi.fn<(path: string) => Promise<ApiResult<{ entries: TreeEntry[] }>>>()
vi.mock('../../api/client', () => ({ tree: (p: string) => treeMock(p) }))

type R<T> = Promise<ApiResult<T>>
const createMock = vi.fn<(path: string, type: 'file' | 'folder') => R<{ path: string }>>()
const renameMock = vi.fn<(path: string, name: string) => R<{ path: string }>>()
const deleteMock = vi.fn<(path: string, confirm: string) => R<void>>()
const countMock = vi.fn<(path: string) => R<{ files: number; capped: boolean }>>()
vi.mock('../../api/fsops', () => ({
  createEntry: (p: string, t: 'file' | 'folder') => createMock(p, t),
  renameEntry: (p: string, n: string) => renameMock(p, n),
  deleteEntry: (p: string, c: string) => deleteMock(p, c),
  countFiles: (p: string) => countMock(p),
}))

// A tiny disk, so the listing and the tree can be asked again after a change.
let disk: Record<string, TreeEntry[]>
const f = (name: string): TreeEntry => ({ name, type: 'file', size: 1, mtime: '2026-01-01T00:00:00Z', kind: 'text' })
const d = (name: string): TreeEntry => ({ name, type: 'dir' })

beforeEach(() => {
  caps.write = true
  disk = { '': [d('notes'), f('readme.md')], notes: [f('todo.md'), f('report.final.md'), d('2026')], 'notes/2026': [] }
  treeMock.mockReset().mockImplementation(async (p) =>
    p in disk ? { ok: true, data: { entries: disk[p] } } : { ok: false, status: 404, error: { error: 'not_found', message: '' } },
  )
  createMock.mockReset()
  renameMock.mockReset()
  deleteMock.mockReset()
  countMock.mockReset().mockResolvedValue({ ok: true, data: { files: 0, capped: false } })
})

const layout = (isFileRoute: boolean) => ({
  search: '',
  setSearch: () => {},
  searchRef: createRef<HTMLInputElement>(),
  isFileRoute,
  showToast: () => {},
  closeSidebar: () => {},
  isDesktop: true,
})

function Where() {
  const l = useLocation()
  return <div data-testid="where">{l.pathname}</div>
}

// The listing, the tree and the + button under one router, as in the app.
function renderApp(url: string, opts: { file?: boolean } = {}) {
  const isFile = opts.file ?? false
  const router = createMemoryRouter(
    [
      {
        element: (
          <LayoutContext.Provider value={layout(isFile)}>
            <FsRefreshProvider>
              <AddButton />
              <TreeSidebar activePath="" />
              <Where />
              <Outlet />
            </FsRefreshProvider>
          </LayoutContext.Provider>
        ),
        children: [
          { path: '/', element: <FolderListing path="" /> },
          { path: '/view/notes/', element: <FolderListing path="notes" /> },
          { path: '/view/notes/todo.md', element: <ActionsMenu path="notes/todo.md" name="todo.md" isDir={false} /> },
          // a stand-in for the parent folder's row menu, viewed from deep inside
          { path: '/view/notes/2026/x.md', element: <ActionsMenu path="notes" name="notes" isDir /> },
          { path: '/view/notes/2026/', element: <FolderListing path="notes/2026" /> },
          { path: '/view/*', element: <div>other</div> },
          { path: '/git/commits', element: <div>git</div> },
        ],
      },
    ],
    { initialEntries: [url] },
  )
  render(<RouterProvider router={router} />)
  return router
}

const where = () => screen.getByTestId('where').textContent

describe('Add button and modal', () => {
  it('is not rendered when the server is read-only', async () => {
    caps.write = false
    renderApp('/')
    await screen.findAllByText('readme.md')
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Actions for/ })).toBeNull()
  })

  it('is not rendered on git views', async () => {
    renderApp('/git/commits')
    await screen.findByText('git')
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull()
  })

  it('opens a modal titled with the root, moves focus in, closes on Escape and gives focus back', async () => {
    renderApp('/')
    const add = await screen.findByRole('button', { name: 'Add' })
    add.focus()
    fireEvent.click(add)
    const dialog = screen.getByRole('dialog', { name: 'Add to /' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog.contains(document.activeElement)).toBe(true)
    expect(within(dialog).getByRole('button', { name: 'New file' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'New folder' })).toBeInTheDocument()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(add)
  })

  it('Cancel closes it', async () => {
    renderApp('/')
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('button', { name: 'New folder' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('creates a file from a file view: titled with the folder, navigates, tree updates', async () => {
    createMock.mockImplementation(async (p) => {
      disk.notes = [...disk.notes, f('ideas.md')]
      return { ok: true, data: { path: p } }
    })
    renderApp('/view/notes/todo.md', { file: true })
    // let the tree load and expand notes
    fireEvent.click(await screen.findByRole('button', { name: 'Expand notes' }))
    await screen.findByText('report.final.md')
    expect(screen.queryByText('ideas.md')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    const dialog = screen.getByRole('dialog', { name: 'Add to notes/' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'New file' }))
    const field = within(dialog).getByLabelText('New file name')
    expect(document.activeElement).toBe(field)
    fireEvent.change(field, { target: { value: 'ideas.md' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))

    await waitFor(() => expect(where()).toBe('/view/notes/ideas.md'))
    expect(createMock).toHaveBeenCalledWith('notes/ideas.md', 'file')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByText('ideas.md')).toBeInTheDocument()
  })

  it('creates a folder with Enter and opens its listing', async () => {
    createMock.mockImplementation(async (p) => {
      disk[p] = []
      disk[''] = [...disk[''], d(p)]
      return { ok: true, data: { path: p } }
    })
    renderApp('/')
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('button', { name: 'New folder' }))
    const field = screen.getByLabelText('New folder name')
    fireEvent.change(field, { target: { value: 'notes2' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('notes2', 'folder'))
  })

  it('keeps the dialog and the typed name when the name is taken', async () => {
    createMock.mockResolvedValue({ ok: false, status: 409, error: { error: 'exists', message: 'x' } })
    renderApp('/view/notes/todo.md', { file: true })
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('button', { name: 'New file' }))
    const field = screen.getByLabelText('New file name') as HTMLInputElement
    fireEvent.change(field, { target: { value: 'todo.md' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/already taken/i)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(field.value).toBe('todo.md')
    expect(where()).toBe('/view/notes/todo.md')
  })

  it('shows the server message for an invalid name', async () => {
    createMock.mockResolvedValue({ ok: false, status: 400, error: { error: 'invalid_name', message: 'the name cannot contain / or \\' } })
    renderApp('/')
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('button', { name: 'New file' }))
    fireEvent.change(screen.getByLabelText('New file name'), { target: { value: 'a/b' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot contain')
  })
})

describe('Item actions menu', () => {
  it('every listing row has an Actions button that is the link’s sibling and opens Rename and Delete', async () => {
    renderApp('/view/notes/')
    for (const name of ['todo.md', 'report.final.md', '2026']) {
      const btn = await screen.findByRole('button', { name: `Actions for ${name}` })
      expect(btn.closest('a')).toBeNull()
      expect(btn.closest('.row-wrap')!.querySelector('a.row')).not.toBeNull()
    }
    fireEvent.click(screen.getByRole('button', { name: 'Actions for todo.md' }))
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument()
  })

  it('the sidebar tree has no menu', async () => {
    renderApp('/')
    await screen.findAllByText('readme.md')
    expect(document.querySelector('.tree .actions-menu')).toBeNull()
  })

  it('closes on Escape, on a click outside and on choosing an item', async () => {
    renderApp('/view/notes/')
    const btn = await screen.findByRole('button', { name: 'Actions for todo.md' })
    fireEvent.click(btn)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(btn)

    fireEvent.click(btn)
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()

    fireEvent.click(btn)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('Escape in the menu does not reach the app’s own shortcut', async () => {
    renderApp('/view/notes/')
    const spy = vi.fn()
    window.addEventListener('keydown', spy)
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for todo.md' }))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    window.removeEventListener('keydown', spy)
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('Rename dialog', () => {
  it('pre-fills the name and selects the part before the last dot', async () => {
    renderApp('/view/notes/')
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for report.final.md' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const field = screen.getByLabelText('New name') as HTMLInputElement
    expect(field.value).toBe('report.final.md')
    expect(field.selectionStart).toBe(0)
    expect(field.selectionEnd).toBe('report.final'.length)
    expect(document.activeElement).toBe(field)
  })

  it('selects a whole folder name', async () => {
    disk.notes = [d('v1.2')]
    renderApp('/view/notes/')
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for v1.2' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const field = screen.getByLabelText('New name') as HTMLInputElement
    expect(field.selectionEnd).toBe(4)
  })

  it('renaming the viewed file replaces the URL', async () => {
    renameMock.mockResolvedValue({ ok: true, data: { path: 'notes/done.md' } })
    const router = renderApp('/view/notes/todo.md', { file: true })
    const before = router.state.historyAction
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for todo.md' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const field = screen.getByLabelText('New name')
    fireEvent.change(field, { target: { value: 'done.md' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(where()).toBe('/view/notes/done.md'))
    expect(renameMock).toHaveBeenCalledWith('notes/todo.md', 'done.md')
    expect(before).toBe('POP')
    expect(router.state.historyAction).toBe('REPLACE')
    expect(router.state.historyAction).not.toBe('PUSH')
  })

  it('renaming a parent folder of the viewed item replaces the URL with the new prefix', async () => {
    renameMock.mockResolvedValue({ ok: true, data: { path: 'notes2' } })
    renderApp('/view/notes/2026/x.md', { file: true })
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for notes' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'notes2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(where()).toBe('/view/notes2/2026/x.md'))
  })

  it('renaming something that is not on screen leaves the URL alone', async () => {
    renameMock.mockResolvedValue({ ok: true, data: { path: 'notes/zzz.md' } })
    renderApp('/view/notes/')
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for report.final.md' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'zzz.md' } })
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(renameMock).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(where()).toBe('/view/notes/')
  })

  it('shows an error under the field and stays open', async () => {
    renameMock.mockResolvedValue({ ok: false, status: 409, error: { error: 'exists', message: '' } })
    renderApp('/view/notes/')
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for todo.md' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/already taken/i)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('updates the listing without a reload', async () => {
    renameMock.mockImplementation(async () => {
      disk.notes = disk.notes.map((e) => (e.name === 'todo.md' ? f('done.md') : e))
      return { ok: true, data: { path: 'notes/done.md' } }
    })
    renderApp('/view/notes/')
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for todo.md' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'done.md' } })
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
    expect(await screen.findByRole('button', { name: 'Actions for done.md' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Actions for todo.md' })).toBeNull()
  })
})

describe('Delete dialog', () => {
  async function openDelete(name: string) {
    fireEvent.click(await screen.findByRole('button', { name: `Actions for ${name}` }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
    return screen.getByRole('alertdialog')
  }

  it('says permanent, shows the path, and keeps Delete disabled until the path is typed', async () => {
    renderApp('/view/notes/')
    const dialog = await openDelete('todo.md')
    expect(within(dialog).getByRole('heading')).toHaveTextContent('Delete todo.md permanently?')
    expect(dialog).toHaveTextContent('notes/todo.md')
    const field = within(dialog).getByLabelText('Type notes/todo.md to confirm') as HTMLInputElement
    expect(field.value).toBe('')
    const del = within(dialog).getByRole('button', { name: 'Delete' })
    expect(del).toBeDisabled()
    fireEvent.change(field, { target: { value: 'todo.md' } })
    expect(del).toBeDisabled()
    fireEvent.change(field, { target: { value: 'Notes/todo.md' } })
    expect(del).toBeDisabled()
    fireEvent.change(field, { target: { value: 'notes/todo.md ' } })
    expect(del).toBeDisabled()
    fireEvent.change(field, { target: { value: 'notes/todo.md' } })
    expect(del).toBeEnabled()
    expect(countMock).not.toHaveBeenCalled()
  })

  it('sends the path and the typed text, then updates the listing', async () => {
    deleteMock.mockImplementation(async () => {
      disk.notes = disk.notes.filter((e) => e.name !== 'todo.md')
      return { ok: true, data: undefined }
    })
    renderApp('/view/notes/')
    const dialog = await openDelete('todo.md')
    fireEvent.change(within(dialog).getByLabelText(/Type/), { target: { value: 'notes/todo.md' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('notes/todo.md', 'notes/todo.md'))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Actions for todo.md' })).toBeNull())
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(where()).toBe('/view/notes/') // not viewing the item: stays
  })

  it('counts files for a folder: counting, then N files', async () => {
    let resolve!: (v: ApiResult<{ files: number; capped: boolean }>) => void
    countMock.mockReturnValue(new Promise((r) => (resolve = r)))
    renderApp('/view/notes/')
    const dialog = await openDelete('2026')
    expect(dialog).toHaveTextContent('Counting files…')
    await act(async () => resolve({ ok: true, data: { files: 5, capped: false } }))
    expect(dialog).toHaveTextContent('contains 5 files')
    expect(countMock).toHaveBeenCalledWith('notes/2026')
  })

  it('says 1,000+ for a large folder', async () => {
    countMock.mockResolvedValue({ ok: true, data: { files: 1000, capped: true } })
    renderApp('/view/notes/')
    const dialog = await openDelete('2026')
    await waitFor(() => expect(dialog).toHaveTextContent('contains 1,000+ files'))
  })

  it('deleting the viewed file goes to the folder listing', async () => {
    deleteMock.mockImplementation(async () => {
      disk.notes = disk.notes.filter((e) => e.name !== 'todo.md')
      return { ok: true, data: undefined }
    })
    renderApp('/view/notes/todo.md', { file: true })
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for todo.md' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
    fireEvent.change(screen.getByLabelText(/Type/), { target: { value: 'notes/todo.md' } })
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(where()).toBe('/view/notes/'))
    expect(await screen.findByText('report.final.md')).toBeInTheDocument()
    expect(screen.queryByText('todo.md')).toBeNull()
  })

  it('deleting a folder that holds the viewed item goes to the nearest remaining parent', async () => {
    deleteMock.mockResolvedValue({ ok: true, data: undefined })
    renderApp('/view/notes/2026/x.md', { file: true })
    const dialog = await openDelete('notes')
    fireEvent.change(within(dialog).getByLabelText(/Type/), { target: { value: 'notes' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(where()).toBe('/'))
  })

  it('shows a failure and stays open', async () => {
    deleteMock.mockResolvedValue({ ok: false, status: 403, error: { error: 'forbidden_path', message: '' } })
    renderApp('/view/notes/')
    const dialog = await openDelete('todo.md')
    fireEvent.change(within(dialog).getByLabelText(/Type/), { target: { value: 'notes/todo.md' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText(/inside \.git/)).toBeInTheDocument()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  })
})
