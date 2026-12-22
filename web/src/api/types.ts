export interface TreeEntry {
  name: string
  // outside_link: a symlink leaving the served folder; only name and type are sent.
  type: 'dir' | 'file' | 'outside_link'
  size?: number
  mtime?: string
  mime?: string
  symlink?: boolean
  kind?: 'markdown' | 'text' | 'image' | 'pdf' | ''
}

export interface TreeResponse {
  entries: TreeEntry[]
}

export interface MetaResponse {
  size: number
  mtime: string
  mime: string
  kind: 'markdown' | 'text' | 'image' | 'pdf' | ''
}

export interface ApiError {
  error:
    | 'not_found'
    | 'permission_denied'
    | 'outside_root'
    | 'not_regular'
    | 'too_large'
    | 'not_utf8'
    | 'internal_error'
    | 'bad_request'
    | 'not_a_repo'
    | 'unknown_ref'
    | 'blame_timeout'
    | 'unauthorized'
    | 'forbidden_origin'
    | 'read_only'
    | 'forbidden_path'
    | 'conflict'
    | 'exists'
    | 'invalid_name'
  message: string
}

export interface Capabilities {
  write: boolean
}

// What a successful PUT /raw/<path> answers, plus the new ETag header.
export interface SaveResponse {
  size: number
  mtime: string
  etag: string
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError; status: number }

// --- git-reader types ---
// These mirror the JSON shapes in internal/server/git/*.go. The discriminated
// union on `is_repo` keeps the non-repo branch a single field.

export type GitInfo =
  | { is_repo: false }
  | {
      is_repo: true
      head_ref: string | null
      head_sha: string | null
      detached: boolean
    }

export interface GitRefEntry {
  name: string
  sha: string
}

export interface GitRefs {
  branches: GitRefEntry[]
  tags: GitRefEntry[]
}

export interface GitCommitSummary {
  sha: string
  short_sha: string
  author_name: string
  author_email: string
  author_time: string // RFC 3339
  subject: string
  body: string
}

export interface GitCommits {
  commits: GitCommitSummary[]
  next_cursor: string | null
}

export type GitFileStatus = 'A' | 'M' | 'D' | 'R'

export interface GitFileHeader {
  status: GitFileStatus
  old_path: string | null
  new_path: string | null
  additions: number
  deletions: number
  is_binary: boolean
  old_size?: number
  new_size?: number
}

export interface GitCommit {
  sha: string
  short_sha: string
  author_name: string
  author_email: string
  author_time: string
  committer_name: string
  committer_email: string
  committer_time: string
  subject: string
  body: string
  parents: string[]
  total_files: number
  total_additions: number
  total_deletions: number
  files: GitFileHeader[]
  next_file_offset: number | null
}

export interface GitUntracked {
  path: string
}

export interface GitStatus {
  staged: GitFileHeader[]
  unstaged: GitFileHeader[]
  untracked: GitUntracked[]
  conflicted?: GitUntracked[]
}

export type GitDiffLineType = 'context' | 'add' | 'del'

export interface GitDiffLine {
  type: GitDiffLineType
  text: string
}

export interface GitHunk {
  old_start: number
  old_lines: number
  new_start: number
  new_lines: number
  header: string
  lines: GitDiffLine[]
}

export interface GitPatch {
  path: string
  is_binary: boolean
  total_hunks: number
  hunks: GitHunk[]
  next_hunk_offset: number | null
  more_available: boolean
}

export type GitPatchSource = 'commit' | 'staged' | 'unstaged'

// --- blame ---
// Wire shape for /api/git/blame. Distinct from the commits-list summary —
// blame drops `body` and adds the path/ref/total_lines/dirty top-level
// fields. Two chunk variants on the wire (committed vs uncommitted) are
// discriminated by the presence of `commit` vs `uncommitted: true` — the TS
// types below mirror that union exactly.

export interface BlameCommit {
  sha: string
  short_sha: string
  author_name: string
  author_email: string
  author_time: string // RFC 3339
  subject: string
}

export interface BlameChunkCommitted {
  start_line: number
  line_count: number
  commit: BlameCommit
}

export interface BlameChunkUncommitted {
  start_line: number
  line_count: number
  uncommitted: true
}

export type BlameChunk = BlameChunkCommitted | BlameChunkUncommitted

export interface BlameResponse {
  path: string
  ref: string
  sha: string
  total_lines: number
  dirty: boolean
  chunks: BlameChunk[]
}

export function isUncommittedChunk(c: BlameChunk): c is BlameChunkUncommitted {
  return (c as BlameChunkUncommitted).uncommitted === true
}
