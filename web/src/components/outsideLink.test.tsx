import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from '../api/client'
import FolderListing from './FolderListing'
import { LayoutContext } from './LayoutContext'

const layout = { search: '', setSearch: () => {}, closeSidebar: () => {} }

function renderListing() {
  render(
    <MemoryRouter>
      <LayoutContext.Provider value={layout as never}>
        <FolderListing path="" />
      </LayoutContext.Provider>
    </MemoryRouter>,
  )
}

afterEach(() => vi.restoreAllMocks())

describe('links leaving the served folder', () => {
  it('lists them with a note and no size or time', async () => {
    vi.spyOn(api, 'tree').mockResolvedValue({
      ok: true,
      data: { entries: [{ name: 'out.txt', type: 'outside_link' }] },
    })
    renderListing()
    const row = await screen.findByRole('link', { name: /out\.txt/ })
    expect(row).toHaveAttribute('href', '/view/out.txt')
    expect(row).toHaveTextContent('points outside')
    expect(row.querySelector('.row-size')).toHaveTextContent('—')
    expect(row.querySelector('.row-mod')).toHaveTextContent('—')
  })

  it('uses the link icon for followed links, without the note', async () => {
    vi.spyOn(api, 'tree').mockResolvedValue({
      ok: true,
      data: { entries: [{ name: 'alias.txt', type: 'file', size: 3, symlink: true }] },
    })
    renderListing()
    const row = await screen.findByRole('link', { name: /alias\.txt/ })
    expect(screen.getByRole('img', { name: 'Symlink' })).toBeInTheDocument()
    expect(row).not.toHaveTextContent('points outside')
    expect(row.querySelector('.row-size')).toHaveTextContent('3 B')
  })

  it('explains why one cannot be opened', async () => {
    vi.spyOn(api, 'tree').mockResolvedValue({
      ok: false,
      status: 400,
      error: { error: 'outside_root', message: 'path resolves outside served root' },
    })
    renderListing()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Access DeniedThis path leads outside the served folder, so it can't be opened.",
    )
  })
})
