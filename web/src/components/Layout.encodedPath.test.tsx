import { render, screen } from '@testing-library/react'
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

beforeEach(() => {
  localStorage.clear()
  setDesktop(true)
  Element.prototype.scrollIntoView = () => {}
  vi.mocked(api.getGitInfo).mockResolvedValue({ ok: true, data: { is_repo: false } } as never)
  vi.mocked(api.tree).mockImplementation(async (path: string) => ({
    ok: true,
    data: {
      path,
      entries:
        path === ''
          ? [{ name: 'my notes', type: 'dir' }]
          : [{ name: 'to do #1.md', type: 'file' }],
    },
  }) as never)
})

afterEach(() => {
  window.matchMedia = originalMatchMedia
  Element.prototype.scrollIntoView = originalScrollIntoView
})

describe('a path the URL has to encode', () => {
  it('shows real names in the breadcrumb and encodes its links', async () => {
    renderApp('/view/my%20notes/to%20do%20%231.md')
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(crumbs).toHaveTextContent('to do #1.md')
    expect(crumbs).not.toHaveTextContent('%')
    expect(screen.getByRole('link', { name: 'my notes' })).toHaveAttribute('href', '/view/my%20notes/')
  })

  it('expands the tree down to the entry', async () => {
    renderApp('/view/my%20notes/to%20do%20%231.md')
    expect(await screen.findByRole('button', { name: 'Collapse my notes' })).toBeInTheDocument()
    expect(api.tree).toHaveBeenCalledWith('my notes')
  })
})
