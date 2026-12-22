import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import * as api from '../api/client'
import { INLINE_CAP, rawUrl } from '../api/client'
import { rawFetch } from '../api/session'
import type { MetaResponse, ApiError, TreeEntry } from '../api/types'
import { useLayout } from './LayoutContext'
import { useWrap } from '../hooks/useWrap'
import { iconForFile } from './iconForFile'
import MarkdownRenderer from './MarkdownRenderer'
import CodeBlock from './CodeBlock'
import PdfPreview from './pdf/PdfPreview'
import FileLastCommitStrip from '../git/FileLastCommitStrip'
import BlameView from '../git/BlameView'
import { useGitInfo } from '../git/GitInfoContext'
import { resolvePermalink, type Permalink } from '../git/resolvePermalink'
import { useLineSelection } from '../hooks/useLineSelection'
import FileViewerTabs, { type FileViewerTab } from './FileViewerTabs'
import { extToLanguage } from './syntax/grammars'
import { formatSize, formatDate } from './format'
import { parseLineHash } from './lines'
import Timestamp from './Timestamp'
import { BackIcon, LinkIcon, DownloadIcon, WrapIcon, PinIcon, PencilIcon, SaveIcon, CloseIcon } from './icons'
import { useCapabilities } from '../capabilities/CapabilitiesContext'
import EditSession, { type EditActions, type SavedInfo } from './editor/EditSession'
import { decodeForEdit, type EditableText } from './editor/editText'
import { errorMessage } from './errorMessage'
import ActionsMenu from './fsops/ActionsMenu'
import './FileViewer.css'

interface Props {
  path: string
  // Optional commit pin from `?ref=` on the URL. When set, the viewer fetches
  // bytes and blame from that commit's tree instead of the working tree. The
  // visible "Viewing at <short-sha>" indicator + escape affordance lives on
  // the per-file last-commit strip (see FileLastCommitStrip), not in the
  // file head — the head stays clean.
  pinnedRef?: string
}

// The tablist's available tabs are derived from the file's preview kind.
// The FIRST entry is the kind's natural default — used by the URL parser
// when `?view=` is absent, unknown, or incompatible with the kind. Image
// and non-previewable kinds return an empty array (no tablist renders).
function tabsForKind(kind: MetaResponse['kind'] | undefined): FileViewerTab[] {
  if (kind === 'markdown') return ['preview', 'code', 'blame']
  if (kind === 'pdf') return ['preview']
  if (kind === 'text') return ['code', 'blame']
  return []
}

// Container class for the content area. Keyed on the active renderer so the
// markdown Code/Blame tabs reuse the same `.vw-text` panel chrome that text
// files have always had. Markdown Preview and the unknown-kind fallback stay
// bare so the existing surfaces don't change.
function rendererClass(
  kind: MetaResponse['kind'] | undefined,
  activeTab: FileViewerTab | undefined,
): string {
  if (kind === 'image') return 'vw-image'
  if (kind === 'pdf') return 'vw-pdf'
  if (activeTab === 'code' || activeTab === 'blame') return 'vw-text'
  if (kind === 'markdown') return 'vw-markdown'
  return ''
}

// navigator.clipboard requires a secure context (HTTPS or localhost). When the
// explorer is reached from another device over plain HTTP it is undefined, so
// fall back to a hidden textarea + execCommand('copy').
async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // fall through to legacy path
    }
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '0'
    ta.style.left = '0'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.focus()
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

// A file open in the editor: its text as fetched just now, and the ETag that
// the save will have to match.
interface EditingFile {
  initial: EditableText
  etag: string
}

export default function FileViewer({ path, pinnedRef }: Props) {
  const [meta, setMeta] = useState<MetaResponse | null>(null)
  const [editing, setEditing] = useState<EditingFile | null>(null)
  const [opening, setOpening] = useState(false)
  const { write } = useCapabilities()
  const [content, setContent] = useState<string | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const navigate = useNavigate()
  const { showToast } = useLayout()
  const [wrap, setWrap] = useWrap()
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const { info } = useGitInfo()
  // Bumped to read a file again after it changed under an open PDF.
  const [reload, setReload] = useState(0)
  // The tab set is derived from the file's kind. First entry is the default.
  // Image and non-previewable files return an empty array (no tablist).
  const tabs = tabsForKind(meta?.kind)
  // Parse `?view=` tolerantly: absent / unknown / kind-incompatible values
  // fall back to the kind's natural default. The URL is left as the user
  // typed it — generation-strict, parse-tolerant.
  const requestedView = searchParams.get('view')
  // A line link without `?view=` means the source, not the markdown preview.
  const defaultTab = parseLineHash(location.hash) && tabs.includes('code') ? 'code' : tabs[0]
  const activeTab: FileViewerTab | undefined =
    tabs.length === 0
      ? undefined
      : tabs.find((t) => t === requestedView) ?? defaultTab
  const onTabChange = (next: FileViewerTab) => {
    const updated = new URLSearchParams(searchParams)
    // Always emit an explicit `?view=` on outbound writes. Even when activating
    // the kind's default tab, we leave the parameter in place so links the SPA
    // generates are unambiguous.
    updated.set('view', next)
    // `replace: true` so tab swaps don't pile up history entries.
    // setSearchParams would drop the hash, and with it the line selection.
    navigate({ search: updated.toString(), hash: location.hash }, { replace: true })
  }

  // Loading: waiting on meta, or — for text/markdown — also on the /raw/ content fetch.
  // Image and non-previewable kinds need only meta.
  const needsContent = meta?.kind === 'markdown' || meta?.kind === 'text'
  const loading = !error && (!meta || (needsContent && content === null))

  useEffect(() => {
    let cancelled = false
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional state reset when the inputs change
    setMeta(null)
    setContent(null)
    setError(null)
    setEditing(null)
    api.meta(path, pinnedRef).then((res) => {
      if (cancelled) return
      if (!res.ok) {
        setError(res.error)
        return
      }
      const m = res.data
      setMeta(m)

      // Non-previewable: surface the existing "not_regular" placeholder.
      if (!m.kind) {
        setError({ error: 'not_regular', message: 'file type cannot be previewed' })
        return
      }
      // Images render directly from /raw/ via <img>; PDFs are read by range
      // by their viewer, so the inline cap does not apply to them.
      if (m.kind === 'image' || m.kind === 'pdf') return

      // Text / markdown: enforce cap, then fetch + decode.
      if (m.size > INLINE_CAP) {
        setError({ error: 'too_large', message: 'file exceeds inline preview size cap' })
        return
      }
      rawFetch(rawUrl(path, pinnedRef))
        .then(async (r) => {
          if (cancelled) return
          if (!r.ok) {
            setError({ error: 'internal_error', message: `raw fetch failed: ${r.status}` })
            return
          }
          const buf = await r.arrayBuffer()
          try {
            const text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
            if (!cancelled) setContent(text)
          } catch {
            if (!cancelled) setError({ error: 'not_utf8', message: 'file contains binary data' })
          }
        })
        .catch((e) => {
          if (!cancelled) setError({ error: 'internal_error', message: String(e) })
        })
    })
    return () => {
      cancelled = true
    }
  }, [path, pinnedRef, reload])

  const { selection, selectLine, rootRef } = useLineSelection(content !== null && activeTab === 'code')

  // Resolved as soon as lines are selected: the clipboard can only be written
  // during the click, so the click cannot wait for requests.
  const wantsPermalink =
    !!info?.is_repo && !!selection && (activeTab === 'code' || activeTab === 'blame')
  const permalinkKey = `${path}\n${pinnedRef ?? ''}`
  const [resolved, setResolved] = useState<{ key: string; link: Permalink | null } | null>(null)
  useEffect(() => {
    if (!wantsPermalink) return
    let cancelled = false
    resolvePermalink(path, pinnedRef).then((link) => {
      if (!cancelled) setResolved({ key: permalinkKey, link })
    })
    return () => {
      cancelled = true
    }
  }, [wantsPermalink, path, pinnedRef, permalinkKey])
  const permalink = wantsPermalink && resolved?.key === permalinkKey ? resolved.link : null

  const filename = path.split('/').pop() ?? path

  // Edit fetches the file again, so the editor never starts from a copy that
  // is older than the ETag the save will be checked against.
  const onEdit = async () => {
    if (opening) return
    setOpening(true)
    try {
      const r = await rawFetch(rawUrl(path))
      if (!r.ok) {
        showToast(`Could not open the editor (${r.status})`)
        return
      }
      const etag = r.headers.get('ETag') ?? ''
      let initial: EditableText
      try {
        initial = decodeForEdit(await r.arrayBuffer())
      } catch {
        showToast('This file is not valid UTF-8 and cannot be edited')
        return
      }
      setEditing({ initial, etag })
    } catch (e) {
      showToast(`Could not open the editor: ${String(e)}`)
    } finally {
      setOpening(false)
    }
  }

  const onSaved = ({ text, size, mtime }: SavedInfo) => {
    setContent(text)
    setMeta((m) => (m ? { ...m, size, mtime } : m))
  }

  const goBack = () => {
    const parts = path.split('/').filter(Boolean)
    parts.pop()
    const next = parts.length === 0 ? '/' : `/view/${parts.join('/')}/`
    navigate(next)
  }

  const onCopyLink = async () => {
    const url = window.location.href
    if (await copyText(url)) {
      showToast('Link copied')
    } else {
      showToast('Failed to copy link')
    }
  }

  const onCopyPermalink = async ({ sha, dirty }: Permalink) => {
    const url = new URL(window.location.href)
    url.searchParams.set('view', activeTab!)
    url.searchParams.set('ref', sha)
    if (!(await copyText(url.toString()))) {
      showToast('Failed to copy permalink')
    } else if (dirty) {
      showToast('Permalink copied. This file has local changes, so the lines may differ.', 5000)
    } else {
      showToast('Permalink copied')
    }
  }

  if (loading) {
    return <div className="viewer-state">Loading…</div>
  }

  // Build a TreeEntry-shaped object for icon resolution.
  const iconEntry: TreeEntry = {
    name: filename,
    type: 'file',
    size: meta?.size,
    mtime: meta?.mtime,
    mime: meta?.mime,
    kind: meta?.kind,
  }

  if (error) {
    return (
      <div className="file-detail">
        <FileHead
          filename={filename}
          mime={meta?.mime ?? null}
          size={meta?.size ?? null}
          mtime={meta?.mtime ?? null}
          path={path}
          pinnedRef={pinnedRef}
          icon={iconForFile(iconEntry)}
          onBack={goBack}
          onCopyLink={onCopyLink}
          showDownload={canDownload(error.error)}
          showActions={write && !pinnedRef && canDownload(error.error)}
        />
        {/* Nothing is read through an outward link, its history included. */}
        {error.error !== 'outside_root' && <FileLastCommitStrip path={path} pinnedRef={pinnedRef} />}
        <ErrorBody error={error} filename={filename} path={path} pinnedRef={pinnedRef} />
      </div>
    )
  }

  if (!meta) return null

  // Wrap toggle follows the active tab, not the file kind: visible when
  // the active tab is Code or Blame; hidden for Preview, Image, and error
  // states (where activeTab is undefined).
  const showWrapToggle = activeTab === 'code' || activeTab === 'blame'

  const canEdit =
    write && !pinnedRef && (meta.kind === 'text' || meta.kind === 'markdown') && content !== null && meta.size <= INLINE_CAP

  if (editing) {
    return (
      <EditSession
        path={path}
        filename={filename}
        initial={editing.initial}
        etag={editing.etag}
        wrap={wrap}
        onSaved={onSaved}
        onClose={() => setEditing(null)}
        renderHead={(actions) => (
          <FileHead
            filename={filename}
            mime={meta.mime}
            size={meta.size}
            mtime={meta.mtime}
            path={path}
            icon={iconForFile(iconEntry)}
            onBack={goBack}
            onCopyLink={onCopyLink}
            showDownload={false}
            wrapToggle={{ wrap, onToggle: () => setWrap(!wrap) }}
            editActions={actions}
          />
        )}
      />
    )
  }

  return (
    <div className="file-detail">
      <FileHead
        filename={filename}
        mime={meta.mime}
        size={meta.size}
        mtime={meta.mtime}
        path={path}
        pinnedRef={pinnedRef}
        icon={iconForFile(iconEntry)}
        onBack={goBack}
        onCopyLink={onCopyLink}
        onCopyPermalink={permalink ? () => onCopyPermalink(permalink) : undefined}
        showDownload
        showActions={write && !pinnedRef}
        onEdit={canEdit ? onEdit : undefined}
        opening={opening}
        wrapToggle={
          showWrapToggle
            ? { wrap, onToggle: () => setWrap(!wrap) }
            : undefined
        }
      />
      <FileLastCommitStrip path={path} pinnedRef={pinnedRef} />
      {tabs.length > 0 && activeTab && (
        <FileViewerTabs tabs={tabs} active={activeTab} onChange={onTabChange} />
      )}
      {/* Container class follows the active renderer rather than the file kind
          so markdown's Code and Blame tabs get the same panel chrome that
          text files have always had (background, border, rounded corners).
          Markdown Preview brings its own `.md-body` chrome and intentionally
          stays bare here. */}
      <div ref={rootRef} className={`vw ${rendererClass(meta.kind, activeTab)}`}>
        {meta.kind === 'markdown' && activeTab === 'preview' && (
          <MarkdownRenderer content={content!} currentPath={path} pinnedRef={pinnedRef} />
        )}
        {meta.kind === 'markdown' && activeTab === 'code' && (
          <CodeBlock code={content!} language={extToLanguage(path)} wrap={wrap} selection={selection} onSelectLine={selectLine} />
        )}
        {meta.kind === 'markdown' && activeTab === 'blame' && (
          <BlameView path={path} wrap={wrap} pinnedRef={pinnedRef} />
        )}
        {meta.kind === 'text' && activeTab === 'code' && (
          <CodeBlock code={content!} language={extToLanguage(path)} wrap={wrap} selection={selection} onSelectLine={selectLine} />
        )}
        {meta.kind === 'text' && activeTab === 'blame' && (
          <BlameView path={path} wrap={wrap} pinnedRef={pinnedRef} />
        )}
        {meta.kind === 'pdf' && (
          <PdfPreview
            key={`${path}\n${pinnedRef ?? ''}\n${meta.mtime}`}
            url={rawUrl(path, pinnedRef)}
            size={meta.size}
            filename={filename}
            pinned={!!pinnedRef}
            onReload={() => setReload((n) => n + 1)}
          />
        )}
        {meta.kind === 'image' && (
          <img src={rawUrl(path, pinnedRef)} alt={filename} />
        )}
      </div>
    </div>
  )
}

interface HeadProps {
  filename: string
  mime: string | null
  size: number | null
  mtime: string | null
  path: string
  // pinnedRef threads through to the download href so a pinned-mode download
  // fetches the commit's bytes. The visible pinned indicator lives on the
  // file-last-commit strip below, not in the head — keeps the head clean.
  pinnedRef?: string
  icon: React.ReactNode
  onBack: () => void
  onCopyLink: () => void
  onCopyPermalink?: () => void
  showDownload: boolean
  // The ⋯ menu (Rename, Delete); write mode only, and not while editing.
  showActions?: boolean
  wrapToggle?: { wrap: boolean; onToggle: () => void }
  onEdit?: () => void
  opening?: boolean
  // While editing, Save and Close replace the viewing actions.
  editActions?: EditActions
}

function FileHead({
  filename,
  mime,
  size,
  mtime,
  path,
  pinnedRef,
  icon,
  onBack,
  onCopyLink,
  onCopyPermalink,
  showDownload,
  showActions,
  wrapToggle,
  onEdit,
  opening,
  editActions,
}: HeadProps) {
  const sub: string[] = []
  if (mime) sub.push(mime)
  if (size != null) sub.push(formatSize(size))
  return (
    <div className="file-head">
      <div className="file-head-left">
        <button
          className="icon-btn"
          onClick={onBack}
          aria-label="Back to folder"
          title="Back to folder"
        >
          <BackIcon />
        </button>
        <div className="file-head-meta">
          <div className="file-head-name">
            <span className="file-head-icon">{icon}</span>
            <span>{filename}</span>
          </div>
          {(sub.length > 0 || mtime) && (
            <div className="file-head-sub">
              {sub.join(' · ')}
              {mtime && (
                <>
                  {sub.length > 0 && ' · '}
                  modified <Timestamp iso={mtime}>{formatDate(mtime)}</Timestamp>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="file-head-actions">
        {editActions && (
          <>
            <button
              className="btn btn-sm primary"
              onClick={editActions.onSave}
              disabled={!editActions.dirty || editActions.saving}
              aria-label={editActions.saving ? 'Saving' : 'Save'}
              title="Save (Ctrl+S)"
            >
              <SaveIcon /> <span className="btn-label">{editActions.saving ? 'Saving…' : 'Save'}</span>
            </button>
            <button className="btn btn-sm" onClick={editActions.onClose} aria-label="Close" title="Close the editor">
              <CloseIcon /> <span className="btn-label">Close</span>
            </button>
          </>
        )}
        {wrapToggle && (
          <button
            className="icon-btn"
            onClick={wrapToggle.onToggle}
            aria-pressed={wrapToggle.wrap}
            aria-label={wrapToggle.wrap ? 'Wrap lines: on' : 'Wrap lines: off'}
            title={wrapToggle.wrap ? 'Wrap lines: on' : 'Wrap lines: off'}
          >
            <WrapIcon />
          </button>
        )}
        {!editActions && (
          <button
            className="icon-btn"
            onClick={onCopyLink}
            aria-label="Copy link"
            title="Copy link"
          >
            <LinkIcon />
          </button>
        )}
        {onEdit && (
          <button
            className="btn btn-sm"
            onClick={onEdit}
            disabled={opening}
            aria-label="Edit"
            title="Edit this file"
          >
            <PencilIcon /> <span className="btn-label">{opening ? 'Opening…' : 'Edit'}</span>
          </button>
        )}
        {onCopyPermalink && (
          <button
            className="btn btn-sm"
            onClick={onCopyPermalink}
            aria-label="Copy permalink"
            title="Copy permalink"
          >
            <PinIcon /> <span className="btn-label">Copy permalink</span>
          </button>
        )}
        {showDownload && (
          <a
            className="btn btn-sm"
            href={rawUrl(path, pinnedRef)}
            download={filename}
            title="Download"
          >
            <DownloadIcon /> <span className="btn-label">Download</span>
          </a>
        )}
        {showActions && !editActions && <ActionsMenu path={path} name={filename} isDir={false} />}
      </div>
    </div>
  )
}

function ErrorBody({
  error,
  filename,
  path,
  pinnedRef,
}: {
  error: ApiError
  filename: string
  path: string
  pinnedRef?: string
}) {
  if (error.error === 'too_large') {
    return (
      <div className="vw-fallback">
        <p>This file is too large to preview inline (over 5 MB).</p>
        <a href={rawUrl(path, pinnedRef)} download={filename} className="btn">
          <DownloadIcon /> Download
        </a>
      </div>
    )
  }
  if (error.error === 'not_regular') {
    return (
      <div className="vw-fallback">
        <p>This file type cannot be previewed.</p>
        <a href={rawUrl(path, pinnedRef)} download={filename} className="btn">
          <DownloadIcon /> Download
        </a>
      </div>
    )
  }
  if (error.error === 'not_utf8') {
    return (
      <div className="vw-fallback">
        <p>This file contains binary data and cannot be previewed as text.</p>
        <a href={rawUrl(path, pinnedRef)} download={filename} className="btn">
          <DownloadIcon /> Download
        </a>
      </div>
    )
  }
  return (
    <div className="vw-fallback" role="alert">
      <strong>{errorTitle(error.error)}</strong>
      <p>{errorMessage(error)}</p>
    </div>
  )
}

function canDownload(kind: ApiError['error']): boolean {
  return kind === 'too_large' || kind === 'not_regular' || kind === 'not_utf8'
}

function errorTitle(kind: string): string {
  switch (kind) {
    case 'not_found': return 'Not Found'
    case 'permission_denied': return 'Permission Denied'
    case 'outside_root': return 'Access Denied'
    case 'not_utf8': return 'Cannot Preview'
    case 'unknown_ref': return 'Unknown Commit'
    default: return 'Error'
  }
}
