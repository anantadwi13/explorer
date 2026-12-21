import { act, fireEvent, render, screen } from '@testing-library/react'
import { forwardRef, createRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter, Link, RouterProvider } from 'react-router-dom'
import { LayoutContext } from '../LayoutContext'
import EditSession from './EditSession'

const loadMock = vi.fn<() => Promise<{ default: unknown }>>()
vi.mock('./loadCodeEditor', () => ({
  loadCodeEditor: () => loadMock(),
  preloadCodeEditor: () => {},
}))

const Fake = forwardRef<unknown, { initialText: string }>(function Fake({ initialText }, _ref) {
  void _ref
  return <textarea aria-label="editor" defaultValue={initialText} />
})

function setup(onClose = vi.fn()) {
  const layout = {
    search: '',
    setSearch: () => {},
    searchRef: createRef<HTMLInputElement>(),
    isFileRoute: true,
    showToast: () => {},
    closeSidebar: () => {},
    isDesktop: true,
  }
  const router = createMemoryRouter(
    [
      {
        path: '/view/*',
        element: (
          <LayoutContext.Provider value={layout}>
            <Link to="/view/other.txt">go-other</Link>
            <EditSession
              path="a.txt"
              filename="a.txt"
              initial={{ text: 'hi', bom: false, eol: '\n' }}
              etag='"v1"'
              wrap
              onSaved={() => {}}
              onClose={onClose}
              renderHead={(a) => (
                <div>
                  <span>the header</span>
                  <button onClick={a.onClose}>Close</button>
                </div>
              )}
            />
          </LayoutContext.Provider>
        ),
      },
    ],
    { initialEntries: ['/view/a.txt'] },
  )
  render(<RouterProvider router={router} />)
  return { router, onClose }
}

beforeEach(() => {
  loadMock.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('a failed editor chunk load', () => {
  it('shows an error in the editor area, keeps the page, and Try again loads the editor', async () => {
    loadMock.mockRejectedValueOnce(new Error('404')).mockResolvedValue({ default: Fake })
    setup()
    expect(await screen.findByText("Couldn't load the editor.", {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByText('the header')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'go-other' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    })
    expect(await screen.findByLabelText('editor', {}, { timeout: 5000 })).toHaveValue('hi')
    expect(screen.queryByText("Couldn't load the editor.")).toBeNull()
    expect(loadMock).toHaveBeenCalledTimes(2)
  })

  it('keeps showing the error when the retry fails too', async () => {
    loadMock.mockRejectedValue(new Error('404'))
    setup()
    await screen.findByText("Couldn't load the editor.", {}, { timeout: 5000 })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    })
    expect(await screen.findByText("Couldn't load the editor.", {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('Close and navigation do not ask to discard anything', async () => {
    loadMock.mockRejectedValue(new Error('404'))
    const { router, onClose } = setup()
    await screen.findByText("Couldn't load the editor.", {}, { timeout: 5000 })
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'go-other' }))
    })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(router.state.location.pathname).toBe('/view/other.txt')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Close leaves without a prompt', async () => {
    loadMock.mockRejectedValue(new Error('404'))
    const { onClose } = setup()
    await screen.findByText("Couldn't load the editor.", {}, { timeout: 5000 })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(onClose).toHaveBeenCalled()
  })
})
