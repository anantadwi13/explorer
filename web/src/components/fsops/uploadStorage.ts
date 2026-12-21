// What the SPA remembers about started uploads, so that after a reload the
// user can pick the same file again and continue: localStorage["explorer.uploads"]
// maps "path|size|lastModified" to the server's upload id.

const KEY = 'explorer.uploads'
const MAX_ENTRIES = 50

type Store = Record<string, { id: string }>

function read(): Store {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Store) : {}
  } catch {
    return {}
  }
}

function write(s: Store): void {
  try {
    const keys = Object.keys(s)
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) delete s[k]
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // storage is full or blocked: the upload still works, it just cannot be resumed after a reload
  }
}

export function uploadKey(path: string, file: { size: number; lastModified: number }): string {
  return `${path}|${file.size}|${file.lastModified}`
}

export function recallUpload(key: string): string | null {
  const e = read()[key]
  return e && typeof e.id === 'string' ? e.id : null
}

export function rememberUpload(key: string, id: string): void {
  const s = read()
  delete s[key] // moves it to the end
  s[key] = { id }
  write(s)
}

export function forgetUpload(key: string): void {
  const s = read()
  if (!(key in s)) return
  delete s[key]
  write(s)
}
