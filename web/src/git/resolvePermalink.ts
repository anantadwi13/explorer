import * as api from '../api/client'
import { classifyPath } from './pathStatus'

export interface Permalink {
  sha: string
  // The working tree differs from that commit, so line numbers may not match.
  dirty: boolean
}

// resolvePermalink finds the full commit SHA a permalink should pin: the one
// `ref` names, or HEAD. Returns null when the file is not in that commit.
export async function resolvePermalink(path: string, ref?: string): Promise<Permalink | null> {
  let sha: string
  let dirty = false
  if (ref) {
    // The commits endpoint does not accept a trailing `^`, so walk parents.
    const base = ref.replace(/\^+$/, '')
    const res = await api.getGitCommits({ ref: base, limit: 1 })
    if (!res.ok || res.data.commits.length === 0) return null
    sha = res.data.commits[0].sha
    for (let i = base.length; i < ref.length; i++) {
      const commit = await api.getGitCommit({ sha, fileLimit: 1 })
      if (!commit.ok || commit.data.parents.length === 0) return null
      sha = commit.data.parents[0]
    }
  } else {
    const [info, status] = await Promise.all([api.getGitInfo(), api.getGitStatus()])
    if (!info.ok || !info.data.is_repo || !info.data.head_sha) return null
    sha = info.data.head_sha
    const state = status.ok ? classifyPath(status.data, path) : 'clean'
    dirty = state === 'staged' || state === 'unstaged'
  }
  const meta = await api.meta(path, sha)
  return meta.ok ? { sha, dirty } : null
}
