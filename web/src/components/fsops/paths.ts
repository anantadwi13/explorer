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
