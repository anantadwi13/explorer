import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../api/client'
import { resolvePermalink } from './resolvePermalink'

vi.mock('../api/client')

const HEAD = 'a'.repeat(40)
const PARENT = 'b'.repeat(40)
const ok = <T,>(data: T) => ({ ok: true as const, data })
const clean = { staged: [], unstaged: [], untracked: [] }

beforeEach(() => {
  vi.mocked(api.getGitInfo).mockResolvedValue(ok({ is_repo: true, head_sha: HEAD }) as never)
  vi.mocked(api.getGitStatus).mockResolvedValue(ok(clean) as never)
  vi.mocked(api.meta).mockResolvedValue(ok({}) as never)
})

describe('resolvePermalink', () => {
  it('pins HEAD', async () => {
    expect(await resolvePermalink('a.go')).toEqual({ sha: HEAD, dirty: false })
    expect(api.meta).toHaveBeenCalledWith('a.go', HEAD)
  })

  it('flags local changes', async () => {
    vi.mocked(api.getGitStatus).mockResolvedValue(
      ok({ ...clean, unstaged: [{ new_path: 'a.go' }] }) as never,
    )
    expect(await resolvePermalink('a.go')).toEqual({ sha: HEAD, dirty: true })
  })

  it('offers nothing for a file the commit does not hold', async () => {
    vi.mocked(api.meta).mockResolvedValue({ ok: false, error: { error: 'not_found', message: '' }, status: 404 })
    expect(await resolvePermalink('new.go')).toBeNull()
  })

  it('resolves a named ref, following a trailing caret to the parent', async () => {
    vi.mocked(api.getGitCommits).mockResolvedValue(ok({ commits: [{ sha: HEAD }] }) as never)
    vi.mocked(api.getGitCommit).mockResolvedValue(ok({ parents: [PARENT] }) as never)
    expect(await resolvePermalink('a.go', 'main')).toEqual({ sha: HEAD, dirty: false })
    expect(await resolvePermalink('a.go', 'main^')).toEqual({ sha: PARENT, dirty: false })
    expect(api.getGitCommits).toHaveBeenLastCalledWith({ ref: 'main', limit: 1 })
  })
})
