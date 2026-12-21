// safeNext returns `next` when it is a path inside the app: it must start
// with a single `/` (so `//evil.example`, `/\\evil.example` and absolute URLs
// are rejected). Anything else falls back to `/`.
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/')) return '/'
  if (next.startsWith('//') || next.startsWith('/\\')) return '/'
  for (let i = 0; i < next.length; i++) {
    if (next.charCodeAt(i) < 0x20) return '/'
  }
  return next
}

// The one place that reacts to `unauthorized`: send the browser to the login
// screen, remembering where it was, replacing the current history entry.
function redirectToLogin(): void {
  const { pathname, search, hash } = window.location
  if (pathname === '/login') return
  const next = pathname + search + hash
  const target = '/login?next=' + encodeURIComponent(next)
  window.history.replaceState(window.history.state, '', target)
  // The router listens for popstate; replaceState alone does not notify it.
  window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
}

async function noteUnauthorized(resp: Response): Promise<void> {
  if (resp.status !== 401) return
  try {
    const body = await resp.clone().json()
    if (body && body.error === 'unauthorized') redirectToLogin()
  } catch {
    // not a JSON envelope; not ours to interpret
  }
}

// rawFetch is fetch for /raw/ and /api/ URLs that also handles `unauthorized`.
export async function rawFetch(url: string, init?: RequestInit): Promise<Response> {
  const resp = init ? await fetch(url, init) : await fetch(url)
  await noteUnauthorized(resp)
  return resp
}

