import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import Layout from './Layout'
import { GitInfoProvider } from '../git/GitInfoContext'
import * as api from '../api/client'

vi.mock('../api/client', async (orig) => ({
  ...(await orig<typeof import('../api/client')>()),
  getGitInfo: vi.fn(),
  tree: vi.fn(),
}))

const originalMatchMedia = window.matchMedia
const originalScrollIntoView = Element.prototype.scrollIntoView
const scrollIntoView = vi.fn()

function setDesktop(matches: boolean) {
  window.matchMedia = (query: string) =>
    ({
      matches,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as MediaQueryList
}

function renderApp(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <GitInfoProvider>
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route index element={<div>home</div>} />
            <Route path="view/*" element={<div>view</div>} />
          </Route>
        </Routes>
      </GitInfoProvider>
    </MemoryRouter>,
  )
}

const sidebar = () => screen.getByLabelText('File tree', { selector: 'aside' })

beforeEach(() => {
  localStorage.clear()
  setDesktop(true)
  scrollIntoView.mockClear()
  Element.prototype.scrollIntoView = scrollIntoView
  vi.mocked(api.getGitInfo).mockResolvedValue({ ok: true, data: { is_repo: false } } as never)
  vi.mocked(api.tree).mockImplementation(async (path: string) => ({
    ok: true,
    data: {
      path,
      entries:
        path === ''
          ? [{ name: 'docs', type: 'dir' }]
          : [{ name: 'a.md', type: 'file' }],
    },
  }) as never)
})

afterEach(() => {
  window.matchMedia = originalMatchMedia
  Element.prototype.scrollIntoView = originalScrollIntoView
})

describe('desktop sidebar toggle', () => {
  it('hides and shows the sidebar and remembers the choice', async () => {
    renderApp()
    expect(sidebar()).not.toHaveAttribute('hidden')

    fireEvent.click(screen.getByRole('button', { name: 'Hide sidebar' }))
    expect(sidebar()).toHaveAttribute('hidden')
    expect(localStorage.getItem('explorer.sidebar')).toBe('hidden')

    const show = screen.getByRole('button', { name: 'Show sidebar' })
    expect(show).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(show)
    expect(sidebar()).not.toHaveAttribute('hidden')
    expect(localStorage.getItem('explorer.sidebar')).toBe('shown')
  })

  it('keeps expanded folders while hidden', async () => {
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Expand docs' }))
    await screen.findByText('a.md')
    fireEvent.click(screen.getByRole('button', { name: 'Hide sidebar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show sidebar' }))
    expect(screen.getByRole('button', { name: 'Collapse docs' })).toBeInTheDocument()
    expect(screen.getByText('a.md')).toBeInTheDocument()
  })

  it('scrolls to the active entry only once it is shown', async () => {
    localStorage.setItem('explorer.sidebar', 'hidden')
    renderApp('/view/docs/a.md')
    await screen.findByText('a.md')
    expect(scrollIntoView).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Show sidebar' }))
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
  })

  it('ignores the choice on mobile', () => {
    localStorage.setItem('explorer.sidebar', 'hidden')
    setDesktop(false)
    renderApp()
    expect(sidebar()).not.toHaveAttribute('hidden')
    expect(screen.queryByRole('button', { name: /sidebar/i })).not.toBeInTheDocument()
  })
})
