import type { GitFileHeader, GitHunk, GitPatchSource } from '../api/types'
import { formatLineHash } from '../components/lines'

const IMAGE = /\.(png|jpe?g|gif|webp|svg|ico)$/i

// hunkLink is the file viewer URL showing a hunk's lines, or null when there is
// no file state that holds them.
export function hunkLink(file: GitFileHeader, hunk: GitHunk, source: GitPatchSource, sha?: string): string | null {
  let path = file.new_path ?? file.old_path
  let start = hunk.new_start
  let count = hunk.new_lines
  let ref = source === 'commit' ? sha : undefined
  if (source === 'commit' && !sha) return null
  if (count === 0) {
    // Nothing on the new side: only a commit has an older state to link to.
    if (!ref) return null
    path = file.old_path ?? path
    start = hunk.old_start
    count = hunk.old_lines
    ref += '^'
  }
  if (!path || count === 0 || IMAGE.test(path)) return null
  const qs = new URLSearchParams({ view: 'code' })
  if (ref) qs.set('ref', ref)
  // Encoded per segment so `#` and `?` stay part of the filename.
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  return `/view/${encoded}?${qs}${formatLineHash(start, start + count - 1)}`
}
