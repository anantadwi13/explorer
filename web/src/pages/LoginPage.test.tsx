import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import LoginPage from './LoginPage'
import * as api from '../api/client'
import { rawFetch, safeNext } from '../api/session'

let fetchMock: ReturnType<typeof vi.fn>

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function Where() {
  const loc = useLocation()
  return <div data-testid="where">{loc.pathname + loc.search}</div>
}

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  fetchMock = vi.fn()
  // @ts-expect-error global mock
  globalThis.fetch = fetchMock
})

afterEach(() => {
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('LoginPage', () => {
  it('has a password field, a Log in button, and posts the password', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    renderAt('/login')
    const field = screen.getByLabelText('Password')
    expect(field).toHaveAttribute('type', 'password')
    expect(field).toHaveAttribute('autocomplete', 'current-password')
    await userEvent.type(field, 'hunter2')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/login')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ password: 'hunter2' })
  })

  it('shows and hides the typed password with the eye button', async () => {
    renderAt('/login')
    const field = screen.getByLabelText('Password')
    await userEvent.type(field, 'hunter2')
    const show = screen.getByRole('button', { name: 'Show password' })
    expect(show).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(show)
    expect(field).toHaveAttribute('type', 'text')
    expect(field).toHaveValue('hunter2')
    expect(field).toHaveFocus()
    const hide = screen.getByRole('button', { name: 'Hide password' })
    expect(hide).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(hide)
    expect(field).toHaveAttribute('type', 'password')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns to the requested page after login', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    renderAt('/login?next=%2Fview%2Fnotes%2Ftodo.md')
    await userEvent.type(screen.getByLabelText('Password'), 'pw')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
    expect(await screen.findByTestId('where')).toHaveTextContent('/view/notes/todo.md')
  })

  it.each([
    ['https%3A%2F%2Fevil.example'],
    ['%2F%2Fevil.example'],
    ['evil'],
  ])('ignores an unsafe next (%s) and goes to /', async (next) => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    renderAt('/login?next=' + next)
    await userEvent.type(screen.getByLabelText('Password'), 'pw')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
    expect(await screen.findByTestId('where')).toHaveTextContent(/^\/$/)
  })

  it('shows "Wrong password", clears and focuses the field', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'unauthorized', message: 'wrong password' }, 401))
    renderAt('/login?next=%2Fview%2Fa')
    const field = screen.getByLabelText('Password')
    await userEvent.type(field, 'nope')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
    expect(await screen.findByText('Wrong password')).toBeInTheDocument()
    expect(field).toHaveValue('')
    expect(field).toHaveFocus()
    // a wrong password must not bounce the SPA back to /login?next=...
    expect(window.location.pathname).toBe('/')
  })

  it('disables the button while the request is in flight', async () => {
    let resolve!: (r: Response) => void
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => { resolve = r }))
    renderAt('/login')
    await userEvent.type(screen.getByLabelText('Password'), 'pw')
    const btn = screen.getByRole('button', { name: 'Log in' })
    await userEvent.click(btn)
    expect(btn).toBeDisabled()
    resolve(new Response(null, { status: 204 }))
    await waitFor(() => expect(screen.getByTestId('where')).toBeInTheDocument())
  })
})

describe('safeNext', () => {
  it.each([
    ['/view/a.md', '/view/a.md'],
    ['/view/a?x=1#L3', '/view/a?x=1#L3'],
    ['//evil.example', '/'],
    ['/\\evil.example', '/'],
    ['https://evil.example', '/'],
    ['javascript:alert(1)', '/'],
    ['', '/'],
    [null, '/'],
  ])('safeNext(%s) = %s', (input, want) => {
    expect(safeNext(input as string | null)).toBe(want)
  })
})

describe('unauthorized redirect in the API client', () => {
  it('sends the browser to /login?next=<path+query>, replacing history', async () => {
    window.history.replaceState(null, '', '/view/notes/todo.md?ref=main')
    const before = window.history.length
    const pop = vi.fn()
    window.addEventListener('popstate', pop)
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'unauthorized', message: 'login required' }, 401))
    const res = await api.tree('')
    window.removeEventListener('popstate', pop)
    expect(res.ok).toBe(false)
    expect(window.location.pathname).toBe('/login')
    expect(window.location.search).toBe('?next=' + encodeURIComponent('/view/notes/todo.md?ref=main'))
    expect(window.history.length).toBe(before)
    expect(pop).toHaveBeenCalled()
  })

  it('also redirects for raw fetches', async () => {
    window.history.replaceState(null, '', '/view/a.md')
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'unauthorized', message: 'x' }, 401))
    await rawFetch('/raw/a.md')
    expect(window.location.pathname).toBe('/login')
  })

  it('does not redirect for other errors or when already on /login', async () => {
    window.history.replaceState(null, '', '/view/a.md')
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'not_found', message: 'x' }, 404))
    await api.tree('a')
    expect(window.location.pathname).toBe('/view/a.md')

    window.history.replaceState(null, '', '/login?next=%2F')
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'unauthorized', message: 'x' }, 401))
    await api.tree('a')
    expect(window.location.search).toBe('?next=%2F')
  })
})
