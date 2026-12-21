// Path helpers for file management. Paths are slash-separated, relative to
// the served folder, without leading or trailing slashes ('' is the root).

export function parentFolder(p: string): string {
  const i = p.lastIndexOf('/')
  return i < 0 ? '' : p.slice(0, i)
}

export function baseName(p: string): string {
  return p.slice(p.lastIndexOf('/') + 1)
}

export function joinPath(dir: string, name: string): string {
  return dir ? `${dir}/${name}` : name
}

function encodePath(p: string): string {
  return p.split('/').map(encodeURIComponent).join('/')
}

// The app URL of an entry: a folder ends with a slash, a file does not.
export function viewUrl(p: string, isDir: boolean): string {
  if (!p) return '/'
  return `/view/${encodePath(p)}${isDir ? '/' : ''}`
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

// The entry path and folder-ness of a /view/* URL pathname; null elsewhere.
export function viewedEntry(pathname: string): { path: string; trailingSlash: boolean } | null {
  if (pathname === '/') return { path: '', trailingSlash: true }
  if (!pathname.startsWith('/view/')) return null
  const rest = pathname.slice('/view/'.length)
  return { path: safeDecode(rest.replace(/\/+$/, '')), trailingSlash: rest.endsWith('/') }
}

// True when `viewed` is `target` or lies inside it.
export function isSameOrInside(viewed: string, target: string): boolean {
  return viewed === target || viewed.startsWith(target + '/')
}

// The part of a file name that rename selects first: everything before the
// last dot, unless the dot starts the name (`.env`) or there is none.
export function stemLength(name: string, isDir: boolean): number {
  if (isDir) return name.length
  const i = name.lastIndexOf('.')
  return i > 0 ? i : name.length
}

// Splits a file name for middle truncation: the tail keeps the whole extension
// plus the 8 characters before it (the whole name when it is short); the head
// is what may be cut.
export function splitName(name: string): { head: string; tail: string } {
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 && name.length - dot <= 16 ? name.length - dot : 0
  const keep = Math.min(name.length, ext + 8)
  return { head: name.slice(0, name.length - keep), tail: name.slice(name.length - keep) }
}

// Sets the longest "head…tail" that fits `el` (or the whole name).
export function fitMiddle(el: HTMLElement, name: string): void {
  el.textContent = name
  if (el.scrollWidth <= el.clientWidth) return
  const { head, tail } = splitName(name)
  let lo = 0
  let hi = head.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    el.textContent = head.slice(0, mid) + '…' + tail
    if (el.scrollWidth <= el.clientWidth) lo = mid
    else hi = mid - 1
  }
  el.textContent = head.slice(0, lo) + '…' + tail
}
